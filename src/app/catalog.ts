import { SLOTS_PER_UNIT } from "../chain/duration.ts";
import type { KeyKind } from "../swig/keys.ts";
import type { Permission, PermissionKind } from "../swig/permissions.ts";

export type PermissionGroup =
  "SOL" | "Tokens" | "Programs" | "Staking" | "Manage" | "Sub-accounts" | "Holds";

export interface PermissionInfo {
  readonly kind: PermissionKind;
  readonly group: PermissionGroup;
  readonly title: string;
  /** The program's own name for it. */
  readonly onChain: string;
  /** What it lets a role do, and the part people get wrong. */
  readonly about: string;
}

/** Every permission the mainnet program knows. */
export const CATALOG: readonly PermissionInfo[] = [
  {
    kind: "solRecurring",
    group: "SOL",
    title: "SOL allowance",
    onChain: "SolRecurringLimit",
    about:
      "A SOL budget that refills every window. Windows follow the chain's own calendar, so the first one can be shorter than you set.",
  },
  {
    kind: "solLimit",
    group: "SOL",
    title: "SOL budget",
    onChain: "SolLimit",
    about: "A fixed amount of SOL, spent once. It never refills.",
  },
  {
    kind: "solRecurringDestination",
    group: "SOL",
    title: "SOL allowance to one address",
    onChain: "SolRecurringDestinationLimit",
    about:
      "Refills every window, and only pays one address. Unlike other allowances, the window starts with the first payment.",
  },
  {
    kind: "solDestination",
    group: "SOL",
    title: "SOL budget to one address",
    onChain: "SolDestinationLimit",
    about: "A fixed amount that can only go to one address.",
  },
  {
    kind: "tokenRecurring",
    group: "Tokens",
    title: "Token allowance",
    onChain: "TokenRecurringLimit",
    about: "A budget in one token that refills every window. Other tokens stay off limits.",
  },
  {
    kind: "tokenLimit",
    group: "Tokens",
    title: "Token budget",
    onChain: "TokenLimit",
    about: "A fixed amount of one token, spent once.",
  },
  {
    kind: "tokenRecurringDestination",
    group: "Tokens",
    title: "Token allowance to one address",
    onChain: "TokenRecurringDestinationLimit",
    about:
      "The shape of a subscription: only one recipient, checked by their token account. Unlike other allowances, the window starts with the first payment.",
  },
  {
    kind: "tokenDestination",
    group: "Tokens",
    title: "Token budget to one address",
    onChain: "TokenDestinationLimit",
    about: "A fixed amount of one token that can only go to one recipient's token account.",
  },
  {
    kind: "programCurated",
    group: "Programs",
    title: "Trusted programs",
    onChain: "ProgramCurated",
    about:
      "System, Token, Token-2022 and Stake. Every spend goes through a program, so a budget does nothing until the role may also call one.",
  },
  {
    kind: "program",
    group: "Programs",
    title: "One program",
    onChain: "Program",
    about: "Lets the role call one program you name. Add it more than once for several programs.",
  },
  {
    kind: "programAll",
    group: "Programs",
    title: "Any program",
    onChain: "ProgramAll",
    about:
      "Lets the role call every program. The TypeScript SDK adds this for you when a new role has no program permission, which is easy to miss.",
  },
  {
    kind: "programScope",
    group: "Programs",
    title: "Limit on another account",
    onChain: "ProgramScope",
    about:
      "Caps how far this role can lower a number in another program's account. It only holds back the role that has it: a role that may call that program and has no such limit can move the number freely.",
  },
  {
    kind: "stakeRecurring",
    group: "Staking",
    title: "Staking allowance",
    onChain: "StakeRecurringLimit",
    about: "Caps staking per window. Staking and unstaking both count against it.",
  },
  {
    kind: "stakeLimit",
    group: "Staking",
    title: "Staking budget",
    onChain: "StakeLimit",
    about: "Caps staking once. Staking and unstaking both count against it.",
  },
  {
    kind: "stakeAll",
    group: "Staking",
    title: "Stake any amount",
    onChain: "StakeAll",
    about: "No cap on staking. Funding a stake still uses the role's SOL budget.",
  },
  {
    kind: "all",
    group: "Manage",
    title: "Everything",
    onChain: "All",
    about:
      "Spend, call and manage without limits. Two exceptions: placing holds and version 2 sub-accounts always need their own permission.",
  },
  {
    kind: "allButManageAuthority",
    group: "Manage",
    title: "Everything except roles",
    onChain: "AllButManageAuthority",
    about: "Spends and calls anything, but cannot add, change or remove roles.",
  },
  {
    kind: "manageAuthority",
    group: "Manage",
    title: "Manage roles",
    onChain: "ManageAuthority",
    about:
      "Adds, changes and removes roles, but cannot spend. It can grant a new role more than it has itself, so treat it like owner access.",
  },
  {
    kind: "replaceAuthority",
    group: "Manage",
    title: "Replace one key",
    onChain: "ReplaceAuthority",
    about: "Swaps the key of one role you name, for recovery. The role keeps its permissions.",
  },
  {
    kind: "closeSwig",
    group: "Manage",
    title: "Close the wallet",
    onChain: "CloseSwigAuthority",
    about:
      "Closes empty token accounts and the empty wallet, and picks who receives the freed rent.",
  },
  {
    kind: "subAccountV2Create",
    group: "Sub-accounts",
    title: "Create sub-accounts",
    onChain: "SubAccountV2Create",
    about: "Opens new sub-accounts. The creator automatically gets full control of each one.",
  },
  {
    kind: "subAccountV2All",
    group: "Sub-accounts",
    title: "Full control of a sub-account",
    onChain: "SubAccountV2All",
    about: "Spend, withdraw, pause and close, for one sub-account that already exists.",
  },
  {
    kind: "subAccountV2Sign",
    group: "Sub-accounts",
    title: "Spend from a sub-account",
    onChain: "SubAccountV2Sign",
    about: "Signs as one sub-account. There is no limit inside it: its balance is the limit.",
  },
  {
    kind: "subAccountV2Withdraw",
    group: "Sub-accounts",
    title: "Withdraw from a sub-account",
    onChain: "SubAccountV2Withdraw",
    about: "Moves funds from one sub-account back to the main wallet, and nowhere else.",
  },
  {
    kind: "subAccountV2Toggle",
    group: "Sub-accounts",
    title: "Pause a sub-account",
    onChain: "SubAccountV2Toggle",
    about: "An off switch for one sub-account.",
  },
  {
    kind: "subAccount",
    group: "Sub-accounts",
    title: "Own sub-account (version 1)",
    onChain: "SubAccount",
    about: "The older kind: one sub-account that belongs to this role alone.",
  },
  {
    kind: "manageLocks",
    group: "Holds",
    title: "Place holds",
    onChain: "ManageAuthorizationLocks",
    about:
      "Reserves funds for a while, like a card hold. Other roles cannot spend held funds, not even the owner.",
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
