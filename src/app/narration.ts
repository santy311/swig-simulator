import { describeSlots, describeWindow, SLOTS_PER_UNIT } from "../chain/duration.ts";
import type { Action } from "../swig/actions.ts";
import { compose } from "./composer.ts";
import type { Explanation } from "./explain.ts";
import { formatAsset } from "./format.ts";
import { type Allowance, describeLimit, formatIn, givenBy, spendOf } from "./limits.ts";
import { OWNER } from "./names.ts";
import type { Receipt } from "./receipts.ts";
import type { SavedRole, SavedWallet } from "./saved.ts";
import { capitalize, describeAction, describeRight, isTake } from "./sentences.ts";
import {
  controlOf,
  dayOf,
  END,
  hasWeeks,
  isMonday,
  isNews,
  LAST_WEEK,
  mainLimitOf,
  refilledWindow,
  type Shown,
  stopsPerWeek,
  turnsAfter,
  weekFrom,
  weekOf,
  weekOfReceipt,
} from "./story.ts";
import { DAY_NAMES, type Usage, usageOf } from "./usage.ts";

const { days: DAY } = SLOTS_PER_UNIT;

// When

/** "Week 1, Thursday", or only the week when nobody comes every day. */
export function describeTime(saved: SavedWallet, moment: bigint): string {
  const week = weekOf(moment);
  if (week === 0) return "Before week 1";
  const day = stopsPerWeek(saved) === 1 ? null : dayOf(moment);
  return day === null ? `Week ${week}` : `Week ${week}, ${DAY_NAMES[day]}`;
}

/** "tomorrow", or "in 4 days". */
function describeWait(slots: bigint): string {
  const days = Math.round(Number(slots) / Number(DAY));
  if (days >= 2) return `in ${days} days`;
  return days === 1 ? "tomorrow" : `in ${describeSlots(slots)}`;
}

/** When something comes, in the words of the weeks on screen: "on Monday", or "in week 9". */
function describeComing(saved: SavedWallet, now: bigint, then: bigint, week: number): string {
  if (!hasWeeks(saved)) return describeWait(then - now);
  if (week > LAST_WEEK) return `after week ${LAST_WEEK}`;
  const thisWeek = weekOf(now);
  const isSoon = thisWeek === 0 || week <= thisWeek || then - now < DAY / 2n;
  if (isSoon) return describeWait(then - now);
  if (week > thisWeek + 1) return `in week ${week}`;
  if (stopsPerWeek(saved) === 1) return "next week";
  // A limit of three days can also be full again in the middle of that week.
  return isMonday(then, week) ? "on Monday" : describeWait(then - now);
}

/** When a limit can be used again, seen from a slot: "Back to 30 USDC on Monday". */
export function describeRefill(saved: SavedWallet, allowance: Allowance, slot: bigint): string {
  const { limit, window, refill } = allowance;
  if (window === null) return "This is all it ever gets.";
  const now = slot - saved.start.slot;
  const size = formatIn(allowance, limit);
  // After the three months it is only a rule.
  if (refill === null || now >= END) return `Back to ${size} every ${describeWindow(window)}`;
  if (window === DAY) return `Back to ${size} tomorrow`;
  const then = refill - saved.start.slot;
  return `Back to ${size} ${describeComing(saved, now, then, weekFrom(then))}`;
}

/** " this week", after "10 of 30 USDC left". Empty for a budget that never refills. */
export function describePeriod(window: bigint | null): string {
  if (window === null) return "";
  if (window === DAY) return " today";
  const length = describeWindow(window);
  return /^\d/.test(length) ? ` in these ${length}` : ` this ${length}`;
}

/** What somebody may do, in one line. */
export function describeRights(shown: Shown, role: SavedRole): string {
  const { saved, slot } = shown;
  const { allowance } = mainLimitOf(shown, role, slot);
  if (allowance !== null) return describeLimit(allowance);
  const [first] = role.permissions;
  if (first === undefined) return "Nothing yet";
  if (first.kind !== "all") return describeRight(saved, first);
  return role.id === OWNER
    ? `Everything, with your ${controlOf(saved.control).noun}`
    : "Everything";
}

// What happened

function firstSentence(text: string): string {
  return text.split(/(?<=\.) /)[0] ?? text;
}

