import { SLOTS_PER_UNIT } from "../chain/duration.ts";
import type { KeyKind } from "../swig/keys.ts";
import type { Permission, PermissionKind } from "../swig/permissions.ts";

export type PermissionGroup =
  "SOL" | "Tokens" | "Programs" | "Staking" | "Whole swig" | "Sub-accounts" | "Money on hold";

export interface PermissionInfo {
  readonly kind: PermissionKind;
  readonly group: PermissionGroup;
  readonly title: string;
  /** The program's own name for it. */
  readonly onChain: string;
  /** What it lets a role do, in one line. */
  readonly about: string;
  /** The part people get wrong. */
  readonly detail: string | null;
}

/** Every permission the mainnet program knows. */
export const CATALOG: readonly PermissionInfo[] = [
  {
    kind: "solRecurring",
    group: "SOL",
    title: "SOL allowance",
    onChain: "SolRecurringLimit",
    about: "Spend SOL up to a limit that refills.",
    detail:
      "The windows follow the chain's own calendar, so the first one can be shorter than you set.",
  },
  {
    kind: "solLimit",
    group: "SOL",
    title: "SOL budget",
    onChain: "SolLimit",
    about: "Spend SOL up to a limit that never refills.",
    detail: null,
  },
  {
    kind: "solRecurringDestination",
    group: "SOL",
    title: "SOL allowance to one address",
    onChain: "SolRecurringDestinationLimit",
    about: "The same, but only one address is ever paid.",
    detail: "Unlike other allowances, the window starts with the first payment.",
  },
  {
    kind: "solDestination",
    group: "SOL",
    title: "SOL budget to one address",
    onChain: "SolDestinationLimit",
    about: "Never refills, and only one address is ever paid.",
    detail: null,
  },
  {
    kind: "tokenRecurring",
    group: "Tokens",
    title: "Token allowance",
    onChain: "TokenRecurringLimit",
    about: "Spend one token up to a limit that refills.",
    detail: "Other tokens stay off limits.",
  },
  {
    kind: "tokenLimit",
    group: "Tokens",
    title: "Token budget",
    onChain: "TokenLimit",
    about: "Spend one token up to a limit that never refills.",
    detail: null,
  },
  {
    kind: "tokenRecurringDestination",
    group: "Tokens",
    title: "Token allowance to one address",
    onChain: "TokenRecurringDestinationLimit",
    about: "Like a subscription: only one address is ever paid.",
    detail:
      "The recipient is checked by their token account. Unlike other allowances, the window starts with the first payment.",
  },
  {
    kind: "tokenDestination",
    group: "Tokens",
    title: "Token budget to one address",
    onChain: "TokenDestinationLimit",
    about: "Never refills, and only one address is ever paid.",
    detail: "The recipient is checked by their token account.",
  },
  {
    kind: "programCurated",
    group: "Programs",
    title: "Basic programs",
    onChain: "ProgramCurated",
    about: "Call System, Token, Token-2022 and Stake.",
    detail:
      "Every spend goes through a program, so a budget does nothing until the role may also call one.",
  },
  {
    kind: "program",
    group: "Programs",
    title: "One program",
    onChain: "Program",
    about: "Call one program that you name.",
    detail: "Add it more than once for several programs.",
  },
  {
    kind: "programAll",
    group: "Programs",
    title: "Any program",
    onChain: "ProgramAll",
    about: "Call every program there is.",
    detail:
      "The TypeScript SDK adds this for you when a new role has no program permission, which is easy to miss.",
  },
  {
    kind: "programScope",
    group: "Programs",
    title: "Limit on another account",
    onChain: "ProgramScope",
    about: "Limit what it takes out of another program.",
    detail:
      "It caps how far this role can lower a number in another program's account. It only holds back the role that has it: a role that may call that program and has no such limit can move the number freely.",
  },
  {
    kind: "stakeRecurring",
    group: "Staking",
    title: "Staking allowance",
    onChain: "StakeRecurringLimit",
    about: "Stake up to a limit that refills.",
    detail: "Staking and unstaking both count against it.",
  },
  {
    kind: "stakeLimit",
    group: "Staking",
    title: "Staking budget",
    onChain: "StakeLimit",
    about: "Stake up to a limit that never refills.",
    detail: "Staking and unstaking both count against it.",
  },
  {
    kind: "stakeAll",
    group: "Staking",
    title: "Stake any amount",
    onChain: "StakeAll",
    about: "Stake without a limit.",
    detail: "Funding a stake still uses the role's SOL budget.",
  },
  {
    kind: "all",
    group: "Whole swig",
    title: "Everything",
    onChain: "All",
    about: "Spend, call and manage without limits.",
    detail:
      "Two exceptions: placing holds and version 2 sub-accounts always need their own permission.",
  },
  {
    kind: "allButManageAuthority",
    group: "Whole swig",
    title: "Everything except roles",
    onChain: "AllButManageAuthority",
    about: "Spend and call anything, but let nobody in.",
    detail: "It cannot add, change or remove roles.",
  },
  {
    kind: "manageAuthority",
    group: "Whole swig",
    title: "Manage roles",
    onChain: "ManageAuthority",
    about: "Let others in and out, but not spend.",
    detail: "It can grant a new role more than it has itself, so treat it like owner access.",
  },
  {
    kind: "replaceAuthority",
    group: "Whole swig",
    title: "Replace one key",
    onChain: "ReplaceAuthority",
    about: "Replace a lost key with a new one.",
    detail: "It is for one role that you name, and that role keeps its permissions.",
  },
  {
    kind: "closeSwig",
    group: "Whole swig",
    title: "Close the swig",
    onChain: "CloseSwigAuthority",
    about: "Close your swig once it is empty.",
    detail: "It also closes empty token accounts, and picks who receives the freed rent.",
  },
  {
    kind: "subAccountV2Create",
    group: "Sub-accounts",
    title: "Create sub-accounts",
    onChain: "SubAccountV2Create",
    about: "Open new sub-accounts.",
    detail: "The creator automatically gets full control of each one.",
  },
  {
    kind: "subAccountV2All",
    group: "Sub-accounts",
    title: "Full control of a sub-account",
    onChain: "SubAccountV2All",
    about: "Spend, withdraw, pause and close it.",
    detail: "It is for one sub-account that already exists.",
  },
  {
    kind: "subAccountV2Sign",
    group: "Sub-accounts",
    title: "Spend from a sub-account",
    onChain: "SubAccountV2Sign",
    about: "Spend whatever one sub-account holds.",
    detail: "There is no limit inside it: its balance is the limit.",
  },
  {
    kind: "subAccountV2Withdraw",
    group: "Sub-accounts",
    title: "Withdraw from a sub-account",
    onChain: "SubAccountV2Withdraw",
    about: "Move its money back to your swig.",
    detail: "From one sub-account, and nowhere else.",
  },
  {
    kind: "subAccountV2Toggle",
    group: "Sub-accounts",
    title: "Pause a sub-account",
    onChain: "SubAccountV2Toggle",
    about: "Turn one sub-account off and on again.",
    detail: null,
  },
  {
    kind: "subAccount",
    group: "Sub-accounts",
    title: "Own sub-account (version 1)",
    onChain: "SubAccount",
    about: "One sub-account for this role alone.",
    detail: "This is the older kind.",
  },
  {
    kind: "manageLocks",
    group: "Money on hold",
    title: "Place holds",
    onChain: "ManageAuthorizationLocks",
    about: "Set money aside, like a hotel does.",
    detail: "Other roles cannot spend what is on hold, not even the owner.",
  },
];

