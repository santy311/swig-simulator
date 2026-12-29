import { Keypair, PublicKey } from "@solana/web3.js";
import { SLOTS_PER_UNIT } from "../chain/duration.ts";
import type { Action } from "../swig/actions.ts";
import { vaultAddress } from "../swig/addresses.ts";
import { createKey, keypairFrom } from "../swig/keys.ts";
import { limitOf, type Permission, type PermissionKind } from "../swig/permissions.ts";
import { type RoleView, type Token, tokenAccountOf } from "../swig/wallet.ts";
import { defaultPermission, type PermissionDefaults } from "./catalog.ts";
import { EMPTY_FORM, subAccountKey } from "./composer.ts";
import { type AppId, appOf, type ExampleAddresses, isFixed } from "./examples.ts";
import { changeHabit, startOverWith } from "./guide.ts";
import { spendOf } from "./limits.ts";
import { createVault, setSubAccountMoney } from "./money.ts";
import { addressName } from "./names.ts";
import type { SavedRole } from "./saved.ts";
import {
  type DraftPermission,
  fundContact,
  type OpenWallet,
  openWallet,
  perform,
  type RoleDraft,
  show,
  signerOf,
  useSimulator,
  whileBusy,
} from "./store.ts";
import { USDC } from "./tokens.ts";

const { getState, setState } = useSimulator;

/** What a sub-account starts with. */
export const SUB_ACCOUNT_LAMPORTS = 10_000_000_000n;

// What is open

/** Leaving an app drops its request for a role, unless something in it was changed. */
function open(page: string | null): void {
  setState((state) => ({
    page,
    isRoleOpen: false,
    isSigning: false,
    drafts: state.drafts.filter(
      (draft) => draft.roleId !== null || draft.isChanged || draft.app === page,
    ),
  }));
}

/** Somebody can still be on screen for a moment after the chain took them out. */
export function openRole(roleId: number): void {
  if (openWallet().saved.roles.some((role) => role.id === roleId)) open(String(roleId));
}

export function openApp(id: AppId): void {
  open(id);
}

/** Time stops while somebody looks at a role. */
export function showRole(): void {
  setState({ isRoleOpen: true, isPlaying: false });
}

/** Closing it while it is being signed is a no. */
export function hideRole(): void {
  setState({ isRoleOpen: false, isSigning: false });
}

/** Who approves. What was refused before was another question. */
export function setManager(managerId: number): void {
  setState((state) => ({
    managerId,
    drafts: state.drafts.map((draft) => ({ ...draft, refusal: null })),
  }));
}

// Drafts

function draftPermission(permission: Permission): DraftPermission {
  return { id: crypto.randomUUID(), permission };
}

async function vaultOf({ saved, view }: OpenWallet): Promise<string> {
  const sponsor = keypairFrom(saved.sponsorSecret).publicKey;
  return (await vaultAddress(sponsor, new PublicKey(view.address))).toBase58();
}

function otherRoleOf({ saved }: OpenWallet): number {
  return saved.roles.findLast((role) => role.id !== 0)?.id ?? 0;
}

async function defaultsFor(
  wallet: OpenWallet,
  own: string | null,
  token: Token | null,
): Promise<PermissionDefaults> {
  const { saved, view } = wallet;
  const picked = token ?? saved.tokens[0] ?? USDC;
  const recipient = own ?? saved.contacts[0]?.address ?? view.address;
  return {
    recipient,
    token: picked,
    recipientTokenAccount: tokenAccountOf(new PublicKey(recipient), picked).toBase58(),
    otherRoleId: otherRoleOf(wallet),
    subAccountId: view.subAccounts.find((sub) => sub.version === 2)?.id ?? 0,
    vault: await vaultOf(wallet),
  };
}

function freshName(base: string): string {
  const { roles, contacts } = openWallet().saved;
  const taken = new Set(["You", ...[...roles, ...contacts].map((entry) => entry.name)]);
  if (!taken.has(base)) return base;
  let number = 2;
  while (taken.has(`${base} ${number}`)) number += 1;
  return `${base} ${number}`;
}

