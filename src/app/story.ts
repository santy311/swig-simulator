import { SLOTS_PER_MONTH, SLOTS_PER_UNIT } from "../chain/duration.ts";
import type { Action } from "../swig/actions.ts";
import type { KeyKind } from "../swig/keys.ts";
import type { SubAccountView, WalletView } from "../swig/wallet.ts";
import { compose } from "./composer.ts";
import { type Allowance, allowanceOf, isUnlimited, limitsCharged } from "./limits.ts";
import type { Receipt } from "./receipts.ts";
import type { Habit, SavedRole, SavedWallet } from "./saved.ts";
import type { OpenWallet } from "./store.ts";

// Who controls the swig

export type ControlId = "passkey" | "social" | "ethereum" | "solana" | "program";

export interface Control {
  readonly id: ControlId;
  readonly title: string;
  /** Reads inside a sentence: "Approve with your passkey". */
  readonly noun: string;
  readonly example: string;
  /** Swig checks a social login like any other approval program: a proof next to the transaction. */
  readonly keyKind: KeyKind;
}

export const CONTROLS: readonly Control[] = [
  {
    id: "passkey",
    title: "Passkey",
    noun: "passkey",
    example: "Face ID, Touch ID or a security key",
    keyKind: "passkey",
  },
  {
    id: "social",
    title: "Social login",
    noun: "social login",
    example: "Google, Apple, X, email or text message",
    keyKind: "program",
  },
  {
    id: "ethereum",
    title: "Ethereum wallet",
    noun: "Ethereum wallet",
    example: "MetaMask, Rabby or any EVM key",
    keyKind: "ethereum",
  },
  {
    id: "solana",
    title: "Solana wallet",
    noun: "Solana wallet",
    example: "Phantom, Solflare or a Ledger",
    keyKind: "solana",
  },
  {
    id: "program",
    title: "Another program",
    noun: "program",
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

const MINUTE = SLOTS_PER_UNIT.minutes;
const HOUR = SLOTS_PER_UNIT.hours;
const DAY = SLOTS_PER_UNIT.days;
const WEEK = SLOTS_PER_UNIT.weeks;

/** Four weeks in each of three months. */
export const LAST_WEEK = 12;
export const WEEKS_PER_MONTH = 4;
const DAYS_PER_WEEK = 7;
/** Everybody takes their turn in this time. */
const TURNS = HOUR;
/** The first turn of a week comes this long after it began. */
const LEAD = 10n * MINUTE;
/** The last hour of the third month. */
export const END = BigInt(LAST_WEEK) * WEEK - HOUR;

/**
 * Limits of one to six months begin together every sixty months, and most others with them. The
 * ones of 7, 9 and 11 weeks do not: they are full again somewhere within their boxes on screen.
 */
const TOGETHER = 60n * SLOTS_PER_MONTH;

/**
 * Windows end on multiples of their length, and a limit refills one slot later. Starting right
 * there makes the slider's months the same months the program counts in.
 */
export function nextStart(slot: bigint): bigint {
  return (slot / TOGETHER + 1n) * TOGETHER + 1n;
}

// Most limits follow the calendar, but one that only pays a single address counts its window from
// the first payment. So everything here comes a little later than a day, a week or a month after
// the time before. Then both kinds are full again when a week or a month begins.

/** When a week begins, as a number of slots since the start. The first turn is ten minutes later. */
export function startOfWeek(week: number): bigint {
  return LEAD + BigInt(week - 1) * (WEEK + LEAD + TURNS + LEAD);
}

const DAYS_APART = DAY + MINUTE;

function firstTurnOf(week: number, day: number): bigint {
  return startOfWeek(week) + LEAD + BigInt(day) * DAYS_APART;
}

/** There are weeks on screen once somebody comes by themselves, and while what they did is there. */
export function hasWeeks({ roles, beforePlay }: SavedWallet): boolean {
  return [...roles, ...(beforePlay?.roles ?? [])].some(({ every }) => every !== null);
}

/** The slider stops after every week, or after every day when somebody tries something daily. */
export function stopsPerWeek({ roles }: SavedWallet): number {
  return roles.some((role) => role.every === "day") ? DAYS_PER_WEEK : 1;
}

/** A moment is a number of slots since the start. */
export function momentOfStop(saved: SavedWallet, stop: number): bigint {
  const perWeek = stopsPerWeek(saved);
  if (stop === 0) return 0n;
  if (stop === LAST_WEEK * perWeek) return END;
  return firstTurnOf(Math.ceil(stop / perWeek), (stop - 1) % perWeek) + TURNS;
}

/** Between two weeks it is still where the last one ended. */
export function stopOf(saved: SavedWallet, moment: bigint): number {
  const week = weekOf(moment);
  if (week === 0) return 0;
  const perWeek = stopsPerWeek(saved);
  const day = dayOf(moment);
  return (week - 1) * perWeek + (day === null ? 0 : Math.min(day + 1, perWeek));
}

/** 0 before the first one. */
export function weekOf(moment: bigint): number {
  let week = 0;
  while (week < LAST_WEEK && startOfWeek(week + 1) <= moment) week += 1;
  return week;
}

/** The first week with a turn after a moment: a limit that refills then is used again in it. */
export function weekFrom(moment: bigint): number {
  let week = 1;
  while (week <= LAST_WEEK && firstTurnOf(week, DAYS_PER_WEEK - 1) < moment) week += 1;
  return week;
}

/** Whether a week's first turns are not over yet. */
export function isMonday(moment: bigint, week: number): boolean {
  return moment < firstTurnOf(week, 0) + TURNS;
}

/** 0 for a Monday. Null when the week has begun, but nobody had a turn yet. */
export function dayOf(moment: bigint): number | null {
  const week = weekOf(moment);
  const since = moment - firstTurnOf(week, 0);
  if (week === 0 || since < 0n) return null;
  return Math.min(Number(since / DAYS_APART), DAYS_PER_WEEK - 1);
}

/** Null for what happened before the slider's first day. */
export function weekOfReceipt({ start }: SavedWallet, receipt: Receipt): number | null {
  return receipt.slot < start.slot ? null : weekOf(receipt.slot - start.slot);
}

/**
 * The slot on screen: the chain's now, or an earlier moment the slider went back to. On a surfpool
 * time also passes by itself.
 */
function shownSlot(startSlot: bigint, moment: bigint, now: bigint): bigint {
  return now < startSlot + moment + 5n * MINUTE ? now : startSlot + moment;
}

/** The swig right before a receipt. */
function viewBefore({ saved, view }: OpenWallet, id: number): WalletView {
  const index = saved.receipts.findIndex((receipt) => receipt.id === id);
  if (index === -1) return view;
  const earlier = saved.receipts[index + 1];
  return earlier !== undefined && earlier.slot >= saved.start.slot
    ? earlier.view
    : saved.start.view;
}

/** The swig as it was at a slot. */
function viewAt(wallet: OpenWallet, slot: bigint): WalletView {
  if (slot >= wallet.view.slot) return wallet.view;
  const next = wallet.saved.receipts.findLast((receipt) => receipt.slot > slot);
  return next === undefined ? wallet.view : viewBefore(wallet, next.id);
}

/** What is on screen: the swig at one moment, and everything that was tried until then. */
export interface Shown extends OpenWallet {
  readonly slot: bigint;
  /** Newest first. */
  readonly receipts: readonly Receipt[];
}

export function shownAt(wallet: OpenWallet, moment: bigint): Shown {
  const { saved, view } = wallet;
  const slot = shownSlot(saved.start.slot, moment, view.slot);
  return {
    saved,
    view: viewAt(wallet, slot),
    slot,
    receipts: saved.receipts.filter((receipt) => receipt.slot <= slot),
  };
}

/** Whether something just happened. Every stop of the slider is an hour after a day's first turn. */
export function isNews(receipt: Receipt, slot: bigint): boolean {
  return slot - receipt.slot <= TURNS;
}

/** The latest try, while the screen is still about it. */
export function newsOf({ slot, receipts }: Shown): Receipt | null {
  const [latest] = receipts;
  return latest !== undefined && isNews(latest, slot) ? latest : null;
}

/** In week 7 somebody steals Arcade's key and goes for everything. */
const HACKED_WEEK = 7;

export function isHacked(role: SavedRole, week: number): boolean {
  return role.app === "arcade" && week === HACKED_WEEK && role.form.kind === "send";
}

/** How often a role tries something in each of its weeks. */
function triesPerWeek({ every }: Habit): number {
  return every === "day" ? DAYS_PER_WEEK : 1;
}

/** The weeks in which a role tries something by itself. */
function weeksOf({ every }: Habit): number[] {
  const weeks = Array.from({ length: LAST_WEEK }, (_, index) => index + 1);
  if (every === "day" || every === "week") return weeks;
  return every === "month" ? weeks.filter((week) => week % WEEKS_PER_MONTH === 1) : [];
}

export interface Turn {
  readonly role: SavedRole;
  readonly week: number;
  readonly slot: bigint;
}

/** Everybody has a place, so nobody's turn moves when somebody else stops trying, or leaves. */
function gapBetween({ start }: SavedWallet): bigint {
  return TURNS / BigInt(start.view.roles.length + 1);
}

/** What will still be tried, in order. It depends on what roles try, never on what they may do. */
export function turnsAfter(saved: SavedWallet, slot: bigint): Turn[] {
  const gap = gapBetween(saved);
  const places = saved.start.view.roles.map((role) => role.id);
  const turns: Turn[] = [];
  for (let week = 1; week <= LAST_WEEK; week += 1) {
    for (let day = 0; day < DAYS_PER_WEEK; day += 1) {
      const first = saved.start.slot + firstTurnOf(week, day);
      for (const role of saved.roles) {
        if (!weeksOf(role).includes(week) || day >= triesPerWeek(role)) continue;
        turns.push({ role, week, slot: first + BigInt(places.indexOf(role.id)) * gap });
      }
    }
  }
  return turns.filter((turn) => turn.slot > slot);
}

/** One beat of the story. Playing goes from one to the next. */
export interface Scene {
  readonly kind: "turn" | "refill" | "end";
  readonly moment: bigint;
  /** Whose limit is full again, or whose turn it is. */
  readonly roleIds: readonly number[];
}

/**
 * The window of a limit that is full again since a role's latest try. Null when that is no news: it
 * already was the week before, or the role just got something. The chain says when it is full, as a
 * limit to one address counts from its first payment, and others end on multiples of their length.
 */
export function refilledWindow(
  saved: SavedWallet,
  role: SavedRole,
  latest: Receipt,
  now: bigint,
): bigint | null {
  const fullAt = (slot: bigint) => {
    const { allowance, each } = mainLimitOf({ saved, view: latest.view }, role, slot);
    return each !== null && allowance?.left === allowance?.limit ? allowance : null;
  };
  const window = fullAt(now)?.window ?? null;
  const weekBefore = saved.start.slot + startOfWeek(weekOf(now - saved.start.slot) - 1);
  if (window === null || fullAt(latest.slot) !== null || fullAt(weekBefore) !== null) return null;
  // Whoever was refused waits for it. For others a new hour is nothing special.
  const isAwaited = latest.outcome.kind === "refused";
  return isAwaited || (window >= DAY && !isNews(latest, now)) ? window : null;
}

/**
 * Empty while nobody does anything by themselves. A limit is only full again after somebody used
 * it, so what comes after the next scene can still change.
 */
export function scenesAfter({ saved }: OpenWallet, moment: bigint): Scene[] {
  const regulars = saved.roles.filter((role) => role.every !== null);
  if (regulars.length === 0) return [];
  const scenes: Scene[] = turnsAfter(saved, 0n).map(({ slot, role }) => ({
    kind: "turn",
    moment: slot - saved.start.slot + gapBetween(saved) / 2n,
    roleIds: [role.id],
  }));
  for (let week = 2; week <= LAST_WEEK; week += 1) {
    const moment = startOfWeek(week);
    const slot = saved.start.slot + moment;
    const roleIds = regulars
      .filter((role) => {
        const latest = saved.receipts.find((one) => one.roleId === role.id && one.slot < slot);
        return latest !== undefined && refilledWindow(saved, role, latest, slot) !== null;
      })
      .map((role) => role.id);
    if (roleIds.length > 0) scenes.push({ kind: "refill", moment, roleIds });
  }
  scenes.push({ kind: "end", moment: END, roleIds: regulars.map((role) => role.id) });
  return scenes
    .filter((scene) => scene.moment > moment)
    .sort((left, right) => Number(left.moment - right.moment));
}

export interface MainLimit {
  /** Null when nothing about the role is limited. */
  readonly allowance: Allowance | null;
  /** What each try takes from it. Null when what the role tries does not count against it. */
  readonly each: bigint | null;
}

/** Money of its own is a limit too: a role can never spend more than its sub-account holds. */
function subAccountLimit({ saved, view }: OpenWallet, action: Action): MainLimit | null {
  if (action.kind !== "sendFromSubAccount") return null;
  const { version, id } = action.from;
  const isIt = (sub: SubAccountView) => sub.version === version && sub.id === id;
  const limit = saved.start.view.subAccounts.find(isIt)?.lamports;
  const left = view.subAccounts.find(isIt)?.lamports;
  if (limit === undefined || left === undefined || left > limit) return null;
  const allowance = { limit, left, window: null, refill: null, unit: { token: null } };
  return { allowance, each: action.amount };
}

/** The limit to show for a role: the one that what it tries counts against, or else its first. */
export function mainLimitOf(wallet: OpenWallet, role: SavedRole, slot: bigint): MainLimit {
  const { saved, view } = wallet;
  const onChain = view.roles.find((entry) => entry.id === role.id);
  if (onChain === undefined) return { allowance: null, each: null };
  const composed = compose(saved, view, role.id, role.form);
  if (composed.kind === "ready") {
    const { action } = composed;
    const own = subAccountLimit(wallet, action);
    if (own !== null) return own;
    const [tightest] = limitsCharged(onChain, action)
      .flatMap((granted) => allowanceOf(saved, granted, slot) ?? [])
      .toSorted((one, other) => Number(one.left - other.left));
    if (tightest !== undefined) {
      return { allowance: tightest, each: "amount" in action ? action.amount : null };
    }
  }
  if (isUnlimited(onChain)) return { allowance: null, each: null };
  for (const granted of onChain.permissions) {
    const allowance = allowanceOf(saved, granted, slot);
    if (allowance !== null) return { allowance, each: null };
  }
  return { allowance: null, each: null };
}
