import { SLOTS_PER_MONTH, SLOTS_PER_UNIT } from "../chain/duration.ts";
import type { KeyKind } from "../swig/keys.ts";
import type { WalletView } from "../swig/wallet.ts";
import { compose } from "./composer.ts";
import { type Allowance, allowanceOf, limitsCharged } from "./limits.ts";
import type { Receipt } from "./receipts.ts";
import type { Habit, SavedRole, SavedWallet } from "./saved.ts";
import type { OpenWallet } from "./store.ts";

// Who controls the swig

export type ControlId = "passkey" | "social" | "ethereum" | "solana" | "program";

export interface Control {
  readonly id: ControlId;
  readonly title: string;
  /** Reads inside a sentence: "Approve with your passkey". */
  readonly yours: string;
  readonly example: string;
  /** Swig checks a social login like any other approval program: a proof next to the transaction. */
  readonly keyKind: KeyKind;
}

export const CONTROLS: readonly Control[] = [
  {
    id: "passkey",
    title: "Passkey",
    yours: "your passkey",
    example: "Face ID, Touch ID or a security key",
    keyKind: "passkey",
  },
  {
    id: "social",
    title: "Social login",
    yours: "your social login",
    example: "Google, Apple, X, email or text message",
    keyKind: "program",
  },
  {
    id: "ethereum",
    title: "Ethereum wallet",
    yours: "your Ethereum wallet",
    example: "MetaMask, Rabby or any EVM key",
    keyKind: "ethereum",
  },
  {
    id: "solana",
    title: "Solana wallet",
    yours: "your Solana wallet",
    example: "Phantom, Solflare or a Ledger",
    keyKind: "solana",
  },
  {
    id: "program",
    title: "Another program",
    yours: "your program",
    example: "A team multisig or your own contract",
    keyKind: "program",
  },
];

export function controlOf(id: ControlId): Control {
  const control = CONTROLS.find((entry) => entry.id === id);
  if (control === undefined) throw new Error(`Unknown control ${id}`);
  return control;
}

// Three months, week by week

const HOUR = SLOTS_PER_UNIT.hours;
const DAY = SLOTS_PER_UNIT.days;

/** Four weeks in each of three months of 30 days. */
export const LAST_WEEK = 12;
export const WEEKS_PER_MONTH = 4;
const DAYS_PER_WEEK = 7;
/** Everybody takes their turn in this time. */
const TURNS = 13n * HOUR;
/** The last hour of the third month. */
export const END = 90n * DAY - HOUR;

/**
 * Windows end on multiples of their length, and a limit refills one slot later. Starting right
 * there makes the slider's months the same months the program counts in.
 */
export function nextMonthStart(slot: bigint): bigint {
  return (slot / SLOTS_PER_MONTH + 1n) * SLOTS_PER_MONTH + 1n;
}

/**
 * When the first turn of a week begins, as a number of slots since the start. Most limits follow the
 * calendar, but one that only pays a single address counts its window from the first payment. So
 * every try comes a little more than a week after the last one, and a little more than a month after
 * the same try of the month before. Otherwise it would come just before the refill.
 */
function startOfWeek(week: number): bigint {
  const month = BigInt(Math.floor((week - 1) / WEEKS_PER_MONTH));
  const weekOfMonth = BigInt((week - 1) % WEEKS_PER_MONTH);
  return (
    DAY + month * (SLOTS_PER_MONTH + TURNS + HOUR) + weekOfMonth * (SLOTS_PER_UNIT.weeks + HOUR)
  );
}

/** When whoever tries something every day is done with a week. */
function endOfWeek(week: number): bigint {
  return startOfWeek(week) + BigInt(DAYS_PER_WEEK - 1) * DAY + TURNS;
}

/** A moment is a number of slots since the start. Each stop of the slider is a finished week. */
export function momentOfWeek({ roles }: SavedWallet, week: number): bigint {
  if (week === 0) return 0n;
  if (week === LAST_WEEK) return END;
  return roles.some((role) => role.every === "day") ? endOfWeek(week) : startOfWeek(week) + TURNS;
}

export function weekOf(moment: bigint): number {
  let week = 0;
  while (week < LAST_WEEK && startOfWeek(week + 1) <= moment) week += 1;
  return week;
}

/** Null for what happened before the slider's first day. */
export function weekOfReceipt({ start }: SavedWallet, receipt: Receipt): number | null {
  return receipt.slot < start.slot ? null : weekOf(receipt.slot - start.slot);
}

/** The slot on screen: the chain's now, or an earlier moment the slider went back to. */
export function shownSlot(startSlot: bigint, moment: bigint, now: bigint): bigint {
  return now < startSlot + moment + HOUR ? now : startSlot + moment;
}

/** The swig right before a receipt. */
export function viewBefore({ saved, view }: OpenWallet, id: number): WalletView {
  const index = saved.receipts.findIndex((receipt) => receipt.id === id);
  if (index === -1) return view;
  const earlier = saved.receipts[index + 1];
  return earlier !== undefined && earlier.slot >= saved.start.slot
    ? earlier.view
    : saved.start.view;
}