/** Why something was refused, in a few words. */
function shortReason({ brief, reason }: Explanation): string {
  return brief ?? firstSentence(reason);
}

/** "5 USDC" for money that a role takes, or else what it wanted: "Stake 2 SOL". */
export function describeTry(saved: SavedWallet, { action, roleId, sentence }: Receipt): string {
  const role = saved.roles.find((entry) => entry.id === roleId);
  const spend = action !== null && isTake(role, action) ? spendOf(action) : null;
  return spend === null ? capitalize(sentence) : formatAsset(spend.amount, spend.token);
}

/** Reads after "wants": "5 USDC", or "to stake 2 SOL". */
function describeWish(role: SavedRole, action: Action | null, sentence: string): string {
  // Its page already says which vault.
  if (action?.kind === "drawFromVault") return `to draw ${formatAsset(action.amount, null)}`;
  const spend = action !== null && isTake(role, action) ? spendOf(action) : null;
  return spend === null ? `to ${sentence}` : formatAsset(spend.amount, spend.token);
}

export function times(count: number): string {
  return count === 1 ? "once" : `${count} times`;
}

// What the open role's card says

export interface Headline {
  /** Null when there are no weeks on screen, or when the title already says when. */
  readonly time: string | null;
  readonly title: string;
  readonly text: string;
  /** Why not, what happened before, or how to go on. Null when there is nothing to add. */
  readonly note: string | null;
  /** Set while this is about something the role just tried. */
  readonly receipt: Receipt | null;
}

function describeNewPeriod(window: bigint): string {
  const length = describeWindow(window);
  return /^\d/.test(length) ? `The next ${length}.` : `A new ${length}.`;
}

/** What a role does with the money of its limit, now and then. */
function verbsOf({ form }: SavedRole): readonly [string, string] {
  if (form.kind === "stake") return ["stake", "staked"];
  return form.kind === "drawFromVault" ? ["draw", "drew"] : ["take", "got"];
}

/** "Shop never got more than 30 USDC a week." */
function describeEnd(role: SavedRole, allowance: Allowance | null, usage: Usage): string {
  const { name } = role;
  const { allowed, refused } = usage;
  if (allowed === 0) return `${name} never got anything.`;
  if (allowance === null) {
    const never = refused === 0 ? "never refused" : `refused ${times(refused)}`;
    return `${name} was allowed ${times(allowed)} and ${never}.`;
  }
  return `${name} never ${verbsOf(role)[1]} more than ${describeLimit(allowance)}.`;
}

function describeRequest(role: SavedRole, receipt: Receipt): string {
  const { action, sentence, isTheft, outcome } = receipt;
  const isOwner = role.id === OWNER;
  if (outcome.kind === "skipped") {
    return isOwner ? "You do nothing." : `${role.name} does nothing.`;
  }
  const what = describeWish(role, action, sentence);
  if (isTheft) return `${role.name} is hacked. The thief wants ${what}.`;
  return isOwner ? `You want ${what}.` : `${role.name} wants ${what}.`;
}

/** What a role will want the next time: "5 USDC". Null while something is missing for it. */
function describeNextWish(shown: Shown, role: SavedRole): string | null {
  const { id, form } = role;
  const composed = compose(shown.saved, shown.view, id, form);
  if (composed.kind !== "ready") return null;
  const { action } = composed;
  return describeWish(role, action, describeAction(shown, id, action));
}

const DOES_NOTHING = "It does nothing by itself.";

/** What to say about a role that is in, before it did anything. */
function introduce(shown: Shown, role: SavedRole): Headline {
  const nothing = { time: null, note: null, receipt: null };
  if (role.id === OWNER) {
    const text = "Everyone else only gets what you allow.";
    return { ...nothing, title: "You are in charge.", text };
  }
  const title = `${role.name} is in your swig.`;
  if (role.every === null) return { ...nothing, title, text: DOES_NOTHING };
  const wish = describeNextWish(shown, role);
  const text =
    wish === null ? "It has not done anything yet." : `It wants ${wish} every ${role.every}.`;
  const isStart = weekOf(shown.slot - shown.saved.start.slot) === 0;
  const note = isStart ? "Press Play below to see the next 3 months." : null;
  return { ...nothing, title, text, note };
}

