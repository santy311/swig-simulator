import { Keypair, PublicKey } from "@solana/web3.js";
import { findSwigPda, getCreateSwigInstruction } from "@swig-wallet/classic";
import { create } from "zustand";
import {
  readChain,
  readClock,
  restoreChain,
  setLamports,
  setTokenBalance,
  travel,
} from "../chain/connection.ts";
import { execute, type SentTransaction, simulate, type Verdict } from "../chain/transactions.ts";
import { type Action, ActionError, buildAction } from "../swig/actions.ts";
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
import { mayManage } from "./limits.ts";
import { roleName } from "./names.ts";
import { changesBetween, type Outcome, type Receipt } from "./receipts.ts";
import {
  type Habit,
  hasSaved,
  readSaved,
  type SavedRole,
  type SavedWallet,
  writeSaved,
} from "./saved.ts";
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
  /** The chain could not be started in this browser. */
  | { readonly kind: "failed" }
  | { readonly kind: "choosing"; readonly note: string | null }
  | { readonly kind: "creating"; readonly control: ControlId }
  | { readonly kind: "open"; readonly wallet: OpenWallet };

export interface SimulatorState {
  readonly stage: Stage;
  /** The web page that is open: a role's id, or the id of an app that has no role yet. */
  readonly page: string | null;
  /** The popup with the role of that page: to approve it, to look at it, or to change it. */
  readonly isRoleOpen: boolean;
  /** Where the slider is, in slots since the timeline's start. */
  readonly moment: bigint;
  /** The three months go on by themselves. */
  readonly isPlaying: boolean;
  readonly drafts: readonly RoleDraft[];
  /** The role that signs when a role is added or changed. */
  readonly managerId: number;
  /** A request is being approved. Its page stays open until that is done. */
  readonly isSigning: boolean;
  /** What the app is waiting for. Only one change to the chain runs at a time. */
  readonly busy: string | null;
  /** Time has moved to a turn that nobody took yet. Half a step is not worth seeing. */
  readonly isMidTurn: boolean;
  readonly problem: string | null;
}

export const useSimulator = create<SimulatorState>()(() => ({
  stage: { kind: "connecting" },
  page: null,
  isRoleOpen: false,
  moment: 0n,
  isPlaying: false,
  drafts: [],
  managerId: 0,
  isSigning: false,
  busy: null,
  isMidTurn: false,
  problem: null,
}));

const { getState, setState } = useSimulator;
const SOL = 1_000_000_000n;
const CONTACT_LAMPORTS = SOL;
/** Three months of every example are about 200. Many more may not fit in the browser's storage. */
const MOST_RECEIPTS = 600;

export function openWallet(): OpenWallet {
  const { stage } = getState();
  if (stage.kind !== "open") throw new Error("No wallet is open.");
  return stage.wallet;
}

/** Who signs a change: whoever was picked, or else the first who may. */
export function signerOf({ view }: OpenWallet, managerId: number): number {
  const managers = view.roles.filter(mayManage);
  const signer = managers.find((role) => role.id === managerId) ?? managers[0];
  return signer?.id ?? managerId;
}

export function show(saved: SavedWallet, view: WalletView): void {
  setState({ stage: { kind: "open", wallet: { saved, view } } });
}

/** Keeps what is on screen for the next visit. */
export function save(): void {
  const { stage, moment } = getState();
  if (stage.kind !== "open") return;
  try {
    writeSaved({ wallet: stage.wallet.saved, moment, chain: readChain() });
  } catch {
    // The browser is full. Everything goes on, and a reload opens what was saved before.
  }
}