/** Somebody asks for a role. Nothing exists on chain until the owner approves. */
export async function askToJoin(id: AppId): Promise<RoleDraft> {
  const wallet = openWallet();
  const vault = await vaultOf(wallet);
  // Nothing waits from here on, so asking twice at once still makes one request.
  const asked = getState().drafts.find((entry) => entry.roleId === null && entry.app === id);
  if (asked !== undefined) return asked;
  const app = appOf(id);
  const address = Keypair.generate().publicKey;
  const addresses: ExampleAddresses = {
    own: address.toBase58(),
    ownUsdc: tokenAccountOf(address, USDC).toBase58(),
    vault,
  };
  const draft: RoleDraft = {
    id: crypto.randomUUID(),
    roleId: null,
    name: freshName(app.name),
    app: id,
    address: addresses.own,
    key: createKey(app.keyKind),
    sessionSlots: app.sessionSlots,
    permissions: app.permissions(addresses).map(draftPermission),
    form: { ...EMPTY_FORM, recipient: addresses.own, ...app.form(addresses) },
    every: app.every,
    refusal: null,
    isChanged: false,
  };
  setState((state) => ({ drafts: [...state.drafts, draft] }));
  return draft;
}

/** The swig as it will be once a draft is approved, to show what that means. */
export function withDraft({ saved, view }: OpenWallet, draft: RoleDraft): OpenWallet {
  const { name, app, address, key, sessionSlots, form, every } = draft;
  const id = draft.roleId ?? Math.max(...view.roles.map((role) => role.id)) + 1;
  const permissions = draft.permissions.map((row) => row.permission);
  const isOther = (other: { readonly id: number }) => other.id !== id;
  const role: SavedRole = {
    id,
    name,
    app,
    address,
    key,
    sessionSecret: saved.roles.find((other) => other.id === id)?.sessionSecret ?? null,
    permissions,
    form,
    every,
  };
  const onChain: RoleView = {
    id,
    keyKind: key.kind,
    address: address ?? "",
    session: sessionSlots === null ? null : { maxSlots: sessionSlots, key: null, expiresAt: 0n },
    permissions: permissions.map((permission) => {
      const limit = limitOf(permission);
      return { permission, usage: limit === null ? null : { remaining: limit, windowEnd: null } };
    }),
  };
  const isKnown = address === null || saved.contacts.some((other) => other.address === address);
  const contacts = isKnown ? saved.contacts : [...saved.contacts, { name, address }];
  return {
    saved: { ...saved, contacts, roles: [...saved.roles.filter(isOther), role] },
    view: { ...view, roles: [...view.roles.filter(isOther), onChain] },
  };
}

/** Numbered rows, so a row is still the same row once editing it has started a draft. */
function savedRows(role: RoleView): DraftPermission[] {
  return role.permissions.map(({ permission }, index) => ({ id: String(index), permission }));
}

/** A role as it is on chain now, for whoever wants to change it. */
export function draftFrom({ saved, view }: OpenWallet, roleId: number): RoleDraft {
  const role = saved.roles.find((entry) => entry.id === roleId);
  const onChain = view.roles.find((entry) => entry.id === roleId);
  if (role === undefined || onChain === undefined) throw new Error("This role no longer exists.");
  return {
    ...role,
    id: crypto.randomUUID(),
    roleId,
    sessionSlots: onChain.session?.maxSlots ?? null,
    permissions: savedRows(onChain),
    refusal: null,
    isChanged: false,
  };
}

/** The open draft for an existing role. */
function draftOf(roleId: number): RoleDraft {
  const existing = getState().drafts.find((draft) => draft.roleId === roleId);
  if (existing !== undefined) return existing;
  const draft = draftFrom(openWallet(), roleId);
  setState((state) => ({ drafts: [...state.drafts, draft] }));
  return draft;
}

