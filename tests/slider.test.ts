import { beforeEach, describe, expect, it } from "vitest";
import { EMPTY_FORM } from "../src/app/composer.ts";
import type { AppId } from "../src/app/examples.ts";
import { changeForm, changeHabit, playAgain, slideTo, tryNow } from "../src/app/guide.ts";
import { createSwig, useSimulator } from "../src/app/store.ts";
import {
  END,
  LAST_WEEK,
  momentOfStop,
  scenesAfter,
  startOfWeek,
  stopOf,
  weekOf,
  weekOfReceipt,
} from "../src/app/story.ts";
import { regularsOf } from "../src/app/usage.ts";
import { SLOTS_PER_MONTH, SLOTS_PER_UNIT } from "../src/chain/duration.ts";
import {
  ask,
  atSlider,
  DOLLAR,
  EXAMPLES,
  latest,
  letIn,
  letOwnIn,
  months,
  noteOf,
  payOnlyItself,
  pieces,
  playOn,
  reasonOf,
  says,
  shown,
  slideToStop,
  slideToWeek,
  tries,
  usage,
  usdcLimit,
  useFakeStorage,
  wallet,
} from "./simulator.ts";

useFakeStorage();

describe("the slider", () => {
  beforeEach(() => createSwig("passkey"));

  it("lets Grow invest once a month, and stops Arcade at its limit", async () => {
    await letIn("grow");
    await letIn("arcade");
    await slideToWeek(LAST_WEEK);
    const { saved } = wallet();
    const invested = saved.receipts.filter((receipt) => receipt.roleId === 1);
    expect(invested.map((receipt) => weekOfReceipt(saved, receipt))).toEqual([9, 5, 1]);
    expect(months(2)).toBe("yynn yynn yynn");
    expect(shown()).toMatchObject({ usdc: 5_000n - 300n - 120n, left: [null, 0n, 10n * DOLLAR] });
    expect(usage(0).total).toEqual({
      given: null,
      allowed: 0,
      refused: 0,
      denied: null,
      skipped: 0,
    });
    expect(usage(1).total).toMatchObject({ given: { amount: 300n * DOLLAR }, denied: null });
    // Five times what it takes every week, and once all that there was.
    expect(usage(2).total).toMatchObject({
      given: { amount: 120n * DOLLAR },
      denied: { amount: (5n * 20n + 4_720n) * DOLLAR },
      refused: 6,
    });
    expect(usage(2).weeks.map(({ given, refused }) => given?.amount ?? -BigInt(refused))).toEqual(
      [1, 2, 3].flatMap(() => [20n * DOLLAR, 20n * DOLLAR, -1n, -1n]),
    );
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
    await slideToWeek(2);
    expect(shown().left[1]).toBe(0n);
    await slideToWeek(LAST_WEEK);
    expect(tries(1)).toBe("yyyyyyn".repeat(LAST_WEEK));
    expect(shown().usdc).toBe(5_000n - 360n);
    const { weeks, total } = usage(1);
    expect(weeks.map(({ given, denied }) => [given?.amount, denied?.amount])).toEqual(
      Array(LAST_WEEK).fill([30n * DOLLAR, 5n * DOLLAR]),
    );
    expect([total.given?.amount, total.denied?.amount]).toEqual([360n * DOLLAR, 60n * DOLLAR]);
  });

  it("plays Shop's coffees one at a time", async () => {
    await letIn("shop");
    expect(says(1)).toEqual([null, "Shop is in your swig.", "It wants 5 USDC every day."]);
    expect(pieces(1)).toBe("5 5 5 5 5 5");
    const wants = "Shop wants 5 USDC.";
    const yes = "Your swig says yes.";
    const days = [
      ["Week 1, Monday", wants, yes, "(Mon 5) 5 5 5 5 5"],
      ["Week 1, Tuesday", wants, yes, "(Mon 5) (Tue 5) 5 5 5 5"],
      ["Week 1, Wednesday", wants, yes, "(Mon 5) (Tue 5) (Wed 5) 5 5 5"],
      ["Week 1, Thursday", wants, yes, "(Mon 5) (Tue 5) (Wed 5) (Thu 5) 5 5"],
      ["Week 1, Friday", wants, yes, "(Mon 5) (Tue 5) (Wed 5) (Thu 5) (Fri 5) 5"],
      ["Week 1, Saturday", wants, yes, "(Mon 5) (Tue 5) (Wed 5) (Thu 5) (Fri 5) (Sat 5)"],
      [
        "Week 1, Sunday",
        wants,
        "Your swig says no.",
        "(Mon 5) (Tue 5) (Wed 5) (Thu 5) (Fri 5) (Sat 5)",
      ],
      ["Week 2", "A new week.", "Shop may take 30 USDC again.", "5 5 5 5 5 5"],
      ["Week 2, Monday", wants, yes, "(Mon 5) 5 5 5 5 5"],
    ];
    // A new week begins where the last one ended.
    const stops = [1, 2, 3, 4, 5, 6, 7, 7, 8];
    const kinds: string[] = [];
    await playOn(({ kind, moment }) => {
      const index = kinds.push(kind) - 1;
      if (index >= days.length) return;
      expect([...says(1), pieces(1)]).toEqual(days[index]);
      const isRefused = index === 6;
      expect(noteOf(1)).toBe(isRefused ? "Nothing left of the 30 USDC you allow a week." : null);
      expect(stopOf(wallet().saved, moment)).toBe(stops[index]);
    });
    const week = Array(7).fill("turn");
    const weeksAfter = Array(LAST_WEEK - 1).fill(["refill", ...week]);
    expect(kinds).toEqual([...week, ...weeksAfter.flat(), "end"]);
    expect(says(1)).toEqual([
      null,
      "Three months later.",
      "Shop never got more than 30 USDC a week.",
    ]);
  });

  it("stops at every day with somebody who comes daily, and else at every week", async () => {
    for (const [app, stops] of [
      ["arcade", LAST_WEEK],
      ["shop", LAST_WEEK * 7],
    ] as const) {
      await letIn(app);
      const { saved } = wallet();
      const moments = Array.from({ length: stops + 1 }, (_, stop) => momentOfStop(saved, stop));
      expect(moments.map((moment) => stopOf(saved, moment))).toEqual([...moments.keys()]);
      expect(moments).toEqual(moments.toSorted((left, right) => Number(left - right)));
      expect(moments.at(-1)).toBe(END);
    }
    await slideToStop(3);
    expect([tries(1), tries(2)]).toEqual(["y", "yyy"]);
  });

  // The program counts these windows from the first payment, not by the calendar.
  it.each([
    ["month", "week", 240n, 60, SLOTS_PER_MONTH],
    ["week", "week", 60n, 60, SLOTS_PER_UNIT.weeks],
    ["day", "day", 5n, 5, SLOTS_PER_UNIT.days],
  ] as const)("refills a limit to one address every %s, also when played again", async (...row) => {
    const [, every, dollars, each, window] = row;
    await letIn("agent");
    await letOwnIn(1n);
    changeHabit(2, { every });
    changeForm(2, { amount: String(each) });
    await payOnlyItself(2, dollars, window);
    for (const _ of ["first time", "again"]) {
      await slideTo(startOfWeek(5));
      expect(shown().left[2]).toBe(dollars * DOLLAR);
      await slideToWeek(LAST_WEEK);
      expect(tries(2)).toBe("y".repeat(LAST_WEEK * (every === "day" ? 7 : 1)));
      await playAgain();
      expect(shown().left[2]).toBe(dollars * DOLLAR);
    }
  });

  it.each([
    [2n, "yyyy nnnn yyyy"],
    [3n, "yyyy nnnn nnnn"],
    [4n, "yyyy nnnn nnnn"],
    [5n, "yyyy nnnn nnnn"],
  ])("begins with a full limit of %s months, also when played again", async (length, expected) => {
    await letIn("own", {}, usdcLimit(240n, length * SLOTS_PER_MONTH));
    for (const _ of ["first time", "again"]) {
      await slideToWeek(LAST_WEEK);
      expect(months(1)).toBe(expected);
      await playAgain();
    }
  });

  it("stops a thief who goes for everything, unless the limit allows everything", async () => {
    await letIn("arcade");
    await slideToWeek(7);
    expect(latest()).toMatchObject({
      isTheft: true,
      action: { amount: 4_920n * DOLLAR },
      outcome: { kind: "refused" },
    });
    expect(says(1)).toEqual([
      "Week 7",
      "Arcade is hacked. The thief wants 4,920 USDC.",
      "Your swig says no.",
    ]);
    await createSwig("passkey");
    await letIn("arcade", {}, usdcLimit(9_000n, SLOTS_PER_MONTH));
    await slideToWeek(7);
    expect(shown().usdc).toBe(0n);
    expect(says(1)[2]).toBe("Your swig says yes.");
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
    changeForm(1, { kind: "unstake" });
    await slideToWeek(3);
    expect(says(1)).toEqual(["Week 3", "My app does nothing.", "Nothing is staked yet."]);
    changeHabit(1, { every: null });
    await slideToWeek(6);
    expect(months(1)).toBe("yy-  ");
  });

  it("starts a session before every payment that needs a new one", async () => {
    await letIn("phone", { every: "week" });
    await slideToWeek(2);
    expect(tries(1)).toBe("yyyy");
    const sentences = wallet().saved.receipts.map(({ sentence }) => sentence);
    expect(sentences.slice(0, 2)).toEqual(["send 0.5 SOL to Bob", "start a session for 1 h"]);
    // Asking you to approve again takes nothing, so it does not count.
    expect(usage(1).total).toMatchObject({ given: { amount: 1_000_000_000n }, allowed: 2 });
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

  it("keeps what somebody types while it is still catching up", async () => {
    await letIn("arcade");
    const running = slideToWeek(LAST_WEEK);
    let typed = 0;
    const typing = setInterval(() => {
      typed += 1;
      changeForm(0, { amount: String(typed) });
    }, 1);
    await running;
    clearInterval(typing);
    expect(typed).toBeGreaterThan(5);
    expect(wallet().saved.roles[0]?.form.amount).toBe(String(typed));
  });

  it("stops where it is when something else is wanted meanwhile", async () => {
    await letIn("shop");
    const running = slideToWeek(LAST_WEEK);
    await letIn("arcade");
    await running;
    expect(wallet().saved.roles.map((role) => role.name)).toEqual(["Owner", "Shop", "Arcade"]);
    expect(useSimulator.getState()).toMatchObject({ moment: 0n, busy: null, problem: null });
  });

  it("plays one try at a time, with a refill between the months", async () => {
    await letOwnIn(240n);
    await letIn("arcade");
    const script: (number | string)[] = [];
    let turns = 0;
    await playOn(({ kind, moment }) => {
      script.push(kind === "turn" ? weekOf(moment) : kind);
      if (kind === "turn") turns += 1;
      expect(tries(1).length + tries(2).length).toBe(turns);
      if (kind !== "refill") return;
      expect(shown().left).toEqual([null, 240n * DOLLAR, 50n * DOLLAR]);
      const time = `Week ${weekOf(moment)}`;
      expect(says(2)).toEqual([time, "A new month.", "Arcade may take 50 USDC again."]);
      expect(pieces(2)).toBe("20 20 10");
    });
    const pairs = (...weeks: number[]) => weeks.flatMap((week) => [week, week]);
    expect(script).toEqual([
      ...pairs(1, 2, 3, 4),
      "refill",
      ...pairs(5, 6, 7, 8),
      "refill",
      ...pairs(9, 10, 11, 12),
      "end",
    ]);
    expect(scenesAfter(wallet(), END)).toEqual([]);
  });

  it.each([
    ["The next 2 weeks.", 2n * SLOTS_PER_UNIT.weeks, "week", [3, 5, 7, 9, 11]],
    ["The next 3 weeks.", 3n * SLOTS_PER_UNIT.weeks, "week", [4, 7, 10]],
    ["The next 7 weeks.", 7n * SLOTS_PER_UNIT.weeks, "week", null],
    ["A new month.", SLOTS_PER_MONTH, "week", [5, 9]],
    ["The next 2 months.", 2n * SLOTS_PER_MONTH, "week", [9]],
    // Three days end together with a week every third time.
    ["The next 3 days.", 3n * SLOTS_PER_UNIT.days, "day", [4, 7, 10]],
    // Once it is full, it stays full until the next payment.
    ["A new day.", SLOTS_PER_UNIT.days, "month", [2, 6, 10]],
    ["The next 2 weeks.", 2n * SLOTS_PER_UNIT.weeks, "month", [3, 7, 11]],
  ] as const)(
    "shows every time that a limit is full again: %s",
    async (title, window, every, weeks) => {
      await letIn("own", { every }, usdcLimit(100n, window));
      const refills: number[] = [];
      await playOn(({ kind, moment }) => {
        if (kind !== "refill") return;
        refills.push(weekOf(moment));
        expect(says(1).slice(1)).toEqual([title, "My app may take 100 USDC again."]);
        expect(shown().left[1]).toBe(100n * DOLLAR);
      });
      // Seven weeks do not begin together with the others, so it depends on the chain's calendar.
      if (weeks === null) expect(refills.length).toBeGreaterThan(0);
      else expect(refills).toEqual(weeks);
    },
  );

  it.each([
    ["week", 10n, [3, 5, 7, 9, 11]],
    ["month", 14n, [3, 7, 11]],
  ] as const)(
    "counts a limit to one address from its first payment: every %s, %s days",
    async (every, days, weeks) => {
      const window = days * SLOTS_PER_UNIT.days;
      await letIn("own", { every }, usdcLimit(100n, window));
      await payOnlyItself(1, 100n, window);
      const refills: number[] = [];
      await playOn(({ kind, moment }) => {
        if (kind !== "refill") return;
        refills.push(weekOf(moment));
        expect(says(1)[2]).toBe("My app may take 100 USDC again.");
        expect(shown().left[1]).toBe(100n * DOLLAR);
      });
      expect(refills).toEqual(weeks);
    },
  );

  it("only calls a limit full again in the week in which it is", async () => {
    await letIn("own", { every: "month" }, usdcLimit(100n, 2n * SLOTS_PER_UNIT.weeks));
    const cards: (string | null)[][] = [];
    for (let week = 1; week <= 5; week += 1) {
      await slideToWeek(week);
      cards.push(says(1));
    }
    expect(cards).toEqual([
      ["Week 1", "My app wants 60 USDC.", "Your swig says yes."],
      ["Week 2", "My app has 40 USDC left.", "It wants 60 USDC again in week 5."],
      ["Week 3", "The next 2 weeks.", "My app may take 100 USDC again."],
      ["Week 4", "My app has 100 USDC left.", "It wants 60 USDC again next week."],
      ["Week 5", "My app wants 60 USDC.", "Your swig says yes."],
    ]);
  });

  it.each([
    ["1 minute", SLOTS_PER_UNIT.minutes],
    ["1 hour", SLOTS_PER_UNIT.hours],
  ] as const)("says what somebody just got, also when %s later all is back", async (_, window) => {
    await letIn("own", {}, usdcLimit(100n, window));
    const paid = ["My app wants 60 USDC.", "Your swig says yes."];
    await playOn(({ kind }) => {
      expect(kind).not.toBe("refill");
      if (kind === "turn") expect(says(1).slice(1)).toEqual(paid);
    });
    for (let week = 1; week < LAST_WEEK; week += 1) {
      await slideToWeek(week);
      expect(says(1)).toEqual([`Week ${week}`, ...paid]);
    }
  });

  it("says what somebody just got, also when a longer limit is back within the hour", async () => {
    await letIn("own", { every: "day" }, usdcLimit(200n, 36n * SLOTS_PER_UNIT.hours));
    await slideToStop(8 * 7 + 3);
    expect(shown().left[1]).toBe(200n * DOLLAR);
    expect(says(1)).toEqual(["Week 9, Wednesday", "My app wants 60 USDC.", "Your swig says yes."]);
  });

  it("does not make news of a limit that is full again every hour", async () => {
    await letIn("own", {}, usdcLimit(100n, SLOTS_PER_UNIT.hours));
    await letIn("shop");
    await slideToStop(2);
    expect(says(1)).toEqual([
      "Week 1, Tuesday",
      "My app has 100 USDC left.",
      "It wants 60 USDC again on Monday.",
    ]);
  });

  it("does not stop for a limit that nothing is taken from", async () => {
    const form = { ...EMPTY_FORM, kind: "memo" } as const;
    await letIn("own", { form }, [
      ...usdcLimit(100n, SLOTS_PER_UNIT.weeks),
      { kind: "programAll" },
    ]);
    await playOn(({ kind }) => expect(kind).not.toBe("refill"));
  });

  it("goes from month to month when nobody does anything in between", async () => {
    await letIn("grow");
    const script: (number | string)[] = [];
    await playOn(({ kind, moment }) => script.push(kind === "turn" ? weekOf(moment) : kind));
    expect(script).toEqual([1, "refill", 5, "refill", 9, "end"]);
    await slideToWeek(3);
    expect(says(1)).toEqual([
      "Week 3",
      "Grow got 100 USDC in week 1.",
      "It wants 100 USDC again in week 5.",
    ]);
    expect(noteOf(1)).toBeNull();
  });

  it("has a row for whoever comes by themselves, or gave money away", async () => {
    const rows = () => regularsOf(atSlider()).map((role) => role.name);
    await letIn("shop");
    await letIn("own", { every: null });
    expect(rows()).toEqual(["Shop"]);
    await slideToWeek(1);
    changeHabit(2, { every: "week" });
    expect(rows()).toEqual(["Shop", "My app"]);
    changeHabit(2, { every: null });
    expect(rows()).toEqual(["Shop"]);
    await tryNow(2);
    await tryNow(0);
    expect(rows()).toEqual(["Owner", "Shop", "My app"]);
  });

  it("keeps the row of somebody who came by themselves, also without any money", async () => {
    const form = { ...EMPTY_FORM, kind: "memo" } as const;
    await letIn("own", { form }, [{ kind: "programAll" }]);
    await slideToWeek(2);
    changeHabit(1, { every: null });
    for (const moment of [useSimulator.getState().moment, 0n]) {
      await slideTo(moment);
      expect(regularsOf(atSlider()).map((role) => role.name)).toEqual(["My app"]);
    }
  });

  it("has nothing to play when nobody does anything by themselves", async () => {
    expect(scenesAfter(wallet(), 0n)).toEqual([]);
    await letIn("phone");
    expect(scenesAfter(wallet(), 0n)).toEqual([]);
  });

  it("does not cut a limit into pieces that are too thin to see, or do not add up", async () => {
    await letIn("own", { every: "day" }, usdcLimit(3_000n, SLOTS_PER_MONTH));
    await slideToStop(2);
    expect(pieces(1)).toBe("(120) 2880");
    await letIn("arcade");
    expect(pieces(0)).toBe("nothing");
    await slideToWeek(2);
    expect(pieces(2)).toBe("(Week 1 20) (Week 2 20) 10");
    changeForm(2, { amount: "5" });
    expect(pieces(2)).toBe("(Week 1 20) (Week 2 20) 5 5");
  });
});
