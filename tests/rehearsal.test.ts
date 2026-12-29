import { Keypair } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { changeForm, removeRole, tryNow } from "../src/app/guide.ts";
import { askAgain, rehearse } from "../src/app/rehearsal.ts";
import {
  applyFixes,
  approve,
  askToJoin,
  changeDraft,
  draftFrom,
  showRole,
  withDraft,
} from "../src/app/roles.ts";
import {
  openWallet,
  type Preview,
  type RoleDraft,
  readWallet,
  useSimulator,
} from "../src/app/store.ts";
import { USDC } from "../src/app/tokens.ts";
import { readChain } from "../src/chain/connection.ts";
import { SLOTS_PER_UNIT } from "../src/chain/duration.ts";
import { createKey } from "../src/swig/keys.ts";
import {
  canGoBack,
  DOLLAR,
  emptyRequest,
  letIn,
  reasonOf,
  slideToWeek,
  start,
  usdcLimit,
  useFakeStorage,
  wallet,
} from "./simulator.ts";

useFakeStorage();

const { getState } = useSimulator;
const { days: DAY, weeks: WEEK, months: MONTH } = SLOTS_PER_UNIT;

/** The request as it is now, and with something else that it would try. */
function requestOf(id: string, form: Partial<RoleDraft["form"]> = {}): RoleDraft {
  const draft = getState().drafts.find((entry) => entry.id === id);
  if (draft === undefined) throw new Error("Nobody asks for anything.");
  return { ...draft, form: { ...draft.form, ...form } };
}

function answerTo(draft: RoleDraft): Promise<Preview> {
  return rehearse(draft).then((answer) => answer ?? { kind: "blocked", reason: "no way back" });
}

// Only a chain that can go back can try something out.
describe.runIf(canGoBack)("trying a request out before it is approved", () => {
  it("says what the program will say, for the limit that is asked for", async () => {
    await start();
    const { id } = await askToJoin("own");
    expect(await answerTo(requestOf(id))).toMatchObject({ kind: "allowed" });
    expect(await answerTo(requestOf(id, { amount: "100" }))).toMatchObject({ kind: "allowed" });
    expect(reasonOf(await answerTo(requestOf(id, { amount: "101" })))).toBe(
      "The limit is 100 USDC every week.",
    );
  });

  it("changes nothing", async () => {
    await start("shop");
    const { id } = await askToJoin("own");
    const before = [readChain(), wallet().view];
    await answerTo(requestOf(id));
    await answerTo({ ...requestOf(id), permissions: [] });
    expect([readChain(), await readWallet(openWallet().saved)]).toEqual(before);
    expect(wallet().saved.receipts.map(({ sentence }) => sentence)).toEqual([
      "add Shop",
      "create the swig",
    ]);
  });

  it("says why the program would not let it in at all", async () => {
    await start();
    expect(await answerTo(requestOf(await emptyRequest()))).toEqual({
      kind: "blocked",
      reason: "A role needs at least one permission.",
    });
  });

  it("says so when a request is too much for one transaction", async () => {
    await start();
    const { id } = await askToJoin("own");
    const permissions = Array.from({ length: 48 }, (_, index) => ({
      id: String(index),
      permission: { kind: "program", programId: Keypair.generate().publicKey.toBase58() } as const,
    }));
    const problem = "This is too much for one transaction.";
    expect(await answerTo({ ...requestOf(id), permissions })).toEqual({
      kind: "blocked",
      reason: problem,
    });
    // Approving it all the same says so too, and the popup stays.
    showRole();
    changeDraft(id, { permissions });
    await approve(id);
    expect(getState()).toMatchObject({ problem, isSigning: false, isRoleOpen: true });
    expect(wallet().saved.roles).toHaveLength(1);
  });

  it("is about the next session of somebody who signs with sessions", async () => {
    await start();
    const roleId = await letIn("own", { key: createKey("solana"), sessionSlots: DAY });
    const answer = () => {
      const role = wallet().saved.roles.find((entry) => entry.id === roleId);
      return role === undefined ? null : askAgain(role);
    };
    expect(await answer()).toMatchObject({ kind: "allowed" });
    await slideToWeek(1);
    expect(await answer()).toMatchObject({ kind: "allowed" });
  });

  it("is about the new role, also after the newest one was removed", async () => {
    await start("shop", "grow");
    await removeRole(2);
    const { id } = await askToJoin("own");
    expect(await answerTo(requestOf(id))).toMatchObject({ kind: "allowed" });
  });

  it("is about what changes for a role that is already in", async () => {
    await start();
    const roleId = await letIn("own", { every: null }, usdcLimit(100n, WEEK));
    await tryNow(roleId);
    // 60 of 100 USDC are gone. A change of the limit starts it again.
    const draft = draftFrom(wallet(), roleId);
    const permissions = usdcLimit(70n, WEEK).map((permission, index) => ({
      id: String(index),
      permission,
    }));
    expect(await answerTo({ ...draft, permissions })).toMatchObject({ kind: "allowed" });
    expect(reasonOf(await answerTo({ ...draft, permissions: permissions.slice(1) }))).toBe(
      "My app has no permission to spend USDC.",
    );
  });

  it("allows as much as was missing, as often as it comes", async () => {
    await start();
    const id = await emptyRequest();
    changeDraft(id, { every: "month", form: { ...requestOf(id).form, amount: "400" } });
    const answer = await answerTo(requestOf(id));
    if (answer.kind !== "blocked") throw new Error("It has no permissions yet.");
    await applyFixes(id, ["tokenRecurring", "programCurated"], {
      kind: "sendToken",
      token: USDC,
      amount: 400n * DOLLAR,
      to: requestOf(id).address ?? "",
    });
    expect(requestOf(id).permissions.map((row) => row.permission)).toEqual(usdcLimit(400n, MONTH));
    expect(await answerTo(requestOf(id))).toMatchObject({ kind: "allowed" });
  });
});