export function configOf(saved: Pick<SavedWallet, "walletId">): PublicKey {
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

/** What is only known once the swig exists. */
type Unread = Omit<SavedWallet, "start" | "beforePlay">;

/** Null when the wallet is closed. */
export async function readWallet(saved: Unread): Promise<WalletView | null> {
  const view = await loadWallet({
    config: configOf(saved),
    sponsor: keypairFrom(saved.sponsorSecret).publicKey,
    tokens: saved.tokens,
    stakeCount: saved.stakeCount,
    hasVault: saved.hasVault,
  });
  return view === null ? null : withOriginalSizes(saved, view);
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** What `busy` says while time moves. Nothing on screen has to wait for that. */
export const MOVING_TIME = "Simulating";
let running: Promise<void> = Promise.resolve();
let lastQuestion: Promise<void> = Promise.resolve();

/** Runs one change at a time. Time stops where it is for anything else that somebody wants. */
export async function whileBusy(label: string, work: () => Promise<void>): Promise<void> {
  if (getState().busy === MOVING_TIME) {
    showNow();
    await running;
  }
  if (getState().busy !== null) return;
  running = run(label, work);
  await running;
}

/** Turns a failure into a message instead of a dead screen. */
async function run(label: string, work: () => Promise<void>): Promise<void> {
  setState({ busy: label, problem: null });
  try {
    await lastQuestion;
    await work();
  } catch (error) {
    setState({ problem: messageOf(error) });
  } finally {
    save();
    setState({ busy: null });
  }
}

/** For questions that leave no trace on the chain: one at a time, and never during a change. */
export function whileIdle(question: () => Promise<void>): Promise<void> {
  const turn = lastQuestion.then(async () => {
    if (getState().busy === null) await question();
  });
  lastQuestion = turn.catch(() => undefined);
  return turn;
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
    if (saved !== null) {
      restoreChain(saved.chain);
      const { wallet } = saved;
      const view = await readWallet(wallet);
      if (view !== null) {
        show(wallet, view);
        setState({ page: firstPage(wallet), isRoleOpen: false, isSigning: false });
        setState({ moment: saved.moment });
        return;
      }
    }
    const isOutdated = saved === null && hasSaved();
    const note = isOutdated ? "This is a new version, so your swig starts over." : null;
    writeSaved(null);
    setState({ stage: { kind: "choosing", note } });
  } catch {
    setState({ stage: { kind: "failed" } });
  }
}

const FRESH = {
  page: null,
  isRoleOpen: false,
  moment: 0n,
  isPlaying: false,
  drafts: [],
  managerId: 0,
  isSigning: false,
  problem: null,
} as const;

export function startOver(): Promise<void> {
  return whileBusy("Starting over", async () => {
    writeSaved(null);
    setState({ ...FRESH, stage: { kind: "choosing", note: null } });
  });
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
  const { verdict, sent } = await execute({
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
    throw new Error("The chain refused to create the swig.");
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
  const unread: Unread = {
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
  if (view === null) throw new Error("The new swig could not be read back.");
  const created: Receipt = {
    id: 1,
    roleId: owner.id,
    roleName: owner.name,
    action: null,
    sentence: "create the swig",
    isTheft: false,
    // Before the start, so it belongs to no week.
    slot: view.slot - 1n,
    outcome: { kind: "allowed", signature: sent?.signature ?? "", packed: sent?.packed },
    changes: [],
    logs: verdict.logs,
    view,
  };
  const start = { slot: view.slot, view };
  return { saved: { ...unread, receipts: [created], start, beforePlay: null }, view };
}

/** A fresh swig: the chosen key becomes its first role, and nobody else can use it yet. */
export async function createSwig(control: ControlId): Promise<void> {
  if (getState().stage.kind === "creating") return;
  setState({ stage: { kind: "creating", control }, problem: null });
  try {
    const { saved, view } = await createWallet(control);
    setState(FRESH);
    show(saved, view);
    save();
  } catch (error) {
    setState({ stage: { kind: "choosing", note: null }, problem: messageOf(error) });
  }
}

// Doing things as a role

interface Prepared {
  readonly slot: bigint;
  readonly verdict: Verdict;
  /** Null when the program refused. */
  readonly sent: SentTransaction | null;
}

async function requestFor(saved: SavedWallet, roleId: number, action: Action) {
  const role = saved.roles.find((entry) => entry.id === roleId);
  if (role === undefined) throw new ActionError("This role no longer exists.");
  const [swig, clock] = await Promise.all([loadSwig(configOf(saved)), readClock()]);
  if (swig === null) throw new ActionError("Your swig is closed.");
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

export async function send(saved: SavedWallet, roleId: number, action: Action): Promise<Prepared> {
  const { slot, request } = await requestFor(saved, roleId, action);
  const { verdict, sent } = await execute(request);
  return { slot, verdict, sent };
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
export function remember(saved: SavedWallet, roleId: number, action: Action): SavedWallet {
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
    isRoleOpen: state.isRoleOpen && state.page !== String(roleId),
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
  const { slot, verdict, sent } = await send(before.saved, roleId, action);
  const attempted: Attempted = { ...before, slot, roleId, action };
  const outcome: Outcome =
    verdict.kind === "allowed"
      ? { kind: "allowed", signature: sent?.signature ?? "", packed: sent?.packed }
      : { kind: "refused", explanation: explain(attempted, verdict.refusal) };

  const isAllowed = verdict.kind === "allowed";
  const after = (saved: SavedWallet) => (isAllowed ? remember(saved, roleId, action) : saved);
  const view = await readWallet(after(before.saved));
  if (view === null) {
    writeSaved(null);
    setState({
      ...FRESH,
      stage: {
        kind: "choosing",
        note: "Your swig is closed for good: its address can never be used again. Create a new one.",
      },
    });
    return { outcome, isClosed: true };
  }
  // Somebody may have typed meanwhile.
  const saved = after(openWallet().saved);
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
  const view = await readWallet(openWallet().saved);
  // Somebody may have typed meanwhile.
  if (view !== null) show(openWallet().saved, view);
}

// While editing: a swapped store would start empty behind a page that is already connected.
import.meta.hot?.accept(() => location.reload());