/** "It wants 5 USDC again on Monday." */
function describeReturn(shown: Shown, role: SavedRole): string {
  if (role.every === null) return DOES_NOTHING;
  const { saved, slot } = shown;
  const wish = describeNextWish(shown, role);
  const again = wish === null ? "It comes again" : `It wants ${wish} again`;
  const next = turnsAfter(saved, slot).find((turn) => turn.role.id === role.id);
  if (next === undefined) return `${again} after week ${LAST_WEEK}.`;
  if (next.slot - slot < DAY / 2n) return `${again} today.`;
  const { slot: start } = saved.start;
  return `${again} ${describeComing(saved, slot - start, next.slot - start, next.week)}.`;
}

/** "Arcade has 10 USDC left.", "Shop got all 30 USDC.", or "Grow got 100 USDC in week 5." */
function describeRest(
  { saved, slot }: Shown,
  role: SavedRole,
  limit: Allowance | null,
  { action, outcome, slot: then }: Receipt,
): string {
  if (limit === null) return `Nothing new from ${role.name}.`;
  if (limit.left > 0n) return `${role.name} has ${formatIn(limit, limit.left)} left.`;
  const got = `${role.name} ${verbsOf(role)[1]}`;
  const size = formatIn(limit, limit.limit);
  const isOnePayment =
    outcome.kind === "allowed" && action !== null && givenBy(action)?.amount === limit.limit;
  const week = weekOf(then - saved.start.slot);
  if (!isOnePayment || week === 0 || !hasWeeks(saved)) return `${got} all ${size}.`;
  // That week is not always the one on screen.
  const isNow = week === weekOf(slot - saved.start.slot);
  return `${got} ${size} ${isNow ? "this week" : `in week ${week}`}.`;
}

/** Where a role stands between two of its turns. */
function describeWaiting(
  shown: Shown,
  role: SavedRole,
  limit: Allowance | null,
  receipt: Receipt,
): Pick<Headline, "title" | "text" | "note"> {
  const { action, sentence, isTheft, outcome } = receipt;
  if (isTheft) {
    const loot = outcome.kind === "allowed" ? describeWish(role, action, sentence) : "nothing";
    return { title: `${role.name} was hacked.`, text: `The thief got ${loot}.`, note: null };
  }
  const title = describeRest(shown, role, limit, receipt);
  const note = outcome.kind === "refused" ? "Last time, your swig said no." : null;
  return { title, text: describeReturn(shown, role), note };
}

/** What to say about a role. */
export function headlineOf(shown: Shown, role: SavedRole): Headline {
  const { saved, slot, receipts } = shown;
  const now = slot - saved.start.slot;
  const { allowance, each } = mainLimitOf(shown, role, slot);
  const limit = each === null ? null : allowance;
  const receipt = receipts.find(
    (entry) => entry.roleId === role.id && weekOfReceipt(saved, entry) !== null,
  );
  const isNow = receipt !== undefined && isNews(receipt, slot);
  if (receipt === undefined || (role.id === OWNER && !isNow)) return introduce(shown, role);
  if (now >= END && role.every !== null) {
    const text = describeEnd(role, limit, usageOf(shown, role.id).total);
    return { time: null, title: "Three months later.", text, note: null, receipt: null };
  }
  const timeOf = (moment: bigint) => (hasWeeks(saved) ? describeTime(saved, moment) : null);
  const window = refilledWindow(saved, role, receipt, slot);
  if (limit !== null && window !== null) {
    // A week begins a little before its Monday, and the time should not change in between.
    const time = window <= DAY || !hasWeeks(saved) ? timeOf(now) : `Week ${weekOf(now)}`;
    const text = `${role.name} may ${verbsOf(role)[0]} ${formatIn(limit, limit.limit)} again.`;
    return { time, title: describeNewPeriod(window), text, note: null, receipt: null };
  }
  if (!isNow) {
    return { ...describeWaiting(shown, role, limit, receipt), time: timeOf(now), receipt: null };
  }
  const { outcome } = receipt;
  const answer = `Your swig says ${outcome.kind === "allowed" ? "yes" : "no"}.`;
  return {
    time: timeOf(receipt.slot - saved.start.slot),
    title: describeRequest(role, receipt),
    text: outcome.kind === "skipped" ? outcome.reason : answer,
    note: outcome.kind === "refused" ? shortReason(outcome.explanation) : null,
    receipt,
  };
}
