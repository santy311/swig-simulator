import { PublicKey, SystemProgram } from "@solana/web3.js";
import { beforeEach, describe, expect, it } from "vitest";
import { CATALOG } from "../src/app/catalog.ts";
import { EMPTY_FORM, isAddress, nextForm, typedAmount } from "../src/app/composer.ts";
import type { AppId } from "../src/app/examples.ts";
import { changeHabit, removeRole, skipAhead, tryNow } from "../src/app/guide.ts";
import { fromSpendLimit, toSpendLimit } from "../src/app/limits.ts";
import { addMoney } from "../src/app/money.ts";
import { tokenAccountOwner } from "../src/app/names.ts";
import {
  addPermission,
  askToJoin,
  changeDraft,
  changeKind,
  changePermissions,
  openApp,
  openRole,
  pickInvestment,
  rememberRecipient,
  saveDraft,
  setManager,
  withDraft,
} from "../src/app/roles.ts";
import { describeRight } from "../src/app/sentences.ts";
import { SITES } from "../src/app/sites.ts";
import { connect, createSwig, moveClock, useSimulator } from "../src/app/store.ts";
import { USDC } from "../src/app/tokens.ts";
import { SLOTS_PER_MONTH, SLOTS_PER_UNIT } from "../src/chain/duration.ts";
import { createKey } from "../src/swig/keys.ts";
import type { Permission, PermissionKind } from "../src/swig/permissions.ts";
import { tokenAccountOf } from "../src/swig/wallet.ts";
import {
  allow,
  ask,
  DOLLAR,
  EXAMPLES,
  emptyRequest,
  latest,
  letIn,
  reasonOf,
  shown,
  slideToStop,
  start,
  useFakeStorage,
  wallet,
} from "./simulator.ts";

const SOL = 1_000_000_000n;

useFakeStorage();

const draftOf = (id: string) => useSimulator.getState().drafts.find((draft) => draft.id === id);
const editOf = (roleId: number) =>
  useSimulator.getState().drafts.find((draft) => draft.roleId === roleId);

