import { type Allowance, givenBy, type Spend } from "./limits.ts";
import type { Receipt } from "./receipts.ts";
import type { SavedRole } from "./saved.ts";
import { dayOf, LAST_WEEK, mainLimitOf, type Shown, weekOf, weekOfReceipt } from "./story.ts";

export const DAY_NAMES = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

/** What a role did in some time. */
export interface Usage {
  /** What it gave away. Null for nothing, and for anything else than one kind of money. */
  readonly given: Spend | null;
  /** The same for what your swig refused. */
  readonly denied: Spend | null;
  readonly allowed: number;
  readonly refused: number;
  readonly skipped: number;
}

/** Null when there are none, or when they are not all about giving away one kind of money. */
function sumOf(receipts: readonly Receipt[]): Spend | null {
  const spends = receipts.flatMap(({ action }) => (action === null ? [] : (givenBy(action) ?? [])));
  const token = spends[0]?.token ?? null;
  const isOneKind =
    spends.length === receipts.length && spends.every((spend) => spend.token?.mint === token?.mint);
  if (spends.length === 0 || !isOneKind) return null;
  return { token, amount: spends.reduce((sum, { amount }) => sum + amount, 0n) };
}

function sumUp(all: readonly Receipt[]): Usage {
  // Starting a session is only how it signs.
  const receipts = all.filter(({ action }) => action?.kind !== "startSession");
  const only = (kind: Receipt["outcome"]["kind"]) =>
    receipts.filter((receipt) => receipt.outcome.kind === kind);
  const [allowed, refused] = [only("allowed"), only("refused")];
  return {
    given: sumOf(allowed),
    denied: sumOf(refused),
    allowed: allowed.length,
    refused: refused.length,
    skipped: only("skipped").length,
  };
}

export interface RoleUsage {
  /** One for each of the twelve weeks. */
  readonly weeks: readonly Usage[];
  readonly total: Usage;
}

/** What a role has done since the slider's start. */
export function usageOf({ saved, receipts }: Shown, roleId: number): RoleUsage {
  const own = receipts.filter(
    (receipt) => receipt.roleId === roleId && weekOfReceipt(saved, receipt) !== null,
  );
  const weeks = Array.from({ length: LAST_WEEK }, (_, index) =>
    // What was tried by hand before the first week counts as part of it.
    sumUp(own.filter((receipt) => Math.max(1, weekOfReceipt(saved, receipt) ?? 0) === index + 1)),
  );
  return { weeks, total: sumUp(own) };
}

/**
 * Who has a row in the three months: whoever comes by themselves, or did when they began, and
 * whoever gave money away in them. Somebody who has left keeps theirs, because the money is gone.
 */
export function regularsOf(shown: Shown): readonly SavedRole[] {
  const { roles, beforePlay } = shown.saved;
  return (beforePlay?.roles ?? roles).flatMap((before) => {
    const role = roles.find((entry) => entry.id === before.id) ?? before;
    const isRegular = before.every !== null || role.every !== null;
    return isRegular || usageOf(shown, role.id).total.given !== null ? [role] : [];
  });
}

// A limit, cut into payments

/** A part of a limit, as large as one payment. */
export interface Piece {
  readonly amount: bigint;
  readonly isUsed: boolean;
  /** When it was used: "Mon", or "Week 2". Null for what is still there. */
  readonly label: string | null;
}

export interface LimitPicture {
  readonly allowance: Allowance;
  readonly pieces: readonly Piece[];
}

/** More than this would be too thin to read. */
const MOST_PIECES = 10;

export function shortTime(role: SavedRole, moment: bigint): string | null {
  const day = dayOf(moment);
  if (role.every === null || day === null) return null;
  return role.every === "day" ? (DAY_NAMES[day]?.slice(0, 3) ?? null) : `Week ${weekOf(moment)}`;
}

function amountOf({ action }: Receipt): bigint {
  return action !== null && "amount" in action ? action.amount : 0n;
}

/** The payments that used up this much of a limit, oldest first. Null when they do not add up. */
function paymentsOf(used: bigint, roleId: number, receipts: readonly Receipt[]): Receipt[] | null {
  const payments: Receipt[] = [];
  let rest = used;
  for (const receipt of receipts) {
    if (rest <= 0n) break;
    if (receipt.roleId !== roleId || receipt.outcome.kind !== "allowed") continue;
    const amount = amountOf(receipt);
    if (amount === 0n) continue;
    payments.unshift(receipt);
    rest -= amount;
  }
  return rest === 0n ? payments : null;
}

/** Null when what the role tries does not count against a limit. */
export function limitPictureOf(shown: Shown, role: SavedRole): LimitPicture | null {
  const { saved, slot, receipts } = shown;
  const { allowance, each } = mainLimitOf(shown, role, slot);
  if (allowance === null || each === null) return null;
  const { limit, left } = allowance;
  const used = limit - left;
  const payments = paymentsOf(used, role.id, receipts);
  const count = left / each;
  const isTooMany = BigInt(payments?.length ?? 1) + count > BigInt(MOST_PIECES);
  if (isTooMany || payments === null) {
    const blocks = [
      { amount: used, isUsed: true, label: null },
      { amount: left, isUsed: false, label: null },
    ];
    return { allowance, pieces: blocks.filter(({ amount }) => amount > 0n) };
  }
  const pieces: Piece[] = [
    ...payments.map((receipt) => ({
      amount: amountOf(receipt),
      isUsed: true,
      label: shortTime(role, receipt.slot - saved.start.slot),
    })),
    ...Array.from({ length: Number(count) }, () => ({ amount: each, isUsed: false, label: null })),
  ];
  const rest = left % each;
  if (rest > 0n) pieces.push({ amount: rest, isUsed: false, label: null });
  return { allowance, pieces };
}
