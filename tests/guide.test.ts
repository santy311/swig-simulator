import { PublicKey } from "@solana/web3.js";
import { beforeEach, describe, expect, it } from "vitest";
import type { AppId } from "../src/app/examples.ts";
import { changeHabit, playAgain, slideTo, tryNow } from "../src/app/guide.ts";
import { narrate, totalOf } from "../src/app/narration.ts";
import { changePermissions, removeRole, saveDraft } from "../src/app/roles.ts";
import { connect, createSwig, useSimulator } from "../src/app/store.ts";
import {
  CONTROLS,
  END,
  isRefill,
  LAST_WEEK,
  mainLimitOf,
  momentOfWeek,
  scenesAfter,
  shownSlot,
  viewAt,
  weekOf,
  weekOfReceipt,
} from "../src/app/story.ts";
import { USDC } from "../src/app/tokens.ts";
import { SLOTS_PER_MONTH, SLOTS_PER_UNIT } from "../src/chain/duration.ts";
import type { Permission } from "../src/swig/permissions.ts";
import { tokenAccountOf } from "../src/swig/wallet.ts";
import { ask, EXAMPLES, latest, letIn, reasonOf, useFakeStorage, wallet } from "./simulator.ts";

const DOLLAR = 1_000_000n;

useFakeStorage();

const slideToWeek = (week: number) => slideTo(momentOfWeek(wallet().saved, week));

function usdcLimit(dollars: bigint, window: bigint): Permission[] {
  return [
    { kind: "tokenRecurring", mint: USDC.mint, amount: dollars * DOLLAR, window },
    { kind: "programCurated" },
  ];
}

/** Your own app sends 60 USDC every week, with room for this much every month. */
const letOwnIn = (dollars: bigint) => letIn("own", {}, usdcLimit(dollars, SLOTS_PER_MONTH));

