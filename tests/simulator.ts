import { PublicKey } from "@solana/web3.js";
import { afterAll, beforeAll, expect, vi } from "vitest";
import { type Composed, compose, type TryForm } from "../src/app/composer.ts";
import { APPS, type AppId } from "../src/app/examples.ts";
import { changeForm, slideTo } from "../src/app/guide.ts";
import { describeRefill, headlineOf } from "../src/app/narration.ts";
import {
  applyFixes,
  askToJoin,
  changeDraft,
  changePermissions,
  saveDraft,
} from "../src/app/roles.ts";
import {
  createSwig,
  type OpenWallet,
  type Preview,
  preview,
  type RoleDraft,
  useSimulator,
} from "../src/app/store.ts";
import {
  mainLimitOf,
  momentOfStop,
  type Scene,
  scenesAfter,
  shownAt,
  stopsPerWeek,
  weekOfReceipt,
} from "../src/app/story.ts";
import { USDC } from "../src/app/tokens.ts";
import { limitPictureOf, usageOf } from "../src/app/usage.ts";
import { SLOTS_PER_MONTH } from "../src/chain/duration.ts";
import type { Permission } from "../src/swig/permissions.ts";
import { tokenAccountOf } from "../src/swig/wallet.ts";

/** The app keeps its swig in the browser's storage. Tests get an empty one. */
export function useFakeStorage(): void {
  const storage = new Map<string, string>();
  beforeAll(() => {
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    });
  });
  afterAll(() => vi.unstubAllGlobals());
}

export function wallet(): OpenWallet {
  const { stage, problem } = useSimulator.getState();
  if (stage.kind !== "open") throw new Error(`No wallet is open: ${problem}`);
  return stage.wallet;
}

/** Lets an example in as it asks, or with what the owner changed first. Gives back its role id. */
export async function letIn(
  id: AppId,
  change: Partial<RoleDraft> = {},
  permissions: readonly Permission[] | null = null,
): Promise<number> {
  const draft = await askToJoin(id);
  const rows = permissions?.map((permission, index) => ({ id: `row ${index}`, permission }));
  changeDraft(draft.id, { ...change, permissions: rows ?? draft.permissions });
  await saveDraft(draft.id);
  const { problem, drafts } = useSimulator.getState();
  expect([problem, drafts.at(-1)?.refusal ?? null]).toEqual([null, null]);
  return wallet().saved.roles.at(-1)?.id ?? 0;
}

/** The request of your own app, without the permissions that it starts with. */
export async function emptyRequest(): Promise<string> {
  const { id } = await askToJoin("own");
  changeDraft(id, { permissions: [] });
  return id;
}

/** A swig with these examples in it, as roles 1, 2, 3… None of them does anything by itself. */
export async function start(...ids: readonly AppId[]): Promise<void> {
  await createSwig("solana");
  for (const id of ids) await letIn(id, { every: null });
}

function composeFor(roleId: number): Composed {
  const { saved, view } = wallet();
  const role = saved.roles.find((entry) => entry.id === roleId);
  if (role === undefined) throw new Error(`No role ${roleId}`);
  return compose(saved, view, roleId, role.form);
}

/** What the program would say if a role tried this now. */
export async function ask(roleId: number, form: Partial<TryForm> = {}): Promise<Preview> {
  changeForm(roleId, form);
  const composed = composeFor(roleId);
  if (composed.kind === "incomplete") return { kind: "blocked", reason: composed.hint };
  return preview(wallet(), roleId, composed.action);
}

export function reasonOf(answer: Preview): string {
  if (answer.kind === "refused") return answer.explanation.reason;
  return answer.kind === "blocked" ? answer.reason : "allowed";
}

/** Presses "Allow it", then saves. */
export async function allow(roleId: number): Promise<void> {
  const answer = await ask(roleId);
  const composed = composeFor(roleId);
  if (answer.kind !== "refused" || composed.kind === "incomplete") {
    throw new Error("There is nothing to allow.");
  }
  await applyFixes(String(roleId), answer.explanation.fixes, composed.action);
  const draft = useSimulator.getState().drafts.find((entry) => entry.roleId === roleId);
  await saveDraft(draft?.id ?? "");
}

/** The latest try, of anybody or of one role. */
export function latest(roleId: number | null = null) {
  const { receipts } = wallet().saved;
  const receipt = receipts.find((entry) => roleId === null || entry.roleId === roleId);
  if (receipt === undefined) throw new Error("Nothing was tried yet.");
  return receipt;
}

export const EXAMPLES = APPS.filter((app) => app.id !== "own");

// The slider, and what the screen says about it

