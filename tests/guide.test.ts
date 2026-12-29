import { beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_FORM } from "../src/app/composer.ts";
import {
  changeForm,
  changeHabit,
  pause,
  play,
  playAgain,
  removeRole,
  slideTo,
  tryNow,
} from "../src/app/guide.ts";
import { addMoney } from "../src/app/money.ts";
import {
  askToJoin,
  changeDraft,
  changePermissions,
  openApp,
  openRole,
  saveDraft,
} from "../src/app/roles.ts";
import { connect, createSwig, useSimulator } from "../src/app/store.ts";
import { CONTROLS, END, hasWeeks, LAST_WEEK, weekOf } from "../src/app/story.ts";
import { USDC } from "../src/app/tokens.ts";
import { SLOTS_PER_UNIT } from "../src/chain/duration.ts";
import { createKey } from "../src/swig/keys.ts";
import {
  ask,
  canGoBack,
  DOLLAR,
  emptyRequest,
  latest,
  letIn,
  letOwnIn,
  shown,
  slideToWeek,
  tries,
  usage,
  useFakeStorage,
  wallet,
} from "./simulator.ts";

useFakeStorage();

describe("creating a swig", () => {
  it.each(CONTROLS)("$title becomes the first role, and can let an app in", async (control) => {
    await createSwig(control.id);
    expect(wallet().view.roles.map((role) => role.keyKind)).toEqual([control.keyKind]);
    expect(wallet().saved.control).toBe(control.id);
    await letIn("grow");
    expect(wallet().saved.roles.map((role) => role.name)).toEqual(["Owner", "Grow"]);
    expect(latest().sentence).toBe("add Grow");
    await removeRole(1);
    expect(wallet().view.roles).toHaveLength(1);
    expect(useSimulator.getState().page).toBe("grow");
  });
});