describe("examples", () => {
  it.each(EXAMPLES)("$name gets what it asks for, and can try what it does", async ({ id }) => {
    await start("grow");
    const draft = await askToJoin(id);
    await saveDraft(draft.id);
    const role = wallet().view.roles.at(-1);
    const asked = draft.permissions.map((row) => row.permission.kind);
    // Whoever opens a sub-account also gets full control of it.
    const extra: PermissionKind[] = id === "trader" ? ["subAccountV2All"] : [];
    expect(role?.permissions.map(({ permission }) => permission.kind)).toEqual([
      ...asked,
      ...extra,
    ]);
    const saved = wallet().saved.roles.at(-1);
    if (saved === undefined) throw new Error("Nobody was let in.");
    // The admin is a lesson in what an admin cannot do.
    expect((await ask(saved.id, nextForm(saved, wallet().view))).kind).toBe(
      id === "admin" ? "refused" : "allowed",
    );
  });

  const BASIC = "Call the basic programs";
  it.each<[AppId, readonly string[]]>([
    ["grow", ["Spend up to 100 USDC a month", BASIC]],
    ["arcade", ["Spend up to 50 USDC a month", BASIC]],
    ["agent", ["Spend up to 1 SOL a day", "Spend up to 50 USDC a day", BASIC]],
    ["shop", ["Send up to 30 USDC a week, only to Shop", BASIC]],
    ["phone", ["Spend up to 2 SOL a day", BASIC]],
    ["staker", ["Spend up to 5 SOL a month", "Stake up to 5 SOL a month", BASIC]],
    ["desk", ["Put money on hold for up to 7 days", "Spend up to 95 SOL in total", BASIC]],
    ["trader", ["Open its own sub-accounts"]],
    ["keeper", ["Draw up to 1 SOL a month from the vault", BASIC]],
    ["accountant", ["Do anything, except manage roles"]],
    ["admin", ["Add, change and remove roles"]],
    ["recovery", ["Replace your key"]],
  ])("the popup of %s says exactly what it may do", async (id, expected) => {
    await start();
    const draft = await askToJoin(id);
    const { saved } = withDraft(wallet(), draft);
    expect(draft.permissions.map(({ permission }) => describeRight(saved, permission))).toEqual(
      expected,
    );
  });

  it("their pages name the amounts they really take", () => {
    const nowhere = { own: "", ownUsdc: "", vault: "" };
    for (const { id, form } of EXAMPLES) {
      const [named] = SITES[id].pitch.match(/[\d.]+ (SOL|USDC)/) ?? [];
      const { amount, asset } = form(nowhere);
      const isUsdc = asset === USDC.mint;
      if (named !== undefined) expect(named, id).toBe(`${amount} ${isUsdc ? "USDC" : "SOL"}`);
    }
  });

  it.each(["solana", "ethereum", "passkey"] as const)("replaces a lost %s key", async (kind) => {
    await createSwig("solana");
    const lost = await letIn("own", { key: createKey(kind) }, [{ kind: "manageAuthority" }]);
    const recovery = await letIn("recovery");
    expect(reasonOf(await ask(recovery))).toBe("allowed");
    await tryNow(recovery);
    expect(latest().outcome.kind).toBe("allowed");
    // The new key works: the role still does what it could do before.
    await ask(lost, { kind: "removeRole", targetRoleId: recovery });
    await tryNow(lost);
    expect(latest()).toMatchObject({ roleId: lost, outcome: { kind: "allowed" } });
  });

  it.each(["solana", "ethereum", "passkey", "program"] as const)(
    "a manager who signs with sessions, and with a %s key, can take somebody out",
    async (kind) => {
      await start("shop");
      const change = { every: null, key: createKey(kind), sessionSlots: SLOTS_PER_UNIT.days };
      const manager = await letIn("own", change, [{ kind: "manageAuthority" }]);
      // Taking somebody out takes back what was played, and with it the session.
      changeHabit(1, { every: "day" });
      await slideToStop(1);
      await ask(manager, { kind: "removeRole", targetRoleId: 1 });
      await tryNow(manager);
      expect(latest().sentence).toMatch(/^start a session/);
      await tryNow(manager);
      expect(latest()).toMatchObject({ sentence: "remove Shop", outcome: { kind: "allowed" } });
      expect(wallet().saved.roles.map((role) => role.name)).toEqual(["Owner", "My app"]);

      useSimulator.setState({ managerId: manager });

      const { id } = await askToJoin("grow");
      await saveDraft(id);
      expect(useSimulator.getState().problem).toBe(
        "In the simulator, a role with sessions cannot approve this.",
      );
      expect(wallet().saved.roles).toHaveLength(2);
      useSimulator.setState({ managerId: 0 });
    },
  );

  it("a manager can take somebody out, also when all it does is start sessions", async () => {
    await start("shop");
    const change = { every: null, key: createKey("solana"), sessionSlots: SLOTS_PER_UNIT.days };
    const manager = await letIn("own", change, [{ kind: "manageAuthority" }]);
    await ask(manager, { kind: "startSession" });
    changeHabit(1, { every: "day" });
    await slideToStop(1);
    useSimulator.setState({ managerId: manager });
    await removeRole(1);
    expect(useSimulator.getState().problem).toBeNull();
    expect(wallet().saved.roles.map((role) => role.name)).toEqual(["Owner", "My app"]);
    useSimulator.setState({ managerId: 0 });
  });

  it("a recovery key can also save an owner who lost theirs", async () => {
    await start("recovery");
    expect(reasonOf(await ask(1))).toBe("allowed");
  });
});

