import { SLOTS_PER_MONTH } from "../chain/duration.ts";
import type { Explanation } from "./explain.ts";
import { formatAsset } from "./format.ts";
import { formatIn, type Spend, spendOf } from "./limits.ts";
import { roleName } from "./names.ts";
import type { Receipt } from "./receipts.ts";
import type { SavedRole, SavedWallet } from "./saved.ts";
import { isTake, thirdPerson } from "./sentences.ts";
import type { OpenWallet } from "./store.ts";
import {
  END,
  isRefill,
  mainLimitOf,
  viewAt,
  WEEKS_PER_MONTH,
  weekOf,
  weekOfReceipt,
  weeksOf,
} from "./story.ts";

const OWNER = 0;

export interface Line {
  /** Stays the same while the line is on screen. */
  readonly id: string;
  readonly roleId: number;
  readonly text: string;
  /** Read after "Refused". Null when nothing was refused. */
  readonly refusal: string | null;
}

export interface Narration {
  readonly title: string;
  readonly lines: readonly Line[];
}

function firstSentence(text: string): string {
  return text.split(/(?<=\.) /)[0] ?? text;
}

/** Reads after "Refused": ", only 10 USDC left." */
export function shortRefusal({ brief, reason }: Explanation): string {
  return brief === null ? `. ${firstSentence(reason)}` : `, ${brief}`;
}

/** "Arcade wants 20 USDC." and why it gets nothing: ", only 10 USDC left." */
export function tell(roles: readonly SavedRole[], receipt: Receipt): Line {
  const { roleId, roleName: name, sentence, outcome, action, isTheft } = receipt;
  const line = { id: String(receipt.id), roleId, refusal: null };
  const role = roles.find((entry) => entry.id === roleId);
  const isOwner = roleId === OWNER;
  const who = isOwner ? "You" : name;
  if (outcome.kind === "skipped") {
    return { ...line, text: `${who} ${isOwner ? "do" : "does"} nothing. ${outcome.reason}` };
  }
  const spend = action === null ? null : spendOf(action);
  const amount = spend === null ? "" : formatAsset(spend.amount, spend.token);
  if (outcome.kind === "allowed") {
    if (isTheft) return { ...line, text: `${who} is hacked! The thief takes all ${amount}.` };
    return { ...line, text: `${who} ${isOwner ? sentence : thirdPerson(sentence)}.` };
  }
  const refusal = shortRefusal(outcome.explanation);
  if (isTheft) {
    return { ...line, text: `${who} is hacked! The thief goes for all ${amount}.`, refusal };
  }
  if (action !== null && isTake(role, action)) {
    return { ...line, text: `${who} wants ${amount}.`, refusal };
  }
  return { ...line, text: `${who} ${isOwner ? "want" : "wants"} to ${sentence}.`, refusal };
}

/** "Shop collects 5 USDC, 6 times." instead of the same line six times. */
function merge(lines: readonly Line[]): Line[] {
  const counts = new Map<string, { line: Line; count: number }>();
  for (const line of lines) {
    const key = `${line.roleId} ${line.text} ${line.refusal}`;
    const same = counts.get(key);
    counts.set(key, { line: same?.line ?? line, count: (same?.count ?? 0) + 1 });
  }
  return [...counts.values()].map(({ line, count }) =>
    count === 1 ? line : { ...line, text: `${line.text.slice(0, -1)}, ${times(count)}.` },
  );
}

export interface Total {
  /** What it got. Null when it did anything else than taking one kind of money. */
  readonly taken: Spend | null;
  readonly allowed: number;
  readonly refused: number;
}

/** What a role has achieved since the slider's start. */
export function totalOf(saved: SavedWallet, role: SavedRole, shown: readonly Receipt[]): Total {
  const own = shown.filter(
    (use) =>
      use.roleId === role.id &&
      use.outcome.kind !== "skipped" &&
      weekOfReceipt(saved, use) !== null,
  );
  const allowed = own.filter((use) => use.outcome.kind === "allowed");
  const spends = allowed.flatMap(({ action }) => {
    const spend = action !== null && isTake(role, action) ? spendOf(action) : null;
    return spend === null ? [] : [spend];
  });
  const token = spends[0]?.token ?? null;
  const isOneAsset = spends.every((spend) => spend.token?.mint === token?.mint);
  const isMoney = spends.length > 0 && spends.length === allowed.length && isOneAsset;
  const amount = spends.reduce((sum, spend) => sum + spend.amount, 0n);
  return {
    taken: isMoney ? { amount, token } : null,
    allowed: allowed.length,
    refused: own.length - allowed.length,
  };
}

/** "Arcade got 120 USDC, and was refused 6 times." */
function describeTotal(name: string, { taken, allowed, refused }: Total): string {
  const got =
    taken === null
      ? `${name} succeeded ${times(allowed)}`
      : `${name} got ${formatAsset(taken.amount, taken.token)}`;
  if (refused === 0) return `${got}, and was never refused.`;
  return `${got}, and was refused ${times(refused)}.`;
}

export function times(count: number): string {
  if (count === 0) return "zero times";
  return count === 1 ? "once" : `${count} times`;
}

/** What the screen says about a moment. `shown` holds only what the screen has already shown. */
export function narrate(wallet: OpenWallet, shown: readonly Receipt[], slot: bigint): Narration {
  const { saved } = wallet;
  const moment = slot - saved.start.slot;
  const week = weekOf(moment);
  const regulars = saved.roles.filter((role) => weeksOf(role).length > 0);
  const since = shown.filter((receipt) => weekOfReceipt(saved, receipt) !== null);
  if (moment >= END) {
    const lines = regulars.map((role) => ({
      id: `total ${role.id}`,
      roleId: role.id,
      text: describeTotal(role.id === OWNER ? "Owner" : role.name, totalOf(saved, role, shown)),
      refusal: null,
    }));
    return { title: "Three months later", lines };
  }
  if (isRefill(moment)) {
    const then = { saved, view: viewAt(wallet, slot) };
    const lines = saved.roles.flatMap((role) => {
      const { allowance } = mainLimitOf(then, role, slot);
      if (allowance?.window !== SLOTS_PER_MONTH || allowance.left < allowance.limit) return [];
      const text = `${roleName(saved, role.id)} has ${formatIn(allowance, allowance.limit)} again.`;
      return [{ id: `refill ${role.id}`, roleId: role.id, text, refusal: null }];
    });
    return { title: `Month ${week / WEEKS_PER_MONTH + 1} begins`, lines };
  }
  const lines = since
    .filter((receipt) => weekOfReceipt(saved, receipt) === week)
    .map((receipt) => tell(saved.roles, receipt))
    .toReversed();
  return { title: week === 0 ? "Ready" : `Week ${week}`, lines: merge(lines) };
}