describe("a request on screen", () => {
  it("shows the swig as it will be, without changing it", async () => {
    await start("shop");
    const before = wallet();
    const draft = await askToJoin("own");
    const { saved, view } = withDraft(before, draft);
    expect(saved.roles.map((role) => role.name)).toEqual(["Owner", "Shop", "My app"]);
    expect(saved.contacts.at(-1)).toEqual({ name: "My app", address: draft.address });
    expect(view.roles.at(-1)?.permissions[0]).toMatchObject({
      usage: { remaining: 100n * DOLLAR },
    });
    expect(wallet()).toEqual(before);
  });

  it("keeps the session of a role that is already in", async () => {
    await start();
    const roleId = await letIn("own", {
      every: null,
      key: createKey("solana"),
      sessionSlots: 9_000n,
    });
    changeForm(roleId, { kind: "startSession", duration: 9_000n });
    await tryNow(roleId);
    const secret = wallet().saved.roles.at(-1)?.sessionSecret;
    expect(secret).toEqual(expect.any(String));
    const { saved } = withDraft(wallet(), draftFrom(wallet(), roleId));
    expect(saved.roles.at(-1)?.sessionSecret).toBe(secret);
  });

  it("closes once it is approved, and stays open when the program refuses", async () => {
    await start();
    const empty = await emptyRequest();
    showRole();
    await approve(empty);
    expect(getState()).toMatchObject({ isRoleOpen: true, isSigning: false });
    expect(requestOf(empty).refusal).toBe("A role needs at least one permission.");

    changeDraft(empty, { permissions: [{ id: "0", permission: { kind: "all" } }] });
    await approve(empty);
    expect(getState()).toMatchObject({ isRoleOpen: false, isSigning: false, drafts: [] });
    expect(wallet().saved.roles.at(-1)?.name).toBe("My app");
  });
});