describe("what somebody types", () => {
  it("is an address when it is as long as one", async () => {
    const address = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
    expect([address.slice(0, -3), `${address}1`, "Bob", ""].some(isAddress)).toBe(false);
    // One letter less is an address too, but of somebody else.
    expect([address, address.slice(0, -1)].every(isAddress)).toBe(true);
    await start();
    const app = await letIn("own", { every: null });
    // It is read all the time, also while only half of it is there.
    expect(reasonOf(await ask(app, { recipient: address.slice(0, -3) }))).toBe(
      "Pick a recipient, or paste an address.",
    );
    expect(shown().left[app]).toBe(100n * DOLLAR);
    expect(reasonOf(await ask(app, { recipient: address }))).toBe("allowed");
  });

  it("stays the address that was pasted, when a limit only keeps its token account", async () => {
    await start("shop");
    const asking = await askToJoin("own");
    const address = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
    const bob = wallet().saved.contacts[0]?.address ?? "";
    // Nobody gets a second name, not even the app that is only asking.
    for (const recipient of [address, address, bob, asking.address ?? ""]) {
      rememberRecipient(withDraft(wallet(), asking), recipient);
    }
    const { contacts } = wallet().saved;
    expect(contacts.map(({ name }) => name)).toEqual(["Bob", "Shop", "7xKX…gAsU"]);
    const destination = tokenAccountOf(new PublicKey(address), USDC).toBase58();
    expect(tokenAccountOwner(contacts, USDC, destination)?.address).toBe(address);
  });

  it("can be more than the swig has, and then the answer names all it has", async () => {
    await start();
    expect(await ask(0, { asset: null, amount: "200" })).toMatchObject({
      explanation: { brief: "Your swig only has 100 SOL." },
    });
  });
});

describe("permissions", () => {
  it("are all 27 of the program, and each can be the first of a role", async () => {
    expect(new Set(CATALOG.map((info) => info.kind)).size).toBe(27);
    // Four of them are about a sub-account that has to exist.
    await start("trader");
    for (const info of CATALOG) {
      const id = await emptyRequest();
      await addPermission(id, info.kind);
      await saveDraft(id);
      expect(latest().outcome, info.title).toMatchObject({ kind: "allowed" });
      expect(wallet().view.roles.at(-1)?.permissions[0]?.permission.kind).toBe(info.kind);
    }
  });

  it("each can be added to a role that is already in", async () => {
    await start("trader");
    const roleId = await letIn("own", { every: null }, [{ kind: "programAll" }]);
    const added = CATALOG.filter((info) => info.kind !== "programAll");
    for (const info of added) {
      await addPermission(String(roleId), info.kind);
      await saveDraft(editOf(roleId)?.id ?? "");
      expect(editOf(roleId)?.refusal, info.title).toBeUndefined();
      const role = wallet().view.roles.find((entry) => entry.id === roleId);
      expect(role?.permissions.map(({ permission }) => permission.kind)).toContain(info.kind);
      changePermissions(String(roleId), (rows) =>
        rows.filter((row) => row.permission.kind === "programAll"),
      );
      await saveDraft(editOf(roleId)?.id ?? "");
    }
  });

  it("switch to another one of the group in place", async () => {
    await start();
    const id = await emptyRequest();
    await addPermission(id, "programCurated");
    await addPermission(id, "solRecurring");
    await changeKind(id, draftOf(id)?.permissions[0]?.id ?? "", "programAll");
    expect(draftOf(id)?.permissions.map((row) => row.permission.kind)).toEqual([
      "programAll",
      "solRecurring",
    ]);
  });

  it("switching the words of a limit switches its type and back", async () => {
    await start();
    for (const info of CATALOG) {
      const id = await emptyRequest();
      await addPermission(id, info.kind);
      const permission = draftOf(id)?.permissions[0]?.permission;
      if (permission === undefined) throw new Error("No permission");
      const limit = toSpendLimit(permission);
      if (limit !== null) expect(fromSpendLimit(limit)).toEqual(permission);
    }
  });
});

