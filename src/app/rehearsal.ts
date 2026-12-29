import { PublicKey } from "@solana/web3.js";
import { readChain, readClock, restoreChain, travel } from "../chain/connection.ts";
import type { Action } from "../swig/actions.ts";
import { compose, nextForm, type TryForm } from "./composer.ts";
import { explain } from "./explain.ts";
import { putVaultOnChain } from "./money.ts";
import { withDraft } from "./roles.ts";
import type { SavedRole } from "./saved.ts";
import {
  fundContact,
  messageOf,
  type OpenWallet,
  openWallet,
  type Preview,
  preview,
  type RoleDraft,
  readWallet,
  remember,
  send,
  signerOf,
  useSimulator,
} from "./store.ts";
import { turnsAfter } from "./story.ts";

/**
 * Asks the real program, on a chain that goes back to where it was right after. Null on a surfpool,
 * which has no way back.
 */
async function withoutTrace(ask: () => Promise<Preview>): Promise<Preview | null> {
  const chain = readChain();
  if (chain === null) return null;
  try {
    return await ask();
  } catch (error) {
    // It could not even be written as a transaction.
    return { kind: "blocked", reason: messageOf(error) };
  } finally {
    restoreChain(chain);
  }
}

/** One that signs with sessions starts one first, as it will in its first turn. */
async function withSession(wallet: OpenWallet, roleId: number): Promise<OpenWallet> {
  const role = wallet.saved.roles.find((entry) => entry.id === roleId);
  if (role === undefined) return wallet;
  const first = nextForm(role, wallet.view);
  const session = compose(wallet.saved, wallet.view, roleId, first);
  if (first.kind === role.form.kind || session.kind === "incomplete") return wallet;
  await send(wallet.saved, roleId, session.action);
  const saved = remember(wallet.saved, roleId, session.action);
  const view = await readWallet(saved);
  return view === null ? wallet : { saved, view };
}

async function askFor(opened: OpenWallet, roleId: number, form: TryForm): Promise<Preview> {
  const wallet = await withSession(opened, roleId);
  const composed = compose(wallet.saved, wallet.view, roleId, form);
  return composed.kind === "incomplete"
    ? { kind: "blocked", reason: composed.hint }
    : preview(wallet, roleId, composed.action);
}

/** A role that stays as it is: what the program will say when it comes the next time. */
export function askAgain({ id, form }: SavedRole): Promise<Preview | null> {
  return withoutTrace(async () => {
    const { saved } = openWallet();
    const { slot } = await readClock();
    const next = turnsAfter(saved, slot).find((turn) => turn.role.id === id);
    if (next !== undefined) await travel(next.slot - slot);
    const view = await readWallet(saved);
    if (view === null) return { kind: "blocked", reason: "Your swig is closed." };
    return askFor({ saved, view }, id, form);
  });
}

/** Lets a draft in for real, and asks about the first thing that it wants to try. */
async function tryOut(draft: RoleDraft): Promise<Preview> {
  const opened = openWallet();
  const { view } = opened;
  const needsVault =
    !opened.saved.hasVault &&
    draft.permissions.some((row) => row.permission.kind === "programScope");
  if (needsVault) await putVaultOnChain(opened.saved);
  const saved = { ...opened.saved, hasVault: opened.saved.hasVault || needsVault };
  const managerId = signerOf(openWallet(), useSimulator.getState().managerId);
  const { roleId, address, key, sessionSlots, form } = draft;
  const permissions = draft.permissions.map((row) => row.permission);
  const action: Action =
    roleId === null
      ? { kind: "addRole", key, sessionSlots, permissions }
      : { kind: "updateRole", roleId, permissions };
  if (roleId === null && address !== null) {
    await fundContact(new PublicKey(address), saved.tokens);
  }
  const { slot, verdict } = await send(saved, managerId, action);
  if (verdict.kind === "refused") {
    const attempted = { saved, view, slot, roleId: managerId, action };
    return { kind: "blocked", reason: explain(attempted, verdict.refusal).reason };
  }
  const next = await readWallet(roleId === null ? saved : withDraft({ saved, view }, draft).saved);
  if (next === null) return { kind: "blocked", reason: "Your swig is closed." };
  // Role ids only ever go up, so a new role is the one with the highest.
  const id = roleId ?? Math.max(...next.roles.map((role) => role.id));
  const { saved: asked } = withDraft({ saved, view: next }, { ...draft, roleId: id });
  return askFor({ saved: asked, view: next }, id, form);
}

/** What the program will say to a draft. */
export function rehearse(draft: RoleDraft): Promise<Preview | null> {
  return withoutTrace(() => tryOut(draft));
}
