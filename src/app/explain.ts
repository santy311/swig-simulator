import { describePace, describeSlots, nextEpochStart } from "../chain/duration.ts";
import type { Refusal } from "../chain/transactions.ts";
import type { Action } from "../swig/actions.ts";
import { SWIG_PROGRAM } from "../swig/addresses.ts";
import { SWIG_ERROR_NAMES } from "../swig/errorNames.ts";
import { availableAt, type GrantedPermission, type PermissionKind } from "../swig/permissions.ts";
import type { RoleView, WalletView } from "../swig/wallet.ts";
import { formatAsset, symbolOf } from "./format.ts";
import {
  allowanceOf,
  describeLimit,
  describeShare,
  formatIn,
  isUnlimited,
  limitsCharged,
  numberIn,
  spendOf,
  toSpendLimit,
} from "./limits.ts";
import { roleName, tokenOf, whom } from "./names.ts";
import type { SavedWallet } from "./saved.ts";
import { describePermission } from "./sentences.ts";

export interface Explanation {
  readonly reason: string;
  /** The same in a few words. Null when only the whole reason makes sense. */
  readonly brief: string | null;
  /** Slots until it is worth trying again. Null when waiting does not help. */
  readonly wait: bigint | null;
  /** Permissions that would have let the role do this, offered as one-click additions. */
  readonly fixes: readonly PermissionKind[];
  /** The error as the program reports it, for developers. */
  readonly technical: string;
}

type Reason = Omit<Explanation, "technical">;

/** A refusal that says it all, and that time will not change. */
function because(reason: string, fixes: readonly PermissionKind[] = []): Reason {
  return { reason, brief: null, wait: null, fixes };
}

export interface Attempted {
  readonly saved: SavedWallet;
  readonly view: WalletView;
  readonly slot: bigint;
  readonly roleId: number;
  readonly action: Action;
}

const PROGRAM_PERMISSIONS: readonly PermissionKind[] = [
  "all",
  "allButManageAuthority",
  "programAll",
  "programCurated",
  "program",
];

const MISSING_PERMISSION = 3006;
const LIMIT_USED_UP = 3011;
const DESTINATION_LIMITS = [3029, 3030, 3031, 3032];
const ACCOUNT_CHANGED = 43;

/** Refusals whose meaning does not depend on the role's limits. */
const REASONS: Readonly<Record<number, string>> = {
  12: "That role is not in your swig any more.",
  25: "A role with this key is already in your swig.",
  36: "This role may not open a version 1 sub-account.",
  38: "This sub-account is paused.",
  42: "The watched number does not line up with the account's data.",
  43: "The program changed more of the watched account than the number this limit covers.",
  44: "The first role cannot be changed this way.",
  48: "The token account still holds tokens. Send them out first.",
  49: "Your swig still holds SOL. Send everything except its rent minimum out first.",
  59: "The rent receiver can only be chosen once.",
  61: "Freed rent has to go to the receiver that was already chosen.",
  63: "This role may not open sub-accounts. Even a role that can do everything needs its own permission for that.",
  64: "This role has no permission for this sub-account. Even a role that can do everything needs one.",
  68: "This sub-account is paused.",
  70: "The new key is the same as the old one.",
  72: "Close every sub-account first.",
  74: "Pause the sub-account before closing it.",
  75: "Close this role's version 1 sub-account first.",
  77: "The transaction would have moved the signer's own funds, which the program never allows.",
  78: "That would leave nobody who can manage your swig.",
  82: "That hold is longer than this role may place.",
  84: "Your swig does not have that much left to hold.",
  85: "That is more than this role could still spend itself, so it cannot hold it either.",
  87: "Only the role that placed a hold can release it before it ends.",
  88: "Not possible while funds are on hold.",
  90: "A role cannot change how long its own holds may last.",
  1007: "A role needs at least one permission.",
  1010: "That sub-account does not exist yet. Add Trader first: it opens one.",
  1011: "The same permission is in the list twice. Remove one of them.",
  1015: "There are two limits of the same kind for the same recipient. Remove one of them.",
  1016: "There are two limits of the same kind for the same token. Remove one of them.",
  3010: "This role may not manage roles.",
  3012: "The first role can never be removed.",
  3013: "Only the first role can change itself.",
  3014: "The session has ended. Start a new one.",
  3021: "This session key was used before. Start a session with a new one.",
  3022: "That is longer than this role's sessions may last.",
  3035: "The approving program has to send Swig's own replacement proof, and this role's prefix does not allow it.",
};