describe("explanations", () => {
  it("says how much is left and when it comes back, then skipping there works", async () => {
    await start("agent");
    await tryNow(1);
    expect(latest().sentence).toBe("spend 0.6 SOL");
    expect(latest().changes).toContainEqual({
      label: "Agent, 1 SOL every day",
      before: "1 SOL left",
      after: "0.4 SOL left",
    });
    const answer = await ask(1);
    if (answer.kind !== "refused") throw new Error("It should be refused.");
    expect(answer.explanation.reason).toMatch(
      /^Only 0\.4 SOL is left of 1 SOL every day\. It refills in .+\.$/,
    );
    expect(answer.explanation.brief).toBe("Only 0.4 left of the 1 SOL you allow a day.");
    await skipAhead(answer.explanation.wait ?? 0n);
    expect(reasonOf(await ask(1))).toBe("allowed");
  });

  it("tells an empty wallet from a used-up limit", async () => {
    await start();
    expect(reasonOf(await ask(0, { asset: null, amount: "1000" }))).toMatch(
      /^Your swig can only spend 99\.\d+ SOL\./,
    );
    expect(reasonOf(await ask(0, { asset: USDC.mint, amount: "6000" }))).toBe(
      "Your swig only holds 5,000 USDC.",
    );
    await ask(0, { amount: "5000" });
    await tryNow(0);
    expect(reasonOf(await ask(0, { amount: "1" }))).toBe("Your swig has no USDC left.");
  });

  it("says that an account with money in it cannot be closed", async () => {
    await start();
    const form = { kind: "closeTokenAccount", asset: USDC.mint } as const;
    expect(reasonOf(await ask(0, form))).toBe("The account still holds 5,000 USDC.");
  });

  it("names the missing permission, and adding the fix makes it work", async () => {
    await start();
    await letIn("own", { every: null }, [{ kind: "stakeAll" }]);
    // More than the 50 USDC a new permission starts with.
    expect(reasonOf(await ask(1, { asset: USDC.mint, amount: "60" }))).toBe(
      "My app has no permission to spend USDC. It also may not call any program, and every spend goes through one.",
    );
    await allow(1);
    expect(reasonOf(await ask(1))).toBe("allowed");
    for (const kind of ["stake", "lock", "memo"] as const) {
      const form = { kind, asset: null, amount: "2", duration: SLOTS_PER_UNIT.weeks };
      expect((await ask(1, form)).kind).toBe("refused");
      await allow(1);
      expect(reasonOf(await ask(1)), kind).toBe("allowed");
    }
  });

  it("says what the limit is when all of it is too little, and that waiting is no use", async () => {
    await start("agent");
    expect(await ask(1, { amount: "2" })).toMatchObject({
      explanation: {
        reason: "The limit is 1 SOL every day.",
        brief: "Its limit is 1 SOL a day.",
        wait: null,
      },
    });
    await ask(1, { amount: "0.6" });
    await tryNow(1);
    expect(await ask(1, { amount: "2" })).toMatchObject({
      explanation: { brief: "Only 0.4 left of the 1 SOL you allow a day.", wait: null },
    });
  });

  it("a budget without a program permission is explained", async () => {
    await start();
    await letIn("own", { every: null }, [{ kind: "solLimit", amount: SOL }]);
    const answer = await ask(1, { asset: null, amount: "0.1" });
    expect(reasonOf(answer)).toMatch(/has a budget but may not call any program/);
  });

  it.each<Permission>([
    { kind: "programCurated" },
    { kind: "program", programId: SystemProgram.programId.toBase58() },
  ])("says which program somebody may not call, whatever else they may: $kind", async (granted) => {
    await start();
    await letIn("own", { every: null }, [granted]);
    expect(reasonOf(await ask(1, { kind: "memo" }))).toBe("My app may not call the Memo program.");
  });

  it("names the allowed recipient", async () => {
    await start("shop");
    expect(reasonOf(await ask(1, { recipient: "Bob" }))).toBe(
      "Shop may only send 30 USDC every week to Shop.",
    );
    await ask(1, { recipient: "Shop", amount: "30" });
    await tryNow(1);
    expect(reasonOf(await ask(1))).toMatch(/^Nothing is left of 30 USDC every week to Shop\./);
  });

  it("keeps the size of a one-time budget after spending from it", async () => {
    await start();
    await letIn("own", { every: null }, [
      { kind: "tokenLimit", mint: USDC.mint, amount: 100n * DOLLAR },
      { kind: "programCurated" },
    ]);
    await tryNow(1);
    const answer = await ask(1);
    expect(reasonOf(answer)).toBe("Only 40 USDC is left of 100 USDC in total.");
    expect(answer).toMatchObject({ explanation: { wait: null } });
  });

  it("starts a session by itself before it pays, and again once that is over", async () => {
    await start("phone");
    const tried: string[] = [];
    for (const wait of [0n, 0n, 0n, 2n]) {
      await moveClock(SLOTS_PER_UNIT.hours * wait);
      await tryNow(1);
      expect(latest().outcome.kind).toBe("allowed");
      tried.push(latest().sentence);
    }
    expect(tried).toEqual([
      "start a session for 1 h",
      "send 0.5 SOL to Bob",
      "send 0.5 SOL to Bob",
      "start a session for 1 h",
    ]);
  });

  it("walks through a session", async () => {
    await start("phone");
    expect(reasonOf(await ask(1, { kind: "send" }))).toMatch(/Start a session first/);
    await ask(1, { kind: "startSession" });
    await tryNow(1);
    expect(reasonOf(await ask(1, { kind: "send" }))).toBe("allowed");
    await moveClock(SLOTS_PER_UNIT.hours * 2n);
    expect(reasonOf(await ask(1))).toBe("The session has ended. Start a new one.");
  });

  it("says whose hold is in the way, and waiting for it to end works", async () => {
    await start("desk");
    await ask(1, { amount: "90" });
    await tryNow(1);
    expect(latest().outcome.kind).toBe("allowed");
    const answer = await ask(0, { kind: "send", asset: null, amount: "20" });
    expect(reasonOf(answer)).toMatch(
      /^That would spend funds on hold: 90 SOL is held by Card desk for another .+\.$/,
    );
    if (answer.kind !== "refused") throw new Error("It should be refused.");
    await skipAhead(answer.explanation.wait ?? 0n);
    expect(reasonOf(await ask(0))).toBe("allowed");
    expect(reasonOf(await ask(0, { kind: "lock", amount: "1" }))).toMatch(
      /^You may not place holds\./,
    );
  });

  it("covers the vault and sub-accounts", async () => {
    await start("trader", "staker", "keeper");
    await ask(3, { amount: "0.5" });
    await tryNow(3);
    expect(reasonOf(await ask(3, { amount: "0.6" }))).toMatch(/^Only 0\.5 SOL is left of 1 SOL\./);
    // Not a bug in the simulator: a program scope only holds back the role that has it.
    expect(await ask(2, { kind: "drawFromVault", amount: "2" })).toEqual({
      kind: "allowed",
      note: expect.stringMatching(/^Nothing caps this/),
    });
    expect(reasonOf(await ask(0, { kind: "sendFromSubAccount", amount: "1" }))).toMatch(
      /no permission for this sub-account/,
    );
    expect(reasonOf(await ask(1))).toBe("allowed");
    expect(reasonOf(await ask(1, { amount: "50" }))).toMatch(/^This sub-account only holds 10 SOL/);
    expect(reasonOf(await ask(2, { amount: "50" }))).toMatch(/^The vault only holds 4\.5\d* SOL\./);
  });
});