/** Changes a role's USDC limit so that it can only pay the role's own address. */
async function payOnlyItself(roleId: number, dollars: bigint, window: bigint): Promise<void> {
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

/** One letter per week, month by month: "y" went through, "n" was refused, "-" was not sent. */
function months(roleId: number): string {
  const { saved } = wallet();
  const letters = { allowed: "y", refused: "n", skipped: "-" };
  const line = saved.receipts
    .filter((receipt) => receipt.roleId === roleId && (weekOfReceipt(saved, receipt) ?? 0) > 0)
    .toReversed()
    .map((receipt) => letters[receipt.outcome.kind])
    .join("");
  return [line.slice(0, 4), line.slice(4, 8), line.slice(8)].join(" ");
}

/** What the screen says at the slider's position. */
function shown() {
  const { saved, view } = wallet();
  const slot = shownSlot(saved.start.slot, useSimulator.getState().moment, view.slot);
  const then = viewAt(wallet(), slot);
  return {
    lamports: then.lamports,
    usdc: (then.tokens[0]?.amount ?? 0n) / DOLLAR,
    subAccounts: then.subAccounts.map((sub) => sub.lamports),
    stakes: then.stakes.map((stake) => stake.lamports),
    holds: then.locks.filter((lock) => lock.expiresAt > slot).map((lock) => lock.amount),
    left: saved.roles.map(
      (role) => mainLimitOf({ saved, view: then }, role, slot).allowance?.left ?? null,
    ),
  };
}

function tellWeek(): string[] {
  const { saved, view } = wallet();
  const slot = shownSlot(saved.start.slot, useSimulator.getState().moment, view.slot);
  const receipts = saved.receipts.filter((receipt) => receipt.slot <= slot);
  const { title, lines } = narrate(wallet(), receipts, slot);
  return [title, ...lines.map(({ text, refusal }) => `${text}${refusal ?? ""}`)];
}

describe("creating a swig", () => {
  it.each(CONTROLS)("$title becomes the first role, and can let an app in", async (control) => {
    await createSwig(control.id);
    expect(wallet().view.roles.map((role) => role.keyKind)).toEqual([control.keyKind]);
    expect(wallet().saved.control).toBe(control.id);
    await letIn("grow");
    expect(wallet().saved.roles.map((role) => role.name)).toEqual(["Owner", "Grow"]);
    expect(latest().sentence).toBe("let Grow in");
    await removeRole(1);
    expect(wallet().view.roles).toHaveLength(1);
    expect(useSimulator.getState().page).toBe("grow");
  });
});

describe("the slider", () => {
  beforeEach(() => createSwig("passkey"));

  it("lets Grow invest once a month, and stops Arcade at its limit", async () => {
    await letIn("grow");
    await letIn("arcade");
    await slideToWeek(LAST_WEEK);
    const invested = wallet().saved.receipts.filter((receipt) => receipt.roleId === 1);
    expect(invested.map((receipt) => weekOfReceipt(wallet().saved, receipt))).toEqual([9, 5, 1]);
    expect(months(2)).toBe("yynn yynn yynn");
    expect(shown()).toMatchObject({ usdc: 5_000n - 300n - 120n, left: [null, 0n, 10n * DOLLAR] });
    const { saved } = wallet();
    const totals = saved.roles.map((role) => totalOf(saved, role, saved.receipts));
    expect(totals).toMatchObject([
      { taken: null, allowed: 0, refused: 0 },
      { taken: { amount: 300n * DOLLAR }, allowed: 3, refused: 0 },
      { taken: { amount: 120n * DOLLAR }, allowed: 6, refused: 6 },
    ]);
  });

  it.each<[AppId, string]>([
    ["agent", "yyyy yyyy yyyy"],
    ["staker", "yynn yynn yynn"],
    ["desk", "yyyy yyyy yyyy"],
    ["trader", "yyyn nnnn nnnn"],
    ["keeper", "yynn yynn yynn"],
    ["accountant", "yyyy yyyy yyyy"],
  ])("runs any kind of permission for three months: %s", async (id, expected) => {
    await letIn(id);
    await slideToWeek(LAST_WEEK);
    expect(months(1)).toBe(expected);
  });

  it("lets Shop take 5 USDC a day, until the 30 USDC of that week are gone", async () => {
    await letIn("shop");
    const scenes = scenesAfter(wallet(), 0n);
    expect(scenes.map(({ kind, moment }) => (kind === "turn" ? weekOf(moment) : kind))).toEqual([
      ...Array.from({ length: LAST_WEEK }, (_, index) => index + 1),
      "end",
    ]);
    await slideToWeek(2);
    expect(shown().left[1]).toBe(0n);
    expect(tellWeek()).toEqual([
      "Week 2",
      "Shop collects 5 USDC, 6 times.",
      "Shop wants 5 USDC., nothing left.",
    ]);
    await slideToWeek(LAST_WEEK);
    const { saved } = wallet();
    for (let week = 1; week <= LAST_WEEK; week += 1) {
      const tries = saved.receipts.filter((receipt) => weekOfReceipt(saved, receipt) === week);
      expect(tries.map(({ outcome }) => outcome.kind).toReversed(), `week ${week}`).toEqual([
        ...Array(6).fill("allowed"),
        "refused",
      ]);
    }
    expect(tellWeek()[1]).toBe("Shop got 360 USDC, and was refused 12 times.");
    expect(shown().usdc).toBe(5_000n - 360n);
  });

  // The program counts these windows from the first payment, not from the start of the month.
  it("refills a limit that only pays one address every month too, also when played again", async () => {
    await letIn("agent");
    await letOwnIn(1n);
    await payOnlyItself(2, 240n, SLOTS_PER_MONTH);
    const [monthly] = scenesAfter(wallet(), 0n).filter((scene) => scene.kind === "refill");
    for (const _ of ["first time", "again"]) {
      await slideToWeek(4);
      expect(shown().left[2]).toBe(0n);
      await slideTo(monthly?.moment ?? 0n);
      expect(tellWeek()).toEqual(["Month 2 begins", "My app has 240 USDC again."]);
      await slideToWeek(LAST_WEEK);
      expect(months(2)).toMatch(/^yyyy yyyy yyyy/);
      await playAgain();
      expect(shown().left[2]).toBe(240n * DOLLAR);
    }
  });

  it("refills a weekly limit to one address every week", async () => {
    await letOwnIn(1n);
    await payOnlyItself(1, 60n, SLOTS_PER_UNIT.weeks);
    await slideToWeek(LAST_WEEK);
    expect(months(1)).toBe("yyyy yyyy yyyy");
  });

  it("stops a thief who goes for everything, unless the limit allows everything", async () => {
    await letIn("arcade");
    await slideToWeek(7);
    expect(latest()).toMatchObject({
      isTheft: true,
      action: { amount: 4_920n * DOLLAR },
      outcome: { kind: "refused" },
    });
    await createSwig("passkey");
    await letIn("arcade", {}, usdcLimit(9_000n, SLOTS_PER_MONTH));
    await slideToWeek(7);
    expect(shown().usdc).toBe(0n);
  });

  it("shows an earlier week exactly as the chain had it, for every kind of role", async () => {
    for (const app of EXAMPLES) await letIn(app.id);
    const live = new Map<number, ReturnType<typeof shown>>();
    for (const week of [0, 1, 2, 4, 5]) {
      await slideToWeek(week);
      live.set(week, shown());
    }
    const { slot } = wallet().view;
    for (const [week, before] of live) {
      await slideToWeek(week);
      expect(shown(), `week ${week}`).toEqual(before);
    }
    expect(wallet().view.slot).toBe(slot);
  });

  it("follows the limit the owner set, not the one the app asked for", async () => {
    await letOwnIn(130n);
    await letIn("arcade", {}, usdcLimit(20n, SLOTS_PER_UNIT.weeks));
    await slideToWeek(4);
    expect(months(1)).toBe("yynn  ");
    expect(months(2)).toBe("yyyy  ");
  });

  it("follows what a role tries when that changes on the way", async () => {
    await letOwnIn(240n);
    await slideToWeek(2);
    await ask(1, { kind: "unstake" });
    await slideToWeek(3);
    expect(tellWeek()).toEqual(["Week 3", "My app does nothing. Nothing is staked yet."]);
    changeHabit(1, { every: null });
    await slideToWeek(6);
    expect(months(1)).toBe("yy-  ");
  });

  it("keeps going past a role that never started its session", async () => {
    await letIn("phone", { every: "week" });
    await ask(1, { kind: "send" });
    await slideToWeek(2);
    expect(useSimulator.getState().problem).toBeNull();
    expect(months(1)).toBe("--  ");
    expect(tellWeek()[1]).toMatch(/^Phone does nothing\. .*session/);
  });

  it("comes back to now when something is tried by hand", async () => {
    await letOwnIn(240n);
    await slideToWeek(3);
    await slideToWeek(1);
    await tryNow(1);
    expect(weekOf(useSimulator.getState().moment)).toBe(3);
    expect(shown().left[1]).toBe(0n);
    expect(reasonOf(await ask(1))).toMatch(/^Nothing is left/);
  });

  it("can move on while it is still catching up", async () => {
    await letOwnIn(240n);
    const running = slideToWeek(2);
    await slideToWeek(8);
    await running;
    expect(months(1)).toBe("yyyy yyyy ");
  });

  it("plays one try at a time, with a refill between the months", async () => {
    await letOwnIn(240n);
    await letIn("arcade");
    const scenes = scenesAfter(wallet(), 0n);
    const script = scenes.map(({ kind, moment }) => (kind === "turn" ? weekOf(moment) : kind));
    const pairs = (...weeks: number[]) => weeks.flatMap((week) => [week, week]);
    expect(script).toEqual([
      ...pairs(1, 2, 3, 4),
      "refill",
      ...pairs(5, 6, 7, 8),
      "refill",
      ...pairs(9, 10, 11, 12),
      "end",
    ]);
    expect(scenes.every(({ kind, moment }) => isRefill(moment) === (kind === "refill"))).toBe(true);

    const tries = () => (months(1) + months(2)).replaceAll(" ", "").length;
    for (const [index, { kind, moment }] of scenes.slice(0, 9).entries()) {
      await slideTo(moment);
      expect(tries()).toBe(Math.min(index + 1, 8));
      if (kind === "refill") expect(shown().left).toEqual([null, 240n * DOLLAR, 50n * DOLLAR]);
    }
    expect(scenesAfter(wallet(), END)).toEqual([]);
  });

  it("goes from month to month when nobody does anything in between", async () => {
    await letIn("grow");
    const scenes = scenesAfter(wallet(), 0n);
    expect(scenes.map(({ kind, moment }) => (kind === "turn" ? weekOf(moment) : kind))).toEqual([
      1,
      "refill",
      5,
      "refill",
      9,
      "end",
    ]);
  });

  it("tells what happened each week", async () => {
    await letIn("grow");
    await letIn("arcade");
    await letIn("staker");
    await slideToWeek(3);
    expect(tellWeek()).toEqual([
      "Week 3",
      "Arcade wants 20 USDC., only 10 USDC left.",
      "Staking bot wants to stake 2 SOL., only 1 SOL left.",
    ]);
    await slideTo(SLOTS_PER_MONTH + SLOTS_PER_UNIT.hours);
    expect(tellWeek()).toEqual([
      "Month 2 begins",
      "Grow has 100 USDC again.",
      "Arcade has 50 USDC again.",
      "Staking bot has 5 SOL again.",
    ]);
    await slideToWeek(7);
    expect(tellWeek()[1]).toBe(
      "Arcade is hacked! The thief goes for all 4,720 USDC., only 10 USDC left.",
    );
    await slideToWeek(LAST_WEEK);
    expect(tellWeek()).toEqual([
      "Three months later",
      "Grow got 300 USDC, and was never refused.",
      "Arcade got 120 USDC, and was refused 6 times.",
      "Staking bot succeeded 6 times, and was refused 6 times.",
    ]);
    await slideToWeek(1);
    expect(tellWeek()).toEqual([
      "Week 1",
      "Grow invests 100 USDC.",
      "Arcade charges 20 USDC.",
      "Staking bot stakes 2 SOL.",
    ]);
  });

  it("starts again with full limits, and survives a reload", async () => {
    await letIn("grow");
    await slideToWeek(4);
    await playAgain();
    expect(useSimulator.getState().moment).toBe(0n);
    expect(shown()).toMatchObject({ usdc: 4_900n, left: [null, 100n * DOLLAR] });
    await slideToWeek(2);
    await connect();
    expect(weekOf(useSimulator.getState().moment)).toBe(2);
    expect(shown()).toMatchObject({ usdc: 4_800n, left: [null, 0n] });
  });
});