const BY_KIND = new Map(CATALOG.map((info) => [info.kind, info]));

export function infoOf(kind: PermissionKind): PermissionInfo {
  const info = BY_KIND.get(kind);
  if (info === undefined) throw new Error(`No catalog entry for ${kind}`);
  return info;
}

export interface KeyInfo {
  readonly kind: KeyKind;
  readonly title: string;
}

export const KEYS: readonly KeyInfo[] = [
  { kind: "solana", title: "a Solana key" },
  { kind: "ethereum", title: "an Ethereum key" },
  { kind: "passkey", title: "a passkey" },
  { kind: "program", title: "another program" },
];

export function keyInfoOf(kind: KeyKind): KeyInfo {
  const info = KEYS.find((entry) => entry.kind === kind);
  if (info === undefined) throw new Error(`No key entry for ${kind}`);
  return info;
}

export const PROGRAMS = [
  { name: "Memo", address: "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr" },
  { name: "System", address: "11111111111111111111111111111111" },
  { name: "Token", address: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" },
  { name: "Token-2022", address: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb" },
  { name: "Stake", address: "Stake11111111111111111111111111111111111111" },
  { name: "Jupiter", address: "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4" },
] as const;

const SOL = 1_000_000_000n;

export interface PermissionDefaults {
  readonly recipient: string;
  readonly token: { readonly mint: string; readonly decimals: number };
  /** The recipient's account for that token. */
  readonly recipientTokenAccount: string;
  readonly otherRoleId: number;
  readonly subAccountId: number;
  readonly vault: string;
}

/** A sensible starting point for a permission that was just dropped on a role. */
export function defaultPermission(kind: PermissionKind, defaults: PermissionDefaults): Permission {
  const day = SLOTS_PER_UNIT.days;
  const { mint } = defaults.token;
  const tokens = 50n * 10n ** BigInt(defaults.token.decimals);
  switch (kind) {
    case "solLimit":
    case "stakeLimit":
      return { kind, amount: SOL };
    case "solRecurring":
    case "stakeRecurring":
      return { kind, amount: SOL, window: day };
    case "solDestination":
      return { kind, destination: defaults.recipient, amount: SOL };
    case "solRecurringDestination":
      return { kind, destination: defaults.recipient, amount: SOL, window: day };
    case "tokenLimit":
      return { kind, mint, amount: tokens };
    case "tokenRecurring":
      return { kind, mint, amount: tokens, window: day };
    case "tokenDestination":
      return { kind, mint, destination: defaults.recipientTokenAccount, amount: tokens };
    case "tokenRecurringDestination":
      return {
        kind,
        mint,
        destination: defaults.recipientTokenAccount,
        amount: tokens,
        window: day,
      };
    case "program":
      return { kind, programId: PROGRAMS[0].address };
    case "programScope":
      return {
        kind,
        programId: PROGRAMS[1].address,
        target: defaults.vault,
        balance: { kind: "sol" },
        limit: { kind: "recurring", amount: SOL, window: day },
      };
    case "replaceAuthority":
      return { kind, roleId: defaults.otherRoleId };
    case "manageLocks":
      return { kind, maxSlots: day };
    case "subAccountV2All":
    case "subAccountV2Sign":
    case "subAccountV2Withdraw":
    case "subAccountV2Toggle":
      return { kind, subAccountId: defaults.subAccountId };
    case "all":
    case "allButManageAuthority":
    case "manageAuthority":
    case "closeSwig":
    case "stakeAll":
    case "programAll":
    case "programCurated":
    case "subAccount":
    case "subAccountV2Create":
      return { kind };
  }
}