describe("staking", () => {
  it("follows a stake from start to finish", async () => {
    await start("staker");
    await tryNow(1);
    expect(reasonOf(await ask(1, { kind: "withdrawStake" }))).toBe(
      "This SOL is still staked. Unstake it first.",
    );
    await moveClock(SLOTS_PER_MONTH);
    await ask(1, { kind: "unstake" });
    await tryNow(1);
    const answer = await ask(1, { kind: "withdrawStake" });
    expect(reasonOf(answer)).toMatch(/^Unstaked SOL unlocks when the next epoch starts, in /);
    await moveClock(SLOTS_PER_MONTH);
    // A staking budget may take money out, but only "any amount" may empty and close the stake.
    expect(reasonOf(await ask(1, { amount: "1.5" }))).toBe("allowed");
    expect(reasonOf(await ask(1, { amount: "3" }))).toBe("This stake only holds 2 SOL.");
    const everything = await ask(1, { amount: "2" });
    expect(reasonOf(everything)).toMatch(/^Taking everything out closes the stake/);
    await allow(1);
    await tryNow(1);
    expect(latest().outcome.kind).toBe("allowed");
    expect(wallet().view.stakes).toEqual([]);
  });
});

describe("working on a swig", () => {
  beforeEach(() => start("agent"));

  it("shows why a save was refused and keeps the changes", async () => {
    await addPermission("1", "solRecurring");
    const id = editOf(1)?.id ?? "";
    await saveDraft(id);
    expect(editOf(1)?.refusal).toBe(
      "The same permission is in the list twice. Remove one of them.",
    );
    changePermissions("1", (rows) => rows.slice(0, -1));
    expect(editOf(1)?.refusal).toBeNull();
    await saveDraft(id);
    expect(useSimulator.getState().drafts).toEqual([]);
  });

  it("keeps a request open when the program refuses it", async () => {
    const id = await emptyRequest();
    await saveDraft(id);
    expect(draftOf(id)?.refusal).toBe("A role needs at least one permission.");
    expect(wallet().saved.roles).toHaveLength(2);
  });

  it("forgets why it was refused when somebody else is to approve", async () => {
    await letIn("admin");
    const id = await emptyRequest();
    await saveDraft(id);
    setManager(2);
    expect(draftOf(id)?.refusal).toBeNull();
    expect(useSimulator.getState().managerId).toBe(2);
  });

  it("only lets a manager sign, whoever was picked before", async () => {
    useSimulator.setState({ managerId: 1 });
    await letIn("grow");
    expect(latest()).toMatchObject({ roleId: 0, sentence: "add Grow" });
    await letIn("admin");
    useSimulator.setState({ managerId: 3 });
    await letIn("arcade");
    expect(latest()).toMatchObject({ roleId: 3, sentence: "add Arcade" });
  });

  it("names do not repeat", async () => {
    const { id } = await askToJoin("own");
    changeDraft(id, { name: "Agent" });
    await addPermission(id, "programAll");
    await saveDraft(id);
    expect(wallet().saved.roles.map((role) => role.name)).toEqual(["Owner", "Agent", "Agent 2"]);
    expect(wallet().saved.contacts.map((contact) => contact.name)).toEqual([
      "Bob",
      "Agent",
      "Agent 2",
    ]);
  });

  it("opens the page of whoever was let in", async () => {
    const page = () => useSimulator.getState().page;
    expect(page()).toBe("1");
    openApp("grow");
    expect(page()).toBe("grow");
    expect(await letIn("grow")).toBe(2);
    expect([page(), useSimulator.getState().drafts]).toEqual(["2", []]);
  });

  it("does not open somebody who is gone", async () => {
    await removeRole(1);
    const { page } = useSimulator.getState();
    openRole(1);
    expect(useSimulator.getState().page).toBe(page);
  });

  it("only takes amounts that the asset can have", () => {
    const { saved } = wallet();
    const mint = saved.tokens.find((token) => token.symbol === "USDC")?.mint ?? null;
    const typed = (amount: string, asset: string | null) =>
      typedAmount(saved, { ...EMPTY_FORM, kind: "send", amount, asset });
    expect(typed("abc", mint)).toBeNull();
    expect(typed("1.5", mint)).toBe(1_500_000n);
    expect([typed("0.0000001", mint), typed("0.0000001", null)]).toEqual([null, 100n]);
  });

  it("only asks once per app, and drops the request when another page opens", async () => {
    openApp("grow");
    const { id } = await askToJoin("grow");
    expect((await askToJoin("grow")).id).toBe(id);
    await addPermission("1", "programAll");
    openRole(0);
    expect(useSimulator.getState().page).toBe("0");
    // Unsaved changes to a role stay.
    expect(useSimulator.getState().drafts.map((draft) => draft.roleId)).toEqual([1]);
  });

  it("lets Grow invest what was picked on its page, and nothing more", async () => {
    openApp("grow");
    // The wheel does not wait for one amount before it passes the next.
    await Promise.all([150, 200, 250].map((dollars) => pickInvestment(null, dollars)));
    openApp("arcade");
    openApp("grow");
    const requests = useSimulator.getState().drafts;
    expect(requests.map(({ form }) => form.amount)).toEqual(["250"]);
    await saveDraft((await askToJoin("grow")).id);
    const grow = wallet().view.roles.at(-1);
    expect(grow?.permissions[0]?.permission).toMatchObject({ amount: 250n * DOLLAR });
    await tryNow(2);
    expect(latest()).toMatchObject({
      action: { amount: 250n * DOLLAR },
      outcome: { kind: "allowed" },
    });
    expect(reasonOf(await ask(2))).toMatch(/^Nothing is left/);
  });

  it("changes what Grow invests only once it is approved", async () => {
    await letIn("grow");
    const amounts = () => [
      wallet().saved.roles.at(-1)?.form.amount,
      wallet()
        .view.roles.at(-1)
        ?.permissions.map(({ permission }) =>
          "amount" in permission ? permission.amount / DOLLAR : permission.kind,
        ),
    ];
    await pickInvestment(2, 300);
    expect(amounts()).toEqual(["100", [100n, "programCurated"]]);
    // Back at what it already has, there is nothing to approve.
    await pickInvestment(2, 100);
    expect(editOf(2)).toBeUndefined();
    await pickInvestment(2, 300);
    await saveDraft(editOf(2)?.id ?? "");
    expect(editOf(2)).toBeUndefined();
    expect(amounts()).toEqual(["300", [300n, "programCurated"]]);
  });

  it("keeps what was changed in the request of your own app", async () => {
    openApp("own");
    await addPermission(await emptyRequest(), "stakeAll");
    openApp("arcade");
    openApp("own");
    expect((await askToJoin("own")).permissions).toHaveLength(1);
  });

  it("comes back after a reload, with money and transactions", async () => {
    await addMoney(USDC.mint, DOLLAR);
    await ask(1, { recipient: "Bob" });
    await tryNow(1);
    const before = wallet();
    useSimulator.setState({ stage: { kind: "connecting" } });
    await connect();
    expect(wallet().saved).toEqual(before.saved);
    expect(useSimulator.getState().page).toBe("1");
    expect(latest().sentence).toBe("send 0.6 SOL to Bob");
    expect(wallet().view.tokens[0]?.amount).toBe(5_001n * DOLLAR);
  });

  it("forgets a role that is gone, however it left", async () => {
    await letIn("admin");
    useSimulator.setState({ page: "1", managerId: 1 });
    // Any role may remove itself.
    await ask(1, { kind: "removeRole", targetRoleId: 1 });
    await tryNow(1);
    expect(latest().outcome.kind).toBe("allowed");
    // The app is still there. It just has no role any more.
    expect(useSimulator.getState()).toMatchObject({ page: "agent", managerId: 0 });
    openRole(2);
    await removeRole(2);
    expect(useSimulator.getState().page).toBe("admin");
  });

  it("returns to the first question once the wallet is closed", async () => {
    await start();
    await ask(0, { kind: "send", asset: USDC.mint, amount: "5000" });
    await tryNow(0);
    await ask(0, { kind: "closeTokenAccount" });
    await tryNow(0);
    const { lamports, reserve } = wallet().view;
    const spendable = lamports - reserve;
    const amount = `${spendable / SOL}.${(spendable % SOL).toString().padStart(9, "0")}`;
    await ask(0, { kind: "send", asset: null, amount });
    await tryNow(0);
    await ask(0, { kind: "closeWallet" });
    await tryNow(0);
    expect(useSimulator.getState().stage).toMatchObject({ kind: "choosing" });
  });
});
