import { beforeEach, describe, expect, it } from "vitest";
import { EMPTY_FORM } from "../src/app/composer.ts";
import { changeHabit, skipAhead, slideTo, tryNow } from "../src/app/guide.ts";
import { describeRights } from "../src/app/narration.ts";
import { createSwig } from "../src/app/store.ts";
import { END, LAST_WEEK, scenesAfter, startOfWeek, weekFrom } from "../src/app/story.ts";
import { USDC } from "../src/app/tokens.ts";
import { SLOTS_PER_MONTH, SLOTS_PER_UNIT } from "../src/chain/duration.ts";
import {
  ask,
  atSlider,
  latest,
  letIn,
  letOwnIn,
  noteOf,
  refillOf,
  says,
  slideToStop,
  slideToWeek,
  usdcLimit,
  useFakeStorage,
  wallet,
} from "./simulator.ts";

useFakeStorage();

/** What the list says about everybody. */
function rights(): string[] {
  const there = atSlider();
  return there.saved.roles.map((role) => describeRights(there, role));
}

describe("what the screen says", () => {
  beforeEach(() => createSwig("passkey"));

  it("names the day of a refill while somebody comes every day", async () => {
    await letIn("shop");
    await letIn("arcade");
    expect(refillOf(1)).toBe("Back to 30 USDC every week");
    await slideToStop(1);
    expect([refillOf(1), refillOf(2)]).toEqual([
      "Back to 30 USDC on Monday",
      "Back to 50 USDC in week 5",
    ]);
    await slideToWeek(4);
    expect(refillOf(2)).toBe("Back to 50 USDC on Monday");
    await slideToWeek(10);
    expect(refillOf(2)).toBe("Back to 50 USDC after week 12");
    // Also on the last evening, when that is only hours away.
    await slideTo(scenesAfter(wallet(), 0n).at(-2)?.moment ?? 0n);
    expect([says(1)[0], refillOf(2)]).toEqual(["Week 12, Sunday", "Back to 50 USDC after week 12"]);
    await slideTo(END);
    expect(refillOf(2)).toBe("Back to 50 USDC every month");
  });

  it("names the week of a refill while everybody only comes once a week", async () => {
    await letIn("arcade");
    await slideToWeek(2);
    expect(refillOf(1)).toBe("Back to 50 USDC in week 5");
    await slideToWeek(4);
    expect(refillOf(1)).toBe("Back to 50 USDC next week");
  });

  it("only says Monday when a limit is full again for Monday", async () => {
    const days = (count: bigint) => usdcLimit(100n, count * SLOTS_PER_UNIT.days);
    await letIn("own", { every: "day" }, days(3n));
    await letIn("own", { every: "day" }, days(10n));
    await letIn("own", { every: "day" }, days(7n));
    const refills = [1, 2, 3].map((roleId) => async (stop: number) => {
      await slideToStop(stop);
      return refillOf(roleId).replace("Back to 100 USDC ", "");
    });
    const [three, ten, seven] = refills;
    if (three === undefined || ten === undefined || seven === undefined) throw new Error();
    // Sunday, and then the Monday after it. The third window of three days ends on Wednesday.
    expect([await three(7), await ten(7), await seven(7)]).toEqual([
      "in 3 days",
      "in 4 days",
      "on Monday",
    ]);
    expect([await three(8), await ten(8), await seven(8)]).toEqual([
      "in 2 days",
      "in 3 days",
      "on Monday",
    ]);
    // Three weeks are seven of those windows.
    expect(await three(21)).toBe("on Monday");
  });

  it("calls the day after today tomorrow, also in the last weeks", async () => {
    await letIn("agent");
    const refills: string[] = [];
    for (let week = 1; week < LAST_WEEK; week += 1) {
      await slideToWeek(week);
      refills.push(refillOf(1));
    }
    expect(new Set(refills)).toEqual(new Set(["Back to 1 SOL tomorrow"]));
  });

  it("counts days before week 1, and while there are no weeks on screen", async () => {
    await letIn("phone");
    await letIn("desk", { every: null });
    await tryNow(1);
    await tryNow(1);
    expect(says(1)).toEqual([null, "Phone wants to send 0.5 SOL to Bob.", "Your swig says yes."]);
    expect(refillOf(1)).toBe("Back to 2 SOL tomorrow");
    expect(refillOf(2)).toBe("This is all it ever gets.");
    await letIn("grow");
    await tryNow(1);
    await tryNow(1);
    expect(refillOf(1)).toBe("Back to 2 SOL tomorrow");
  });

  it("says when somebody may go on who had to wait", async () => {
    await letIn("own", { every: null }, usdcLimit(100n, SLOTS_PER_UNIT.hours));
    await tryNow(1);
    await tryNow(1);
    const { outcome } = latest(1);
    expect(says(1)[2]).toBe("Your swig says no.");
    await skipAhead(outcome.kind === "refused" ? (outcome.explanation.wait ?? 0n) : 0n);
    expect(says(1)).toEqual([null, "A new hour.", "My app may take 100 USDC again."]);
  });

  it("says how to see what somebody does, and that others wait for a button", async () => {
    await letIn("shop");
    await letIn("phone");
    expect([...says(1), noteOf(1)]).toEqual([
      null,
      "Shop is in your swig.",
      "It wants 5 USDC every day.",
      "Press Play below to see the next 3 months.",
    ]);
    expect([...says(2), noteOf(2)]).toEqual([
      null,
      "Phone is in your swig.",
      "It does nothing by itself.",
      null,
    ]);
    // Once time goes on, there is something else to see.
    await slideTo(startOfWeek(1));
    expect(noteOf(1)).toBeNull();
  });

  it("does not invent a wish for somebody who has nothing left to want", async () => {
    await letIn("shop");
    await letIn("agent", { every: "day" });
    const form = { ...EMPTY_FORM, kind: "removeRole", targetRoleId: 1 } as const;
    await letIn("own", { every: "week", form }, [{ kind: "manageAuthority" }]);
    await slideToStop(3);
    expect(says(3).slice(1)).toEqual(["Nothing new from My app.", "It comes again on Monday."]);
  });

  it("reads like a sentence, whatever your own app tries", async () => {
    const form = { ...EMPTY_FORM, kind: "setRentClaimer" } as const;
    await letIn("own", { form });
    expect(says(1)[2]).toBe("It wants to send freed rent to Bob every week.");
  });

  it("says why not, in one line", async () => {
    await letIn("arcade");
    await slideToWeek(3);
    expect([...says(1), noteOf(1)]).toEqual([
      "Week 3",
      "Arcade wants 20 USDC.",
      "Your swig says no.",
      "Only 10 left of the 50 USDC you allow a month.",
    ]);
  });

  it("tells what is left between two turns, and what comes next", async () => {
    await letIn("shop");
    await letIn("arcade");
    await slideToWeek(3);
    expect([...says(2), noteOf(2)]).toEqual([
      "Week 3, Sunday",
      "Arcade has 10 USDC left.",
      "It wants 20 USDC again on Monday.",
      "Last time, your swig said no.",
    ]);
    await slideToWeek(6);
    expect([...says(2), noteOf(2)]).toEqual([
      "Week 6, Sunday",
      "Arcade has 10 USDC left.",
      "It wants 20 USDC again on Monday.",
      null,
    ]);
    await slideToWeek(7);
    expect([...says(2), noteOf(2)]).toEqual([
      "Week 7, Sunday",
      "Arcade was hacked.",
      "The thief got nothing.",
      null,
    ]);
  });

  it("does not call a limit full again that nothing was ever taken from", async () => {
    await letIn("shop");
    const form = { ...EMPTY_FORM, asset: USDC.mint, amount: "500", recipient: "My app" };
    await letIn("own", { every: null, form }, usdcLimit(100n, SLOTS_PER_MONTH));
    await tryNow(2);
    expect(says(2)[2]).toBe("Your swig says no.");
    await slideToStop(1);
    expect([...says(2), noteOf(2)]).toEqual([
      "Week 1, Monday",
      "My app has 100 USDC left.",
      "It does nothing by itself.",
      "Last time, your swig said no.",
    ]);
    // Also when it comes back every month, and gets nothing every time.
    changeHabit(2, { every: "month" });
    await slideToWeek(4);
    await slideTo(startOfWeek(5) - 1n);
    expect(says(2)[1]).toBe("My app has 100 USDC left.");
  });

  it("says how a limit was used up: by one payment, or by more", async () => {
    await letIn("grow");
    await letIn("shop");
    await letOwnIn(120n);
    await slideToWeek(2);
    expect(says(1)).toEqual([
      "Week 2, Sunday",
      "Grow got 100 USDC in week 1.",
      "It wants 100 USDC again in week 5.",
    ]);
    expect(says(3)).toEqual([
      "Week 2, Sunday",
      "My app got all 120 USDC.",
      "It wants 60 USDC again on Monday.",
    ]);
    await slideToStop(3);
    expect(says(1)[1]).toBe("Grow got 100 USDC this week.");
  });

  it("does not count minutes until somebody comes again", async () => {
    await letIn("shop");
    await letIn("arcade");
    const second = scenesAfter(wallet(), startOfWeek(2)).find(({ kind }) => kind === "turn");
    await slideTo(second?.moment ?? 0n);
    expect(says(1)).toEqual(["Week 2, Monday", "Shop wants 5 USDC.", "Your swig says yes."]);
    expect(says(2)).toEqual([
      "Week 2, Monday",
      "Arcade has 30 USDC left.",
      "It wants 20 USDC again today.",
    ]);
  });

  it("says what a limit leaves, before anybody does it", async () => {
    await letOwnIn(100n);
    expect(await ask(1)).toEqual({
      kind: "allowed",
      note: "That leaves 40 of its 100 USDC for the month.",
    });
  });

  it("says in one line what everybody may do", async () => {
    await letIn("shop");
    await letIn("trader");
    await letIn("accountant");
    expect(rights()).toEqual([
      "Everything, with your passkey",
      "30 USDC a week",
      "10 SOL in total",
      "Do anything, except manage roles",
    ]);
  });
});

it("finds the week in which a limit is used again", () => {
  expect(weekFrom(0n)).toBe(1);
  // It is full again a little before the week of whoever uses it.
  expect(weekFrom(startOfWeek(5))).toBe(5);
  expect(weekFrom(startOfWeek(5) + SLOTS_PER_UNIT.weeks)).toBe(6);
  expect(weekFrom(END)).toBe(LAST_WEEK + 1);
});
