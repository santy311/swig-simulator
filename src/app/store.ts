import { Keypair, PublicKey } from "@solana/web3.js";
import { findSwigPda, getCreateSwigInstruction } from "@swig-wallet/classic";
import { create } from "zustand";
import { connection, readClock, setLamports, setTokenBalance, travel } from "../chain/surfpool.ts";
import { execute, simulate, type Verdict } from "../chain/transactions.ts";
import { type Action, ActionError, buildAction, openVaultInstructions } from "../swig/actions.ts";
import { walletAddress } from "../swig/addresses.ts";
import { type AuthorityKey, createKey, keypairFrom, toAuthorityInfo } from "../swig/keys.ts";
import { encodePermissions, type Permission } from "../swig/permissions.ts";
import {
  loadSwig,
  loadWallet,
  type Token,
  tokenProgramId,
  type WalletView,
} from "../swig/wallet.ts";
import { EMPTY_FORM } from "./composer.ts";
import type { AppId } from "./examples.ts";
import { type Attempted, describeLeftovers, type Explanation, explain } from "./explain.ts";
import { roleName } from "./names.ts";
import { changesBetween, type Outcome, type Receipt } from "./receipts.ts";
import { type Habit, readSaved, type SavedRole, type SavedWallet, writeSaved } from "./saved.ts";
import { describeAction } from "./sentences.ts";
import { type ControlId, controlOf } from "./story.ts";
import { USDC } from "./tokens.ts";

export interface DraftPermission {
  /** Stable while editing, so a row keeps its half-typed text when another row is removed. */
  readonly id: string;
  readonly permission: Permission;
}

/** Changes that are not on chain yet: a role that asks to join, or new permissions for one. */
export interface RoleDraft extends Habit {
  readonly id: string;
  /** Null for a role that does not exist yet. */
  readonly roleId: number | null;
  readonly name: string;
  readonly app: AppId | null;
  readonly address: string | null;
  readonly key: AuthorityKey;
  readonly sessionSlots: bigint | null;
  readonly permissions: readonly DraftPermission[];
  /** Why the program refused the last attempt to save it. */
  readonly refusal: string | null;
  /** It is no longer what the app asked for, so it is worth keeping. */
  readonly isChanged: boolean;
}

export interface OpenWallet {
  readonly saved: SavedWallet;
  readonly view: WalletView;
}

export type Stage =
  | { readonly kind: "connecting" }
  | { readonly kind: "offline" }
  | { readonly kind: "choosing"; readonly note: string | null }
  | { readonly kind: "creating"; readonly control: ControlId }
  | { readonly kind: "open"; readonly wallet: OpenWallet };

interface SimulatorState {
  readonly stage: Stage;
  /** The web page that is open: a role's id, or the id of an app that has no role yet. */
  readonly page: string | null;
  /** Where the slider is, in slots since the timeline's start. */
  readonly moment: bigint;
  readonly drafts: readonly RoleDraft[];
  /** The role that signs when a role is added or changed. */
  readonly managerId: number;
  /** A request is being approved. Its page stays open until that is done. */
  readonly isSigning: boolean;
  /** What the app is waiting for. Only one change to the chain runs at a time. */
  readonly busy: string | null;
  readonly problem: string | null;
}

export const useSimulator = create<SimulatorState>()(() => ({
  stage: { kind: "connecting" },
  page: null,
  moment: 0n,
  drafts: [],
  managerId: 0,
  isSigning: false,
  busy: null,
  problem: null,
}));

const { getState, setState } = useSimulator;
const SOL = 1_000_000_000n;
const CONTACT_LAMPORTS = SOL;
/** Three months of every example fit, and so does this in the browser's storage. */
const MOST_RECEIPTS = 300;

export function openWallet(): OpenWallet {
  const { stage } = getState();
  if (stage.kind !== "open") throw new Error("No wallet is open.");
  return stage.wallet;
}

