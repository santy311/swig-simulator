import { PublicKey } from "@solana/web3.js";
import { describePace, describeWindow } from "../chain/duration.ts";
import type { Action } from "../swig/actions.ts";
import {
  availableAt,
  type GrantedPermission,
  limitOf,
  type Permission,
  refillsAt,
} from "../swig/permissions.ts";
import { type RoleView, type Token, tokenAccountOf } from "../swig/wallet.ts";
import { decimalsOf, formatAmount, formatAsset } from "./format.ts";
import { tokenOf } from "./names.ts";
import type { SavedWallet } from "./saved.ts";

/**
 * Spend limits come in families: the same sentence with or without a window and a recipient. The
 * program stores each combination as its own permission type, so switching one part of the sentence
 * switches the type.
 */
export type SpendLimit =
  | {
      readonly family: "sol";
      readonly amount: bigint;
      readonly window: bigint | null;
      readonly destination: string | null;
    }
  | {
      readonly family: "token";
      readonly mint: string;
      readonly amount: bigint;
      readonly window: bigint | null;
      readonly destination: string | null;
    }
  | { readonly family: "stake"; readonly amount: bigint; readonly window: bigint | null };

export function toSpendLimit(permission: Permission): SpendLimit | null {
  switch (permission.kind) {
    case "solLimit":
      return { family: "sol", amount: permission.amount, window: null, destination: null };
    case "solRecurring":
      return { ...permission, family: "sol", destination: null };
    case "solDestination":
      return { ...permission, family: "sol", window: null };
    case "solRecurringDestination":
      return { ...permission, family: "sol" };
    case "tokenLimit":
      return { ...permission, family: "token", window: null, destination: null };
    case "tokenRecurring":
      return { ...permission, family: "token", destination: null };
    case "tokenDestination":
      return { ...permission, family: "token", window: null };
    case "tokenRecurringDestination":
      return { ...permission, family: "token" };
    case "stakeLimit":
      return { family: "stake", amount: permission.amount, window: null };
    case "stakeRecurring":
      return { family: "stake", amount: permission.amount, window: permission.window };
    default:
      return null;
  }
}

export function fromSpendLimit(limit: SpendLimit): Permission {
  const { amount, window } = limit;
  switch (limit.family) {
    case "sol": {
      const { destination } = limit;
      if (destination === null) {
        return window === null
          ? { kind: "solLimit", amount }
          : { kind: "solRecurring", amount, window };
      }
      return window === null
        ? { kind: "solDestination", destination, amount }
        : { kind: "solRecurringDestination", destination, amount, window };
    }
    case "token": {
      const { mint, destination } = limit;
      if (destination === null) {
        return window === null
          ? { kind: "tokenLimit", mint, amount }
          : { kind: "tokenRecurring", mint, amount, window };
      }
      return window === null
        ? { kind: "tokenDestination", mint, destination, amount }
        : { kind: "tokenRecurringDestination", mint, destination, amount, window };
    }
    case "stake":
      return window === null
        ? { kind: "stakeLimit", amount }
        : { kind: "stakeRecurring", amount, window };
  }
}

/** Any limit at one moment, whatever it counts. */
export interface Allowance {
  readonly limit: bigint;
  readonly left: bigint;
  /** Null for a budget that never refills. */
  readonly window: bigint | null;
  /** The first slot at which it is full again. Null while it is full, or if it never refills. */
  readonly refill: bigint | null;
  /** Null for SOL. A number in another program's account has no unit. */
  readonly unit: { readonly token: Token | null } | null;
}

function windowOf(permission: Permission): bigint | null {
  if (permission.kind === "programScope") {
    return permission.limit.kind === "recurring" ? permission.limit.window : null;
  }
  return "window" in permission ? permission.window : null;
}