/** `card` is a role id or a draft id. Editing an existing role starts a draft. */
export function changePermissions(
  card: string,
  change: (rows: readonly DraftPermission[]) => readonly DraftPermission[],
): void {
  const draft = getState().drafts.find((entry) => entry.id === card) ?? draftOf(Number(card));
  changeDraft(draft.id, { permissions: change(draft.permissions) });
}

export function changeDraft(id: string, patch: Partial<Omit<RoleDraft, "id" | "roleId">>): void {
  setState((state) => ({
    drafts: state.drafts.map((draft) =>
      draft.id === id ? { ...draft, refusal: null, isChanged: true, ...patch } : draft,
    ),
  }));
}

/**
 * The amount picked on Grow's page is what it invests every month, and also all it may spend. Its
 * role only changes once you approve.
 */
export async function pickInvestment(roleId: number | null, dollars: number): Promise<void> {
  const { id, form, permissions } = roleId === null ? await askToJoin("grow") : draftOf(roleId);
  const amount = BigInt(dollars) * 10n ** BigInt(USDC.decimals);
  changeDraft(id, {
    form: { ...form, amount: String(dollars) },
    permissions: permissions.map((row) =>
      row.permission.kind === "tokenRecurring"
        ? { ...row, permission: { ...row.permission, amount } }
        : row,
    ),
  });
  const role = openWallet().saved.roles.find((entry) => entry.id === roleId);
  if (role?.form.amount === String(dollars)) discardDraft(id);
}

export function discardDraft(id: string): void {
  setState((state) => ({ drafts: state.drafts.filter((draft) => draft.id !== id) }));
}

function addressOf(card: string): string | null {
  const draft = getState().drafts.find((entry) => entry.id === card);
  if (draft !== undefined) return draft.address;
  return openWallet().saved.roles.find((role) => String(role.id) === card)?.address ?? null;
}

const PACES = {
  day: SLOTS_PER_UNIT.days,
  week: SLOTS_PER_UNIT.weeks,
  month: SLOTS_PER_UNIT.months,
};

/** How often somebody comes. Every day when they do nothing by themselves. */
function paceOf(card: string): bigint {
  const draft = getState().drafts.find((entry) => entry.id === card);
  const roleId = draft === undefined ? card : String(draft.roleId);
  const role = openWallet().saved.roles.find((entry) => String(entry.id) === roleId);
  return PACES[(role ?? draft)?.every ?? "day"];
}

/** The suggested size, or more when this action needs more, as often as it is needed. */
function enoughFor(permission: Permission, action: Action, pace: bigint): Permission {
  if (permission.kind === "manageLocks" && action.kind === "lock") {
    return action.slots > permission.maxSlots
      ? { ...permission, maxSlots: action.slots }
      : permission;
  }
  if (!("amount" in permission)) return permission;
  const needed = spendOf(action)?.amount ?? 0n;
  const amount = needed > permission.amount ? needed : permission.amount;
  return "window" in permission
    ? { ...permission, amount, window: pace }
    : { ...permission, amount };
}

/** With an action, the permission is about what it is about, and large enough for it. */
export async function addPermission(
  card: string,
  kind: PermissionKind,
  action: Action | null = null,
): Promise<void> {
  const token = action === null ? null : (spendOf(action)?.token ?? null);
  const usual = await defaultsFor(openWallet(), addressOf(card), token);
  const defaults = action?.kind === "replaceKey" ? { ...usual, otherRoleId: action.roleId } : usual;
  const suggested = defaultPermission(kind, defaults);
  const added = draftPermission(
    action === null ? suggested : enoughFor(suggested, action, paceOf(card)),
  );
  changePermissions(card, (rows) => [...rows, added]);
}

/** Turns a rule into another one of the same group. */
export async function changeKind(card: string, rowId: string, kind: PermissionKind): Promise<void> {
  const defaults = await defaultsFor(openWallet(), addressOf(card), null);
  const permission = defaultPermission(kind, defaults);
  changePermissions(card, (rows) =>
    rows.map((row) => (row.id === rowId ? { ...row, permission } : row)),
  );
}