function limitReason(attempted: Attempted, granted: GrantedPermission, amount: bigint): Reason {
  const { saved, slot } = attempted;
  const allowance = allowanceOf(saved, granted, slot);
  if (allowance === null) return because("A limit is used up.");
  const { limit, left, refill, window } = allowance;
  const rest = formatIn(allowance, left);
  const spend = toSpendLimit(granted.permission);
  const size =
    spend !== null ? describePermission(saved, granted.permission) : formatIn(allowance, limit);
  if (left === limit) {
    return {
      ...because(`The limit is ${size}.`),
      brief: `Its limit is ${describeLimit(allowance)}.`,
    };
  }
  const isEmpty = left === 0n;
  const isToOne = spend !== null && spend.family !== "stake" && spend.destination !== null;
  const since = isToOne ? ", counted from its first payment" : "";
  const when = refill === null ? "" : ` It refills in ${describeSlots(refill - slot)}${since}.`;
  return {
    reason: `${isEmpty ? "Nothing is" : `Only ${rest} is`} left of ${size}.${when}`,
    brief: `${isEmpty ? "Nothing" : `Only ${numberIn(allowance, left)}`} left of the ${formatIn(allowance, limit)} you allow ${window === null ? "in total" : describePace(window)}.`,
    wait: refill === null || amount > limit ? null : refill - slot,
    fixes: [],
  };
}

/** The limit that stopped the action: the tightest one it is charged against. */
function tightestLimit(attempted: Attempted, role: RoleView, amount: bigint): Reason | null {
  let tightest: { granted: GrantedPermission; available: bigint } | null = null;
  for (const granted of limitsCharged(role, attempted.action)) {
    const available = availableAt(granted, attempted.slot);
    if (available === null || available >= amount) continue;
    if (tightest === null || available < tightest.available) tightest = { granted, available };
  }
  return tightest === null ? null : limitReason(attempted, tightest.granted, amount);
}

function amountOf(action: Action): bigint {
  return "amount" in action ? action.amount : 0n;
}

/** The Stake program asks for this much on top of the rent of the stake. */
const LEAST_STAKE = 1_000_000_000n;

function balanceProblem({ view, action }: Attempted): Reason | null {
  if (action.kind === "drawFromVault") {
    const held = view.vault?.lamports ?? 0n;
    return action.amount > held
      ? because(`The vault only holds ${formatAsset(held, null)}.`)
      : null;
  }
  if (action.kind === "sendFromSubAccount" || action.kind === "withdrawFromSubAccount") {
    const { version, id } = action.from;
    const sub = view.subAccounts.find((entry) => entry.version === version && entry.id === id);
    const held = sub?.lamports ?? 0n;
    // A sub-account has to keep its rent minimum too, so nearly everything can already be too much.
    if (action.amount + view.reserve <= held) return null;
    const amount = formatAsset(held, null);
    return {
      ...because(`This sub-account only holds ${amount}, including its rent minimum.`),
      brief: action.amount > held ? `The sub-account only has ${amount}.` : null,
    };
  }
  if (action.kind === "closeTokenAccount") {
    const held = view.tokens.find((entry) => entry.token.mint === action.token.mint)?.amount;
    if (held == null) return because("This account is already closed.");
    return held > 0n
      ? because(`The account still holds ${formatAsset(held, action.token)}.`)
      : null;
  }
  const spend = spendOf(action);
  if (spend === null) return null;
  const { token, amount } = spend;
  if (token === null) {
    const spendable = view.lamports > view.reserve ? view.lamports - view.reserve : 0n;
    if (amount > spendable) {
      const held = formatAsset(view.lamports, null);
      return {
        ...because(
          `Your swig can only spend ${formatAsset(spendable, null)}. The rest is its rent minimum.`,
        ),
        brief: amount > view.lamports ? `Your swig only has ${held}.` : null,
      };
    }
    return action.kind === "stake" && amount <= LEAST_STAKE
      ? because("A stake needs more than 1 SOL.")
      : null;
  }
  const held = view.tokens.find((entry) => entry.token.mint === token.mint)?.amount ?? 0n;
  if (amount <= held) return null;
  return because(
    held === 0n
      ? `Your swig has no ${symbolOf(token)} left.`
      : `Your swig only holds ${formatAsset(held, token)}.`,
  );
}

