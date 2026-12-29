import { SLOT_MS } from "./config.ts";

export const SLOTS_PER_SECOND = BigInt(1000 / SLOT_MS);

export type DurationUnit = "minutes" | "hours" | "days" | "weeks" | "months" | "slots";

export const SLOTS_PER_UNIT: Record<DurationUnit, bigint> = {
  slots: 1n,
  minutes: SLOTS_PER_SECOND * 60n,
  hours: SLOTS_PER_SECOND * 3_600n,
  days: SLOTS_PER_SECOND * 86_400n,
  weeks: SLOTS_PER_SECOND * 604_800n,
  /** Spend limits have no calendar. A month is four weeks, so that both begin together. */
  months: SLOTS_PER_SECOND * 604_800n * 4n,
};

export const SLOTS_PER_MONTH = SLOTS_PER_UNIT.months;

const SLOTS_PER_EPOCH = 432_000n;

/** Staking changes take effect at epoch boundaries. */
export function nextEpochStart(slot: bigint): bigint {
  return (slot / SLOTS_PER_EPOCH + 1n) * SLOTS_PER_EPOCH;
}

const LARGEST_FIRST: DurationUnit[] = ["months", "weeks", "days", "hours", "minutes", "slots"];

export interface Duration {
  readonly count: bigint;
  readonly unit: DurationUnit;
}

/** The largest unit that divides the slot count exactly. */
export function toDuration(slots: bigint): Duration {
  for (const unit of LARGEST_FIRST) {
    if (slots > 0n && slots % SLOTS_PER_UNIT[unit] === 0n) {
      return { count: slots / SLOTS_PER_UNIT[unit], unit };
    }
  }
  return { count: slots, unit: "slots" };
}

/** "every day", "every 6 hours": how a window reads in a sentence. */
export function describeWindow(slots: bigint): string {
  const { count, unit } = toDuration(slots);
  return count === 1n ? unit.slice(0, -1) : `${count} ${unit}`;
}

/** "a month", or "every 6 hours": how often a limit refills, after its amount. */
export function describePace(slots: bigint): string {
  const { count, unit } = toDuration(slots);
  if (count !== 1n) return `every ${count} ${unit}`;
  return unit === "hours" ? "an hour" : `a ${unit.slice(0, -1)}`;
}

/** Rounded wall-clock length of a slot count: "14 h 20 min". */
export function describeSlots(slots: bigint): string {
  if (slots <= 0n) return "now";
  const seconds = Number(slots) / Number(SLOTS_PER_SECOND);
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))} sec`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) {
    const rest = minutes % 60;
    return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
  }
  const days = Math.floor(hours / 24);
  const restHours = hours % 24;
  return restHours === 0 ? `${days} days` : `${days} days ${restHours} h`;
}
