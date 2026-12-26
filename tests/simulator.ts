import { afterAll, beforeAll, expect, vi } from "vitest";
import { type Composed, compose, type TryForm } from "../src/app/composer.ts";
import { APPS, type AppId } from "../src/app/examples.ts";
import { changeForm, changeHabit } from "../src/app/guide.ts";
import { applyFixes, askToJoin, changeDraft, saveDraft } from "../src/app/roles.ts";
import {
  createSwig,
  type OpenWallet,
  type Preview,
  preview,
  type RoleDraft,
  useSimulator,
} from "../src/app/store.ts";
import type { Permission } from "../src/swig/permissions.ts";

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
  await applyFixes(roleId, answer.explanation.fixes, composed.action);
  const draft = useSimulator.getState().drafts.find((entry) => entry.roleId === roleId);
  await saveDraft(draft?.id ?? "");
}

export function latest() {
  const [receipt] = wallet().saved.receipts;
  if (receipt === undefined) throw new Error("Nothing was tried yet.");
  return receipt;
}

export const EXAMPLES = APPS.filter((app) => app.id !== "own");
export { changeForm, changeHabit };