function stakeProblem({ view, slot, action }: Attempted): Reason | null {
  if (action.kind !== "withdrawStake") return null;
  const stake = view.stakes.find((entry) => entry.index === action.index);
  if (stake?.state === "staked") return because("This SOL is still staked. Unstake it first.");
  if (stake?.state === "unstaking") {
    const wait = nextEpochStart(slot) - slot;
    const reason = `Unstaked SOL unlocks when the next epoch starts, in ${describeSlots(wait)}.`;
    return { ...because(reason), wait };
  }
  const held = stake?.lamports ?? 0n;
  return action.amount > held ? because(`This stake only holds ${formatAsset(held, null)}.`) : null;
}

function missingPermission(attempted: Attempted, role: RoleView): Reason {
  const { saved, action } = attempted;
  const name = roleName(saved, role.id);
  const kinds = new Set(role.permissions.map(({ permission }) => permission.kind));
  const families = new Set(
    role.permissions.map(({ permission }) => toSpendLimit(permission)?.family),
  );
  const canCallPrograms = PROGRAM_PERMISSIONS.some((kind) => kinds.has(kind));
  const callProblem = canCallPrograms
    ? ""
    : " It also may not call any program, and every spend goes through one.";
  const callFix: PermissionKind[] = canCallPrograms ? [] : ["programCurated"];
  const hasLimitFor = (family: "sol" | "token", mint: string | null) =>
    role.permissions.some(({ permission }) => {
      const limit = toSpendLimit(permission);
      return limit?.family === family && (limit.family !== "token" || limit.mint === mint);
    });
  const isOtherRecipient = canCallPrograms && limitsCharged(role, action).length === 0;

  switch (action.kind) {
    case "sendSol":
      if (!hasLimitFor("sol", null)) {
        return because(`${name} has no permission to spend SOL.${callProblem}`, [
          "solRecurring",
          ...callFix,
        ]);
      }
      if (isOtherRecipient) return because(wrongRecipient(attempted, role));
      break;
    case "sendToken":
      if (!hasLimitFor("token", action.token.mint)) {
        return because(`${name} has no permission to spend ${action.token.symbol}.${callProblem}`, [
          "tokenRecurring",
          ...callFix,
        ]);
      }
      if (isOtherRecipient) return because(wrongRecipient(attempted, role));
      break;
    case "stake":
    case "unstake":
    case "withdrawStake": {
      const fixes: PermissionKind[] = [];
      if (!families.has("stake") && !kinds.has("stakeAll")) fixes.push("stakeRecurring");
      if (action.kind === "stake" && !families.has("sol")) fixes.push("solRecurring");
      if (fixes.length > 0) {
        return because(
          `${name} needs a staking permission${action.kind === "stake" ? ", and a SOL budget to fund the stake" : ""}.${callProblem}`,
          [...fixes, ...callFix],
        );
      }
      break;
    }
    case "lock":
      return because(
        `${name} may not place holds. Even a role that can do everything needs its own permission for that.`,
        ["manageLocks"],
      );
    case "replaceKey":
      return because(`${name} may not replace this role's key.`, ["replaceAuthority"]);
    case "closeTokenAccount":
    case "setRentClaimer":
    case "closeWallet":
      return because(`${name} may not close anything in your swig.`, ["closeSwig"]);
    default:
      break;
  }
  if (!canCallPrograms) {
    return because(
      `${name} has a budget but may not call any program, and every spend goes through one.`,
      ["programCurated"],
    );
  }
  if (action.kind === "memo") {
    return because(`${name} may not call the Memo program.`, ["program"]);
  }
  return because(`${name} may not do this.`, []);
}