export function show(saved: SavedWallet, view: WalletView): void {
  writeSaved(saved);
  setState({ stage: { kind: "open", wallet: { saved, view } } });
}

function configOf(saved: Pick<SavedWallet, "walletId">): PublicKey {
  return findSwigPda(Uint8Array.from(Buffer.from(saved.walletId, "hex")));
}

/** One-time budgets shrink on chain. Give them back the size they were saved with. */
function withOriginalSizes(saved: Pick<SavedWallet, "roles">, view: WalletView): WalletView {
  const roles = view.roles.map((role) => {
    const originals = saved.roles.find((entry) => entry.id === role.id)?.permissions ?? [];
    const permissions = role.permissions.map((granted, index) => {
      const original = originals[index];
      return original?.kind === granted.permission.kind
        ? { ...granted, permission: original }
        : granted;
    });
    return { ...role, permissions };
  });
  return { ...view, roles };
}

async function readWallet(saved: Omit<SavedWallet, "start">): Promise<WalletView | null> {
  const view = await loadWallet({
    config: configOf(saved),
    sponsor: keypairFrom(saved.sponsorSecret).publicKey,
    tokens: saved.tokens,
    stakeCount: saved.stakeCount,
    hasVault: saved.hasVault,
  });
  return view === null ? null : withOriginalSizes(saved, view);
}

function messageOf(error: unknown): string {
  if (error instanceof TypeError) return "The local chain is not answering. Is it still running?";
  return error instanceof Error ? error.message : String(error);
}

/** Runs one change at a time and turns a failure into a message instead of a dead screen. */
export async function whileBusy(label: string, work: () => Promise<void>): Promise<void> {
  if (getState().busy !== null) return;
  setState({ busy: label, problem: null });
  try {
    await work();
  } catch (error) {
    setState({ problem: messageOf(error) });
  } finally {
    setState({ busy: null });
  }
}

export function dismissProblem(): void {
  setState({ problem: null });
}

/** What to open when nothing was picked: whoever joined last. A new swig has nobody yet. */
function firstPage({ roles }: SavedWallet): string | null {
  const newest = roles.at(-1);
  return newest === undefined || newest.app === null ? null : String(newest.id);
}

// Opening and starting over

export async function connect(): Promise<void> {
  setState({ stage: { kind: "connecting" } });
  try {
    await readClock();
    const saved = readSaved();
    const view = saved === null ? null : await readWallet(saved);
    if (saved !== null && view !== null) {
      show(saved, view);
      setState({ page: firstPage(saved), isSigning: false });
      showNow();
      return;
    }
    const note =
      saved === null
        ? null
        : "The local chain was restarted, so your last swig is gone. Create a new one.";
    writeSaved(null);
    setState({ stage: { kind: "choosing", note } });
  } catch {
    setState({ stage: { kind: "offline" } });
  }
}

/** Notices when the chain goes away or comes back. */
export async function tick(): Promise<void> {
  const { stage, busy } = getState();
  if (busy !== null || stage.kind === "creating" || stage.kind === "connecting") return;
  try {
    await readClock();
    if (stage.kind === "offline") await connect();
  } catch {
    if (stage.kind !== "offline") setState({ stage: { kind: "offline" } });
  }
}

const FRESH = {
  page: null,
  moment: 0n,
  drafts: [],
  managerId: 0,
  isSigning: false,
  problem: null,
} as const;

export function startOver(): void {
  writeSaved(null);
  setState({ ...FRESH, stage: { kind: "choosing", note: null } });
}

/** Moves the slider to the chain's present, after something was done by hand. */
export function showNow(): void {
  const { stage } = getState();
  if (stage.kind !== "open") return;
  const { saved, view } = stage.wallet;
  setState({ moment: view.slot - saved.start.slot });
}

const FIRST_TOKENS: readonly Token[] = [USDC];

