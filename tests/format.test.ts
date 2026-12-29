import { describe, expect, it } from "vitest";
import { formatAmount, parseAmount } from "../src/app/format.ts";
import { describeSlots, describeWindow } from "../src/chain/duration.ts";

describe("amounts", () => {
  it.each([
    ["1.5", 9, 1_500_000_000n],
    [".5", 6, 500_000n],
    ["1,000", 6, 1_000_000_000n],
    ["0.0000001", 6, null],
    ["1e3", 6, null],
    ["-1", 6, null],
    [".", 6, null],
    ["", 6, null],
    // The program counts in 64 bits.
    ["18446744073709.551615", 6, 2n ** 64n - 1n],
    ["18446744073709.551616", 6, null],
  ])("reads %j with %i decimals", (text, decimals, expected) => {
    expect(parseAmount(text, decimals)).toBe(expected);
  });

  it("writes amounts without rounding", () => {
    expect(formatAmount(1n, 9)).toBe("0.000000001");
    expect(formatAmount(1_234_567_500_000n, 6)).toBe("1,234,567.5");
    expect(formatAmount(7n, 0)).toBe("7");
  });
});

describe("time", () => {
  it("reads slots as time at 200 ms each", () => {
    expect(describeWindow(432_000n)).toBe("day");
    expect(describeWindow(432_000n * 7n)).toBe("week");
    expect(describeWindow(432_000n * 28n)).toBe("month");
    expect(describeWindow(432_000n * 3n)).toBe("3 days");
    expect(describeSlots(18_000n)).toBe("1 h");
    expect(describeSlots(1n)).toBe("1 sec");
  });
});