/**
 * A token limit only keeps the token account of whom it pays. This remembers whose it is, unless
 * the swig on screen knows it already: that one includes whoever is only asking.
 */
export function rememberRecipient(onScreen: OpenWallet, address: string): void {
  if (onScreen.saved.contacts.some((contact) => contact.address === address)) return;
  const { saved, view } = openWallet();
  const contact = { name: addressName(saved, view, address), address };
  show({ ...saved, contacts: [...saved.contacts, contact] }, view);
}

/** Adds what a refused action was missing. */
export async function applyFixes(
  card: string,
  kinds: readonly PermissionKind[],
  action: Action,
): Promise<void> {
  for (const kind of kinds) await addPermission(card, kind, action);
}

// Putting it on chain

/** Asks the chain to accept a draft. False when it refused, and the draft says why. */
async function submit(draft: RoleDraft, action: Action): Promise<boolean> {
  const signer = signerOf(openWallet(), getState().managerId);
  const { outcome, isClosed } = await perform(signer, action);
  if (isClosed) return false;
  if (outcome.kind === "refused") {
    changeDraft(draft.id, { refusal: outcome.explanation.reason, isChanged: draft.isChanged });
    return false;
  }
  return true;
}

/** False when the chain refused. */
async function join(draft: RoleDraft, permissions: readonly Permission[]): Promise<boolean> {
  const { app, address, key, sessionSlots, form, every } = draft;
  if (app === null || address === null) throw new Error("This role has nowhere to receive money.");
  await fundContact(new PublicKey(address), openWallet().saved.tokens);
  if (!(await submit(draft, { kind: "addRole", key, sessionSlots, permissions }))) return false;

  const { saved, view } = openWallet();
  // Role ids only ever go up, so the newest role is the one that was just added.
  const roleId = Math.max(...view.roles.map((role) => role.id));
  const name = freshName(draft.name.trim() || appOf(app).name);
  const role: SavedRole = {
    id: roleId,
    name,
    app,
    address,
    key,
    sessionSecret: null,
    permissions,
    form,
    every,
  };
  const contacts = [...saved.contacts, { name, address }];
  // The transaction itself does not know what the role is called.
  const receipts = saved.receipts.map((receipt, index) =>
    index === 0 ? { ...receipt, sentence: `add ${name}` } : receipt,
  );
  show({ ...saved, roles: [...saved.roles, role], contacts, receipts }, view);
  discardDraft(draft.id);
  openRole(roleId);
  if (appOf(app).hasSubAccount) {
    await perform(roleId, { kind: "createSubAccount", version: 2 });
    const opened = openWallet().view.subAccounts.at(-1);
    if (opened !== undefined) {
      changeHabit(roleId, { form: { ...form, subAccount: subAccountKey(opened) } });
      await setSubAccountMoney(opened.address, SUB_ACCOUNT_LAMPORTS);
    }
  }
  return true;
}

async function change(draft: RoleDraft, roleId: number, permissions: readonly Permission[]) {
  if (!(await submit(draft, { kind: "updateRole", roleId, permissions }))) return false;
  discardDraft(draft.id);
  // What an example takes is part of what was approved.
  if (isFixed(draft.app)) changeHabit(roleId, { form: draft.form });
  return true;
}

export function saveDraft(id: string): Promise<void> {
  return whileBusy("Saving", async () => {
    const draft = getState().drafts.find((entry) => entry.id === id);
    if (draft === undefined) return;
    const { roleId } = draft;
    const permissions = draft.permissions.map((entry) => entry.permission);
    const isAboutVault = permissions.some((permission) => permission.kind === "programScope");
    await startOverWith(async () => {
      if (isAboutVault && !openWallet().saved.hasVault) await createVault();
      return roleId === null ? join(draft, permissions) : change(draft, roleId, permissions);
    });
  });
}

/** Once it is signed. The popup stays open until the chain has answered, or when it says no. */
export async function approve(id: string): Promise<void> {
  await saveDraft(id);
  setState({ isSigning: false });
  if (getState().drafts.every((draft) => draft.id !== id)) hideRole();
}