/** The swig as it was at a slot. */
export function viewAt(wallet: OpenWallet, slot: bigint): WalletView {
  if (slot >= wallet.view.slot) return wallet.view;
  const next = wallet.saved.receipts.findLast((receipt) => receipt.slot > slot);
  return next === undefined ? wallet.view : viewBefore(wallet, next.id);
}

/** In week 7 somebody steals Arcade's key and goes for everything. */
const HACKED_WEEK = 7;

export function isHacked(role: SavedRole, week: number): boolean {
  return role.app === "arcade" && week === HACKED_WEEK && role.form.kind === "send";
}

/** How often a role tries something in each of its weeks. */
export function triesPerWeek({ every }: Habit): number {
  return every === "day" ? DAYS_PER_WEEK : 1;
}

/** The weeks in which a role tries something by itself. */
export function weeksOf({ every }: Habit): number[] {
  const weeks = Array.from({ length: LAST_WEEK }, (_, index) => index + 1);
  if (every === "day" || every === "week") return weeks;
  return every === "month" ? weeks.filter((week) => week % WEEKS_PER_MONTH === 1) : [];
}

export interface Turn {
  readonly role: SavedRole;
  readonly week: number;
  readonly slot: bigint;
}

/** What will still be tried, in order. It depends on what roles try, never on what they may do. */
export function turnsAfter({ start, roles }: SavedWallet, slot: bigint): Turn[] {
  // Everybody has a place, so nobody's turn moves when somebody else stops trying.
  const gap = TURNS / BigInt(roles.length + 1);
  const turns: Turn[] = [];
  for (let week = 1; week <= LAST_WEEK; week += 1) {
    for (let day = 0; day < DAYS_PER_WEEK; day += 1) {
      const morning = start.slot + startOfWeek(week) + BigInt(day) * DAY;
      for (const [index, role] of roles.entries()) {
        if (!weeksOf(role).includes(week) || day >= triesPerWeek(role)) continue;
        turns.push({ role, week, slot: morning + BigInt(index) * gap });
      }
    }
  }
  return turns.filter((turn) => turn.slot > slot);
}

/** One beat of the story. Playing goes from one to the next. */
export interface Scene {
  readonly kind: "turn" | "refill" | "week" | "end";
  readonly moment: bigint;
}

export function scenesAfter({ saved, view }: OpenWallet, moment: bigint): Scene[] {
  // Seven tries in a week are one scene, at its end.
  const turns = turnsAfter(saved, 0n).map(({ role, week, slot }) =>
    role.every === "day" ? endOfWeek(week) : slot - saved.start.slot + HOUR / 2n,
  );
  const scenes: Scene[] = [...new Set(turns)].map((moment) => ({ kind: "turn", moment }));
  if (scenes.length === 0) {
    for (let week = 1; week < LAST_WEEK; week += 1) {
      scenes.push({ kind: "week", moment: momentOfWeek(saved, week) });
    }
  }
  const hasMonthlyLimit = saved.roles.some((role) => {
    const { allowance } = mainLimitOf({ saved, view }, role, view.slot);
    return allowance?.window === SLOTS_PER_MONTH;
  });
  if (hasMonthlyLimit) {
    // Right before the next turn, when limits that count from their first payment are full too.
    for (const month of [1, 2]) {
      const next = startOfWeek(month * WEEKS_PER_MONTH + 1);
      scenes.push({ kind: "refill", moment: next - HOUR });
    }
  }
  scenes.push({ kind: "end", moment: END });
  return scenes
    .filter((scene) => scene.moment > moment)
    .sort((left, right) => Number(left.moment - right.moment));
}

/** Between the end of a month and the first turn of the next one there is nothing but the refill. */
export function isRefill(moment: bigint): boolean {
  const month = Number(moment / SLOTS_PER_MONTH);
  return month > 0 && moment < END && weekOf(moment) === month * WEEKS_PER_MONTH;
}

export interface MainLimit {
  /** Null when nothing about the role is limited. */
  readonly allowance: Allowance | null;
  /** What each try takes from it. Null when what the role tries does not count against it. */
  readonly each: bigint | null;
}

/** The limit to show for a role: the one that what it tries counts against, or else its first. */
export function mainLimitOf({ saved, view }: OpenWallet, role: SavedRole, slot: bigint): MainLimit {
  const onChain = view.roles.find((entry) => entry.id === role.id);
  if (onChain === undefined) return { allowance: null, each: null };
  const composed = compose(saved, view, role.id, role.form);
  const action = composed.kind === "ready" ? composed.action : null;
  const charged = action === null ? [] : limitsCharged(onChain, action);
  for (const granted of charged) {
    const allowance = allowanceOf(saved, granted, slot);
    if (allowance === null) continue;
    return { allowance, each: action !== null && "amount" in action ? action.amount : null };
  }
  for (const granted of onChain.permissions) {
    const allowance = allowanceOf(saved, granted, slot);
    if (allowance !== null) return { allowance, each: null };
  }
  return { allowance: null, each: null };
}