/** Null for a permission that is not a limit. */
export function allowanceOf(
  saved: SavedWallet,
  granted: GrantedPermission,
  slot: bigint,
): Allowance | null {
  const { permission } = granted;
  const limit = limitOf(permission);
  const left = availableAt(granted, slot);
  if (limit === null || left === null) return null;
  const isRawNumber = permission.kind === "programScope" && permission.balance.kind === "bytes";
  const token = "mint" in permission ? tokenOf(saved, permission.mint) : null;
  return {
    limit,
    left,
    window: windowOf(permission),
    refill: refillsAt(granted, slot),
    unit: isRawNumber ? null : { token },
  };
}

export function formatIn({ unit }: Allowance, amount: bigint): string {
  return unit === null ? formatAmount(amount, 0) : formatAsset(amount, unit.token);
}

/** The same without "USDC" behind it. */
export function numberIn({ unit }: Allowance, amount: bigint): string {
  return formatAmount(amount, unit === null ? 0 : decimalsOf(unit.token));
}

/** "30 USDC a week", or "95 SOL in total". */
export function describeLimit(allowance: Allowance): string {
  const { limit, window } = allowance;
  return `${formatIn(allowance, limit)} ${window === null ? "in total" : describePace(window)}`;
}

/** "30 USDC for the week": the same, once a part of it is gone. */
export function describeShare(allowance: Allowance): string {
  const { limit, window } = allowance;
  const size = formatIn(allowance, limit);
  if (window === null) return size;
  const length = describeWindow(window);
  return `${size} for ${/^\d/.test(length) ? "these" : "the"} ${length}`;
}

/** What an action takes out of the wallet, or null when it moves nothing. Null token means SOL. */
export interface Spend {
  readonly token: Token | null;
  readonly amount: bigint;
}

export function spendOf(action: Action): Spend | null {
  switch (action.kind) {
    case "sendSol":
    case "stake":
      return { token: null, amount: action.amount };
    case "sendToken":
      return { token: action.token, amount: action.amount };
    default:
      return null;
  }
}

/** What an action gives away, from the wallet or from another place that the role may use. */
export function givenBy(action: Action): Spend | null {
  if (action.kind === "drawFromVault" || action.kind === "sendFromSubAccount") {
    return { token: null, amount: action.amount };
  }
  return spendOf(action);
}

/** Every key a role can hold instead of a limit: these skip all of its limits. */
export function isUnlimited(role: RoleView): boolean {
  return role.permissions.some(
    ({ permission }) => permission.kind === "all" || permission.kind === "allButManageAuthority",
  );
}

/** Who may let others in, change them or remove them. */
export function mayManage(role: RoleView): boolean {
  return role.permissions.some(
    ({ permission }) => permission.kind === "all" || permission.kind === "manageAuthority",
  );
}

/**
 * The limits an action is charged against. A one-time and a recurring limit for the same thing are
 * both charged, and once a role has any SOL limit to one address, every SOL transfer needs one.
 */
export function limitsCharged(role: RoleView, action: Action): GrantedPermission[] {
  if (isUnlimited(role)) return [];
  const matching = (test: (limit: SpendLimit) => boolean) =>
    role.permissions.filter(({ permission }) => {
      const limit = toSpendLimit(permission);
      return limit !== null && test(limit);
    });
  switch (action.kind) {
    case "sendSol":
      return matching(
        (limit) =>
          limit.family === "sol" && (limit.destination === null || limit.destination === action.to),
      );
    case "sendToken": {
      const { token, to } = action;
      const account = tokenAccountOf(new PublicKey(to), token).toBase58();
      return matching(
        (limit) =>
          limit.family === "token" &&
          limit.mint === token.mint &&
          (limit.destination === null || limit.destination === account),
      );
    }
    case "stake":
      return matching(
        (limit) =>
          limit.family === "stake" || (limit.family === "sol" && limit.destination === null),
      );
    case "unstake":
    case "withdrawStake":
      return matching((limit) => limit.family === "stake");
    case "drawFromVault":
      return role.permissions.filter(({ permission }) => permission.kind === "programScope");
    default:
      return [];
  }
}