export async function fundContact(address: PublicKey, tokens: readonly Token[]): Promise<void> {
  await setLamports(address, CONTACT_LAMPORTS);
  await Promise.all(
    tokens.map((token) =>
      setTokenBalance(address, new PublicKey(token.mint), 0n, tokenProgramId(token)),
    ),
  );
}

/** One role, its owner, with 100 SOL and 5,000 USDC to look after. */
async function createWallet(control: ControlId): Promise<OpenWallet> {
  const id = crypto.getRandomValues(new Uint8Array(32));
  const sponsor = Keypair.generate();
  const bob = Keypair.generate().publicKey;
  await Promise.all([setLamports(sponsor.publicKey, 1_000n * SOL), fundContact(bob, FIRST_TOKENS)]);

  const key = createKey(controlOf(control).keyKind);
  const permissions: readonly Permission[] = [{ kind: "all" }];
  const { verdict } = await execute({
    sponsor,
    signers: [],
    instructions: [
      await getCreateSwigInstruction({
        payer: sponsor.publicKey,
        id,
        authorityInfo: toAuthorityInfo(key, null),
        actions: encodePermissions(permissions),
      }),
    ],
  });
  if (verdict.kind === "refused") {
    throw new Error("The chain refused to create the wallet. Restart surfpool and try again.");
  }
  const wallet = walletAddress(findSwigPda(id));
  await setLamports(wallet, 100n * SOL);
  for (const token of FIRST_TOKENS) {
    const amount = 5_000n * 10n ** BigInt(token.decimals);
    await setTokenBalance(wallet, new PublicKey(token.mint), amount, tokenProgramId(token));
  }
  const owner: SavedRole = {
    id: 0,
    name: "Owner",
    app: null,
    address: null,
    key,
    sessionSecret: null,
    permissions,
    form: { ...EMPTY_FORM, asset: USDC.mint, amount: "100", recipient: "Bob" },
    every: null,
  };
  const unread: Omit<SavedWallet, "start"> = {
    walletId: Buffer.from(id).toString("hex"),
    sponsorSecret: Buffer.from(sponsor.secretKey).toString("hex"),
    control,
    roles: [owner],
    contacts: [{ name: "Bob", address: bob.toBase58() }],
    tokens: FIRST_TOKENS,
    stakeCount: 0,
    hasVault: false,
    receipts: [],
  };
  const view = await readWallet(unread);
  if (view === null) throw new Error("The new wallet could not be read back.");
  return { saved: { ...unread, start: { slot: view.slot, view } }, view };
}

/** A fresh swig: the chosen key becomes its first role, and nobody else can use it yet. */
export async function createSwig(control: ControlId): Promise<void> {
  if (getState().stage.kind === "creating") return;
  setState({ stage: { kind: "creating", control }, problem: null });
  try {
    const { saved, view } = await createWallet(control);
    setState(FRESH);
    show(saved, view);
  } catch (error) {
    setState({ stage: { kind: "choosing", note: null }, problem: messageOf(error) });
  }
}

// Doing things as a role

interface Prepared {
  readonly slot: bigint;
  readonly verdict: Verdict;
  readonly signature: string | null;
}

async function requestFor(saved: SavedWallet, roleId: number, action: Action) {
  const role = saved.roles.find((entry) => entry.id === roleId);
  if (role === undefined) throw new ActionError("This role no longer exists.");
  const [swig, clock] = await Promise.all([loadSwig(configOf(saved)), readClock()]);
  if (swig === null) throw new ActionError("This wallet is closed.");
  const sponsor = keypairFrom(saved.sponsorSecret);
  const built = await buildAction(
    {
      swig,
      slot: clock.slot,
      roleId,
      key: role.key,
      sessionSecret: role.sessionSecret,
      sponsor: sponsor.publicKey,
    },
    action,
  );
  return { slot: clock.slot, request: { ...built, sponsor } };
}

async function send(saved: SavedWallet, roleId: number, action: Action): Promise<Prepared> {
  const { slot, request } = await requestFor(saved, roleId, action);
  const { verdict, sent } = await execute(request);
  return { slot, verdict, signature: sent?.signature ?? null };
}