function wrongRecipient(attempted: Attempted, role: RoleView): string {
  const { saved, action } = attempted;
  const mint = action.kind === "sendToken" ? action.token.mint : null;
  const allowed = role.permissions
    .map(({ permission }) => permission)
    .filter((permission) => {
      const limit = toSpendLimit(permission);
      if (limit === null || limit.family === "stake" || limit.destination === null) return false;
      return limit.family === "token" ? limit.mint === mint : mint === null;
    });
  const list = allowed.map((permission) => describePermission(saved, permission)).join(", or ");
  return `${roleName(saved, role.id)} may only send ${list}.`;
}

function heldFunds({ saved, view, slot, roleId }: Attempted): Reason {
  const holds = view.locks.filter(
    (lock) => lock.roleId !== roleId && lock.amount > 0n && lock.expiresAt > slot,
  );
  const list = holds.map((lock) => {
    const token = lock.mint === null ? null : tokenOf(saved, lock.mint);
    return `${formatAsset(lock.amount, token)} is held by ${whom(saved, lock.roleId)} for another ${describeSlots(lock.expiresAt - slot)}`;
  });
  const waits = holds.map((lock) => Number(lock.expiresAt - slot));
  return {
    reason: `That would spend funds on hold: ${list.join(", ")}.`,
    brief: "That money is on hold.",
    wait: waits.length === 0 ? null : BigInt(Math.min(...waits)),
    fixes: [],
  };
}

function technicalName(refusal: Refusal): string {
  if (refusal.kind === "runtime") return refusal.name;
  if (refusal.programId !== SWIG_PROGRAM.toBase58()) {
    return `error ${refusal.code} from program ${refusal.programId}`;
  }
  return `${SWIG_ERROR_NAMES[refusal.code] ?? "Unknown error"} (${refusal.code})`;
}

function reasonFor(attempted: Attempted, refusal: Refusal): Reason {
  const role = attempted.view.roles.find((entry) => entry.id === attempted.roleId);
  if (role === undefined) return because("This role no longer exists.");
  const amount = amountOf(attempted.action);

  if (refusal.kind === "program" && refusal.programId === SWIG_PROGRAM.toBase58()) {
    const { code } = refusal;
    if (code === MISSING_PERMISSION) return missingPermission(attempted, role);
    if (code === 89) return heldFunds(attempted);
    if (code === ACCOUNT_CHANGED && attempted.action.kind === "withdrawStake") {
      return because(
        "Taking everything out closes the stake, and only a role that may stake any amount can do that. Leave a little behind instead.",
        ["stakeAll"],
      );
    }
    if (code === LIMIT_USED_UP || DESTINATION_LIMITS.includes(code)) {
      const limit = tightestLimit(attempted, role, amount);
      if (limit !== null) return limit;
      if (code !== LIMIT_USED_UP) return because(wrongRecipient(attempted, role));
    }
    const reason = REASONS[code];
    if (reason !== undefined) {
      return because(
        reason,
        code === 63 ? ["subAccountV2Create"] : code === 36 ? ["subAccount"] : [],
      );
    }
  }
  // The program reports a used-up window and an empty wallet with the same runtime error.
  return (
    stakeProblem(attempted) ??
    tightestLimit(attempted, role, amount) ??
    balanceProblem(attempted) ??
    because("The program refused this.")
  );
}

export function explain(attempted: Attempted, refusal: Refusal): Explanation {
  return { ...reasonFor(attempted, refusal), technical: technicalName(refusal) };
}

/** For an action the program allows: what it leaves of the role's limits. */
export function describeLeftovers(attempted: Attempted): string | null {
  const { saved, view, slot, roleId, action } = attempted;
  const role = view.roles.find((entry) => entry.id === roleId);
  if (role === undefined) return null;
  const amount = amountOf(action);
  const charged = limitsCharged(role, action);
  if (action.kind === "drawFromVault" && charged.length === 0 && !isUnlimited(role)) {
    return "Nothing caps this. The role may call the vault's program and has no limit on the vault.";
  }
  const parts = charged.flatMap((granted) => {
    const allowance = allowanceOf(saved, granted, slot);
    if (allowance === null || allowance.left < amount) return [];
    return [`${numberIn(allowance, allowance.left - amount)} of its ${describeShare(allowance)}`];
  });
  return parts.length === 0 ? null : `That leaves ${parts.join(" and ")}.`;
}