describe("starting the three months over", () => {
  beforeEach(() => createSwig("passkey"));

  it("plays again with full limits, and survives a reload", async () => {
    await letIn("grow");
    await slideToWeek(4);
    await playAgain();
    expect(useSimulator.getState().moment).toBe(0n);
    const first = canGoBack ? 5_000n : 4_900n;
    expect(shown()).toMatchObject({ usdc: first, left: [null, 100n * DOLLAR] });
    await slideToWeek(2);
    await connect();
    expect(weekOf(useSimulator.getState().moment)).toBe(2);
    expect(shown()).toMatchObject({ usdc: first - 100n, left: [null, 0n] });
    await playAgain();
    expect(shown().usdc).toBe(canGoBack ? 5_000n : 4_800n);
  });

  it.runIf(canGoBack)("adds up after somebody else was let in on the way", async () => {
    await letIn("shop");
    await slideToWeek(5);
    await letIn("arcade");
    expect(useSimulator.getState().moment).toBe(0n);
    expect(shown()).toMatchObject({ usdc: 5_000n, left: [null, 30n * DOLLAR, 50n * DOLLAR] });
    expect(wallet().saved.receipts.map(({ sentence }) => sentence)).toEqual([
      "add Arcade",
      "add Shop",
      "create the swig",
    ]);
    await slideToWeek(LAST_WEEK);
    const [shop, arcade] = [usage(1).total.given?.amount, usage(2).total.given?.amount];
    expect([shop, arcade]).toEqual([360n * DOLLAR, 120n * DOLLAR]);
    expect(shown().usdc).toBe(5_000n - 360n - 120n);

    await addMoney(USDC.mint, 100n * DOLLAR);
    expect(useSimulator.getState().moment).toBe(0n);
    expect(shown().usdc).toBe(5_100n);

    await slideToWeek(1);
    await removeRole(1);
    expect(useSimulator.getState().moment).toBe(0n);
    expect(shown()).toMatchObject({ usdc: 5_100n, left: [null, 50n * DOLLAR] });
  });

  it("takes somebody out for good, also by hand and on the way", async () => {
    await letIn("shop");
    await slideToWeek(2);
    await ask(0, { kind: "removeRole", targetRoleId: 1 });
    await tryNow(0);
    expect(useSimulator.getState().moment).toBe(0n);
    await letIn("grow");
    const { roles } = wallet().saved;
    expect(roles.map(({ name, form }) => [name, form.kind])).toEqual([
      ["Owner", "send"],
      ["Grow", "send"],
    ]);
    expect(shown().usdc).toBe(canGoBack ? 5_000n : 4_940n);
  });

  it.runIf(canGoBack)("changes nothing when the change is refused", async () => {
    await letIn("shop");
    await slideToWeek(3);
    const before = [wallet(), useSimulator.getState().moment];
    // The program wants at least one permission.
    await saveDraft(await emptyRequest());
    const [draft] = useSimulator.getState().drafts;
    expect(draft?.refusal).toBe("A role needs at least one permission.");
    expect([wallet(), useSimulator.getState().moment]).toEqual(before);
    await slideToWeek(4);
    expect(tries(1)).toBe("yyyyyyn".repeat(4));
  });

  it("keeps what was done by hand before playing", async () => {
    await letIn("trader");
    changeHabit(1, { every: null });
    await tryNow(1);
    await tryNow(1);
    const byHand = shown().subAccounts;
    await letIn("shop");
    expect(shown().subAccounts).toEqual(byHand);
    await slideToWeek(2);
    await playAgain();
    expect(shown().subAccounts).toEqual(byHand);
    expect(wallet().saved.receipts.filter(({ roleId }) => roleId === 1)).toHaveLength(3);
  });

  it("goes on from where the chain is when somebody presses play too early", async () => {
    await letIn("arcade");
    const running = slideTo(END);
    await vi.waitFor(() => expect(tries(1).length).toBeGreaterThan(2));
    await play();
    await running;
    const done = tries(1);
    expect(done).toMatch(/^yyn/);
    expect(done.length).toBeLessThan(LAST_WEEK);
    const { isPlaying, moment } = useSimulator.getState();
    expect(isPlaying).toBe(true);
    expect(moment).toBeGreaterThan(0n);
    expect(moment).toBeLessThanOrEqual(wallet().view.slot - wallet().saved.start.slot);
    pause();
  });

  it.runIf(canGoBack)("brings back the page of somebody whom another app took out", async () => {
    await letIn("shop");
    const form = { ...EMPTY_FORM, kind: "removeRole", targetRoleId: 1 } as const;
    await letIn("own", { every: "week", form }, [{ kind: "manageAuthority" }]);
    openRole(1);
    await slideToWeek(1);
    expect(useSimulator.getState().page).toBe("shop");
    await playAgain();
    expect(useSimulator.getState().page).toBe("1");
    expect(wallet().saved.roles.map(({ name }) => name)).toEqual(["Owner", "Shop", "My app"]);
  });

  it.runIf(canGoBack)("stays on the page of a request that is refused", async () => {
    await letIn("shop");
    const form = { ...EMPTY_FORM, kind: "removeRole", targetRoleId: 1 } as const;
    await letIn("own", { every: "week", form }, [{ kind: "manageAuthority" }]);
    await slideToWeek(1);
    openApp("shop");
    const { id } = await askToJoin("shop");
    changeDraft(id, { permissions: [] });
    await saveDraft(id);
    const { page, drafts } = useSimulator.getState();
    expect([page, drafts[0]?.refusal]).toEqual(["shop", "A role needs at least one permission."]);
  });

  it("keeps the weeks on screen while there is something in them", async () => {
    expect(hasWeeks(wallet().saved)).toBe(false);
    await letOwnIn(240n);
    await slideToWeek(2);
    changeHabit(1, { every: null });
    expect(hasWeeks(wallet().saved)).toBe(true);
    await playAgain();
    expect(hasWeeks(wallet().saved)).toBe(false);
  });

  it("goes on without somebody whose payment does not fit in a transaction", async () => {
    const key = createKey("program");
    if (key.kind !== "program") throw new Error("unreachable");
    await letIn("own", { every: "week", key: { ...key, prefix: "x".repeat(650) } });
    await letIn("shop");
    await slideToWeek(1);
    expect(useSimulator.getState().problem).toBeNull();
    expect([tries(1), tries(2)]).toEqual(["-", "yyyyyyn"]);
    expect(latest(1).outcome).toEqual({
      kind: "skipped",
      reason: "This is too much for one transaction.",
    });
  });

  it("goes back to where time stopped when something breaks on the way", async () => {
    await letIn("phone", { every: "week" });
    // The program counts in 64 bits.
    changeForm(1, { duration: 2n ** 64n });
    await slideToWeek(2);
    const { problem, moment } = useSimulator.getState();
    expect(problem).not.toBeNull();
    expect(moment).toBe(wallet().view.slot - wallet().saved.start.slot);
    expect(weekOf(moment)).toBeLessThan(2);
  });

  it("does not move time for a change while nothing was played", async () => {
    await letOwnIn(240n);
    const { slot } = wallet().view;
    changePermissions("1", (rows) => [
      ...rows,
      { id: "sol", permission: { kind: "solLimit", amount: 1n } },
    ]);
    await saveDraft(useSimulator.getState().drafts[0]?.id ?? "");
    expect(wallet().view.roles[1]?.permissions).toHaveLength(3);
    expect(wallet().view.slot - slot).toBeLessThan(SLOTS_PER_UNIT.hours);
  });
});