export type Preview =
  | { readonly kind: "allowed"; readonly note: string | null }
  | { readonly kind: "refused"; readonly explanation: Explanation }
  /** It never reaches the chain: something has to happen first. */
  | { readonly kind: "blocked"; readonly reason: string };

/** Asks the real program what would happen, without changing anything. */
export async function preview(
  wallet: OpenWallet,
  roleId: number,
  action: Action,
): Promise<Preview> {
  try {
    const { slot, request } = await requestFor(wallet.saved, roleId, action);
    const verdict = await simulate(request);
    const attempted: Attempted = { ...wallet, slot, roleId, action };
    return verdict.kind === "allowed"
      ? { kind: "allowed", note: describeLeftovers(attempted) }
      : { kind: "refused", explanation: explain(attempted, verdict.refusal) };
  } catch (error) {
    return { kind: "blocked", reason: messageOf(error) };
  }
}

/** What the browser has to remember after an action went through. */
function remember(saved: SavedWallet, roleId: number, action: Action): SavedWallet {
  const patchRole = (id: number, patch: Partial<SavedRole>): SavedWallet => ({
    ...saved,
    roles: saved.roles.map((role) => (role.id === id ? { ...role, ...patch } : role)),
  });
  switch (action.kind) {
    case "startSession":
      return patchRole(roleId, { sessionSecret: action.sessionSecret });
    case "updateRole":
      return patchRole(action.roleId, { permissions: action.permissions });
    case "replaceKey":
      return patchRole(action.roleId, { key: action.key, sessionSecret: null });
    case "removeRole":
      return {
        ...saved,
        roles: saved.roles.filter((role) => role.id !== action.roleId),
      };
    case "stake":
      return { ...saved, stakeCount: Math.max(saved.stakeCount, action.index + 1) };
    default:
      return saved;
  }
}

function remembered(saved: SavedWallet, view: WalletView, receipt: Omit<Receipt, "id">): void {
  const id = (saved.receipts[0]?.id ?? 0) + 1;
  const receipts = [{ ...receipt, id }, ...saved.receipts].slice(0, MOST_RECEIPTS);
  show({ ...saved, receipts }, view);
}

/** Nothing on screen may point at a role that is gone. Its app is still there, without a role. */
function forget({ roles }: SavedWallet, roleId: number): void {
  const app = roles.find((role) => role.id === roleId)?.app ?? null;
  setState((state) => ({
    page: state.page === String(roleId) ? app : state.page,
    managerId: state.managerId === roleId ? 0 : state.managerId,
    drafts: state.drafts.filter((draft) => draft.roleId !== roleId),
  }));
}

interface Performed {
  readonly outcome: Outcome;
  /** The wallet was closed by it, so there is nothing left to show. */
  readonly isClosed: boolean;
}

export async function perform(roleId: number, action: Action, isTheft = false): Promise<Performed> {
  const before = openWallet();
  const { slot, verdict, signature } = await send(before.saved, roleId, action);
  const attempted: Attempted = { ...before, slot, roleId, action };
  const outcome: Outcome =
    verdict.kind === "allowed"
      ? { kind: "allowed", signature: signature ?? "" }
      : { kind: "refused", explanation: explain(attempted, verdict.refusal) };

  const isAllowed = verdict.kind === "allowed";
  const saved = isAllowed ? remember(before.saved, roleId, action) : before.saved;
  const view = await readWallet(saved);
  if (view === null) {
    writeSaved(null);
    setState({
      ...FRESH,
      stage: {
        kind: "choosing",
        note: "The wallet is closed for good: its address can never be used again. Create a new one.",
      },
    });
    return { outcome, isClosed: true };
  }
  remembered(saved, view, {
    roleId,
    roleName: roleName(before.saved, roleId),
    action,
    sentence: describeAction(before, roleId, action),
    isTheft,
    slot,
    outcome,
    changes: isAllowed ? changesBetween(saved, before.view, view) : [],
    logs: verdict.logs,
    view,
  });
  if (isAllowed && action.kind === "removeRole") forget(before.saved, action.roleId);
  return { outcome, isClosed: false };
}

