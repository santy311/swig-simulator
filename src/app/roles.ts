import { Keypair, PublicKey } from "@solana/web3.js";
import type { Action } from "../swig/actions.ts";
import { vaultAddress } from "../swig/addresses.ts";
import { createKey, keypairFrom } from "../swig/keys.ts";
import type { Permission, PermissionKind } from "../swig/permissions.ts";
import { type RoleView, type Token, tokenAccountOf } from "../swig/wallet.ts";
import { defaultPermission, type PermissionDefaults } from "./catalog.ts";
import { EMPTY_FORM } from "./composer.ts";
import { type AppId, appOf, type ExampleAddresses, isFixed } from "./examples.ts";
import { changeHabit, startTimeline } from "./guide.ts";
import { spendOf } from "./limits.ts";
import type { SavedRole } from "./saved.ts";
import {
  createVault,
  type DraftPermission,
  fundContact,
  type OpenWallet,
  openWallet,
  perform,
  type RoleDraft,
  setSubAccountMoney,
  show,
  showNow,
  useSimulator,
  whileBusy,
} from "./store.ts";
import { USDC } from "./tokens.ts";

const { getState, setState } = useSimulator;
const SUB_ACCOUNT_LAMPORTS = 10_000_000_000n;

// What is open

/** Leaving an app drops its request for a role, unless something in it was changed. */
function open(page: string | null): void {
  setState((state) => ({
    page,
    drafts: state.drafts.filter(
      (draft) => draft.roleId !== null || draft.isChanged || draft.app === page,
    ),
  }));
}

export function openRole(roleId: number): void {
  open(String(roleId));
}

export function openApp(id: AppId): void {
  open(id);
}

export function setManager(managerId: number): void {
  setState({ managerId });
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
  const taken = new Set(openWallet().saved.roles.map((role) => role.name));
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
    otherRoleId: otherRoleOf(wallet),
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

/** While it is only asking, its own address already needs a name. */
export function withNewcomer({ saved, view }: OpenWallet, draft: RoleDraft): OpenWallet {
  if (draft.address === null) return { saved, view };
  const contacts = [...saved.contacts, { name: draft.name, address: draft.address }];
  return { saved: { ...saved, contacts }, view };
}

/** Numbered rows, so a row is still the same row once editing it has started a draft. */
export function savedRows(role: RoleView): DraftPermission[] {
  return role.permissions.map(({ permission }, index) => ({ id: String(index), permission }));
}

/** The open draft for an existing role, starting from what is on chain now. */
function draftOf(roleId: number): RoleDraft {
  const { saved, view } = openWallet();
  const existing = getState().drafts.find((draft) => draft.roleId === roleId);
  if (existing !== undefined) return existing;
  const role = saved.roles.find((entry) => entry.id === roleId);
  const onChain = view.roles.find((entry) => entry.id === roleId);
  if (role === undefined || onChain === undefined) throw new Error("This role no longer exists.");
  const draft: RoleDraft = {
    ...role,
    id: crypto.randomUUID(),
    roleId,
    sessionSlots: onChain.session?.maxSlots ?? null,
    permissions: savedRows(onChain),
    refusal: null,
    isChanged: false,
  };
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

/** The suggested size, or more when this action needs more. */
function enoughFor(permission: Permission, action: Action): Permission {
  if (permission.kind === "manageLocks" && action.kind === "lock") {
    return action.slots > permission.maxSlots
      ? { ...permission, maxSlots: action.slots }
      : permission;
  }
  const needed = spendOf(action)?.amount ?? 0n;
  return "amount" in permission && needed > permission.amount
    ? { ...permission, amount: needed }
    : permission;
}

/** With an action, the permission is about its token and large enough for it. */
export async function addPermission(
  card: string,
  kind: PermissionKind,
  action: Action | null = null,
): Promise<void> {
  const token = action === null ? null : (spendOf(action)?.token ?? null);
  const defaults = await defaultsFor(openWallet(), addressOf(card), token);
  const suggested = defaultPermission(kind, defaults);
  const added = draftPermission(action === null ? suggested : enoughFor(suggested, action));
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

/** Adds what a refused action was missing to the role that tried it. */
export async function applyFixes(
  roleId: number,
  kinds: readonly PermissionKind[],
  action: Action,
): Promise<void> {
  for (const kind of kinds) await addPermission(String(roleId), kind, action);
}

// Putting it on chain

/** Asks the chain to accept a draft. False when it refused, and the draft says why. */
async function submit(draft: RoleDraft, action: Action): Promise<boolean> {
  const { outcome, isClosed } = await perform(getState().managerId, action);
  if (isClosed) return false;
  if (outcome.kind === "refused") {
    changeDraft(draft.id, { refusal: outcome.explanation.reason, isChanged: draft.isChanged });
    return false;
  }
  return true;
}

async function join(draft: RoleDraft, permissions: readonly Permission[]): Promise<void> {
  const { app, address, key, sessionSlots, form, every } = draft;
  if (app === null || address === null) throw new Error("This role has nowhere to receive money.");
  await fundContact(new PublicKey(address), openWallet().saved.tokens);
  if (!(await submit(draft, { kind: "addRole", key, sessionSlots, permissions }))) return;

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
    index === 0 ? { ...receipt, sentence: `let ${name} in` } : receipt,
  );
  show({ ...saved, roles: [...saved.roles, role], contacts, receipts }, view);
  discardDraft(draft.id);
  openRole(roleId);
  if (appOf(app).hasSubAccount) {
    await perform(roleId, { kind: "createSubAccount", version: 2 });
    const opened = openWallet().view.subAccounts.at(-1);
    if (opened !== undefined) await setSubAccountMoney(opened.address, SUB_ACCOUNT_LAMPORTS);
  }
  await startTimeline();
}

export function saveDraft(id: string): Promise<void> {
  return whileBusy("Saving", async () => {
    const draft = getState().drafts.find((entry) => entry.id === id);
    if (draft === undefined) return;
    const permissions = draft.permissions.map((entry) => entry.permission);
    const isAboutVault = permissions.some((permission) => permission.kind === "programScope");
    if (isAboutVault && !openWallet().saved.hasVault) await createVault();
    const { roleId } = draft;
    if (roleId === null) await join(draft, permissions);
    else if (await submit(draft, { kind: "updateRole", roleId, permissions })) {
      discardDraft(id);
      // What an example takes is part of what was approved.
      if (isFixed(draft.app)) changeHabit(roleId, { form: draft.form });
    }
    showNow();
  });
}

export function removeRole(roleId: number): Promise<void> {
  return whileBusy("Removing", async () => {
    await perform(getState().managerId, { kind: "removeRole", roleId });
    showNow();
  });
}