export const DOLLAR = 1_000_000n;
/** A surfpool only goes forward, so playing again there goes on with the money that is left. */
export const canGoBack = import.meta.env.VITE_RPC_URL === undefined;

export const slideToStop = (stop: number) => slideTo(momentOfStop(wallet().saved, stop));

/** To the end of a week. */
export const slideToWeek = (week: number) => slideToStop(week * stopsPerWeek(wallet().saved));

/** Goes from scene to scene until the end, like Play. */
export async function playOn(look: (scene: Scene) => void): Promise<void> {
  for (;;) {
    const [next] = scenesAfter(wallet(), useSimulator.getState().moment);
    if (next === undefined) return;
    await slideTo(next.moment);
    look(next);
  }
}

export function usdcLimit(dollars: bigint, window: bigint): Permission[] {
  return [
    { kind: "tokenRecurring", mint: USDC.mint, amount: dollars * DOLLAR, window },
    { kind: "programCurated" },
  ];
}

/** Your own app sends 60 USDC every week, with room for this much every month. */
export const letOwnIn = (dollars: bigint) => letIn("own", {}, usdcLimit(dollars, SLOTS_PER_MONTH));

/** Changes a role's USDC limit so that it can only pay the role's own address. */
export async function payOnlyItself(
  roleId: number,
  dollars: bigint,
  window: bigint,
): Promise<void> {
  const address = wallet().saved.roles.find((role) => role.id === roleId)?.address ?? "";
  const permission: Permission = {
    kind: "tokenRecurringDestination",
    mint: USDC.mint,
    destination: tokenAccountOf(new PublicKey(address), USDC).toBase58(),
    amount: dollars * DOLLAR,
    window,
  };
  changePermissions(String(roleId), (rows) =>
    rows.map((row) => (row.permission.kind === "tokenRecurring" ? { ...row, permission } : row)),
  );
  await saveDraft(useSimulator.getState().drafts[0]?.id ?? "");
}

/** One letter per try, oldest first: "y" went through, "n" was refused, "-" was not sent. */
export function tries(roleId: number): string {
  const { saved } = wallet();
  const letters = { allowed: "y", refused: "n", skipped: "-" };
  return saved.receipts
    .filter((receipt) => receipt.roleId === roleId && (weekOfReceipt(saved, receipt) ?? 0) > 0)
    .toReversed()
    .map((receipt) => letters[receipt.outcome.kind])
    .join("");
}

/** The same for somebody who comes every week, month by month. */
export function months(roleId: number): string {
  const line = tries(roleId);
  return [line.slice(0, 4), line.slice(4, 8), line.slice(8)].join(" ");
}

/** The swig and what happened, at the slider's position. */
export const atSlider = () => shownAt(wallet(), useSimulator.getState().moment);

/** What the screen says at the slider's position. */
export function shown() {
  const there = atSlider();
  const { saved, view, slot } = there;
  return {
    lamports: view.lamports,
    usdc: (view.tokens[0]?.amount ?? 0n) / DOLLAR,
    subAccounts: view.subAccounts.map((sub) => sub.lamports),
    stakes: view.stakes.map((stake) => stake.lamports),
    holds: view.locks.filter((lock) => lock.expiresAt > slot).map((lock) => lock.amount),
    left: saved.roles.map((role) => mainLimitOf(there, role, slot).allowance?.left ?? null),
  };
}

function roleOf(roleId: number) {
  const role = wallet().saved.roles.find((entry) => entry.id === roleId);
  if (role === undefined) throw new Error(`No role ${roleId}`);
  return role;
}

/** The open role's card in words. */
export function says(roleId: number): (string | null)[] {
  const { time, title, text } = headlineOf(atSlider(), roleOf(roleId));
  return [time, title, text];
}

/** The line under them: why not, or what comes next. */
export const noteOf = (roleId: number) => headlineOf(atSlider(), roleOf(roleId)).note;

/** The line under its limit. */
export function refillOf(roleId: number): string {
  const there = atSlider();
  const { allowance } = mainLimitOf(there, roleOf(roleId), there.slot);
  if (allowance === null) throw new Error("It has no limit.");
  return describeRefill(there.saved, allowance, there.slot);
}

/** Its limit in pieces: "Mon 5" is still there, "(Mon 5)" was used. */
export function pieces(roleId: number): string {
  const picture = limitPictureOf(atSlider(), roleOf(roleId));
  if (picture === null) return "nothing";
  return picture.pieces
    .map(({ amount, isUsed, label }) => {
      const text = `${label === null ? "" : `${label} `}${Number(amount) / Number(DOLLAR)}`;
      return isUsed ? `(${text})` : text;
    })
    .join(" ");
}

export const usage = (roleId: number) => usageOf(atSlider(), roleId);