/** Writes down that a role had nothing to do, so its week is not a mystery. */
export function skipTurn(roleId: number, reason: string): void {
  const { saved, view } = openWallet();
  remembered(saved, view, {
    roleId,
    roleName: roleName(saved, roleId),
    action: null,
    sentence: "do nothing",
    isTheft: false,
    slot: view.slot,
    outcome: { kind: "skipped", reason },
    changes: [],
    logs: [],
    view,
  });
}

// Time

export async function moveClock(slots: bigint): Promise<void> {
  if (slots > 0n) await travel(slots);
  const { saved } = openWallet();
  const view = await readWallet(saved);
  if (view !== null) show(saved, view);
}

// Money and places

export async function setSubAccountMoney(address: string, amount: bigint): Promise<void> {
  await setLamports(new PublicKey(address), amount);
  await moveClock(0n);
}

export function addMoney(asset: string | null, amount: bigint): Promise<void> {
  return whileBusy("Adding money", async () => {
    const { saved, view } = openWallet();
    const address = new PublicKey(view.address);
    if (asset === null) {
      await setLamports(address, view.lamports + amount);
    } else {
      const holding = view.tokens.find((entry) => entry.token.mint === asset);
      if (holding === undefined) return;
      await setTokenBalance(
        address,
        new PublicKey(asset),
        (holding.amount ?? 0n) + amount,
        tokenProgramId(holding.token),
      );
    }
    const next = await readWallet(saved);
    if (next !== null) show(saved, next);
  });
}

const MINT_DECIMALS_OFFSET = 44;
const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

/** Any mainnet token works: the local chain copies its mint the first time it is read. */
export function addToken(symbol: string, mint: string): Promise<void> {
  return whileBusy("Looking up the token", async () => {
    const { saved } = openWallet();
    if (saved.tokens.some((token) => token.mint === mint)) {
      throw new Error("That token is already here.");
    }
    const account = await connection.getAccountInfo(new PublicKey(mint));
    const owner = account?.owner.toBase58();
    if (account == null || (owner !== TOKEN_PROGRAM && owner !== TOKEN_2022_PROGRAM)) {
      throw new Error("There is no token at that address on mainnet.");
    }
    const decimals = account.data[MINT_DECIMALS_OFFSET];
    if (decimals === undefined) throw new Error("That address is not a token.");
    const token: Token = {
      mint,
      symbol,
      decimals,
      program: owner === TOKEN_PROGRAM ? "token" : "token-2022",
    };
    const next = { ...saved, tokens: [...saved.tokens, token] };
    const owners = [
      walletAddress(configOf(saved)),
      ...saved.contacts.map((contact) => new PublicKey(contact.address)),
    ];
    for (const address of owners) {
      await setTokenBalance(address, new PublicKey(mint), 0n, tokenProgramId(token));
    }
    const view = await readWallet(next);
    if (view !== null) show(next, view);
  });
}

export async function createVault(): Promise<void> {
  const { saved } = openWallet();
  const sponsor = keypairFrom(saved.sponsorSecret);
  const instructions = await openVaultInstructions(sponsor.publicKey, configOf(saved));
  const { verdict } = await execute({ sponsor, signers: [], instructions });
  if (verdict.kind === "refused") throw new Error("Could not open the vault.");
  const next = { ...saved, hasVault: true };
  const view = await readWallet(next);
  if (view !== null) show(next, view);
}

export function openVault(): Promise<void> {
  return whileBusy("Opening the vault", createVault);
}

// While editing: a swapped store would start empty behind a page that is already connected.
import.meta.hot?.accept(() => location.reload());
