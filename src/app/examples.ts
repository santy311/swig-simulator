import { SLOTS_PER_MONTH, SLOTS_PER_UNIT } from "../chain/duration.ts";
import type { KeyKind } from "../swig/keys.ts";
import type { Permission } from "../swig/permissions.ts";
import type { TryForm } from "./composer.ts";
import type { Habit } from "./saved.ts";
import { USDC } from "./tokens.ts";

export type AppId =
  | "grow"
  | "arcade"
  | "own"
  | "agent"
  | "shop"
  | "phone"
  | "staker"
  | "desk"
  | "trader"
  | "keeper"
  | "accountant"
  | "admin"
  | "recovery";

/** Addresses only exist once somebody asks, so what they ask for is written against these. */
export interface ExampleAddresses {
  /** Where the money it takes goes. */
  readonly own: string;
  /** Its USDC account. */
  readonly ownUsdc: string;
  readonly vault: string;
  /** Somebody who can already use the swig, or the owner. */
  readonly otherRoleId: number;
}

/** Somebody who asks for a role: what they ask for, and what they will then try to do. */
export interface AppExample {
  readonly id: AppId;
  readonly name: string;
  readonly about: string;
  /** What taking money is called here: "invest 25 USDC". */
  readonly takes: string;
  readonly keyKind: KeyKind;
  readonly sessionSlots: bigint | null;
  readonly permissions: (addresses: ExampleAddresses) => readonly Permission[];
  /** Its own address is the recipient unless this says otherwise. */
  readonly form: (addresses: ExampleAddresses) => Partial<TryForm>;
  readonly every: Habit["every"];
  /** Starts with a sub-account of its own, with 10 SOL in it. */
  readonly hasSubAccount: boolean;
  /** The first ones to meet. The others are behind "More apps". */
  readonly isFirst: boolean;
}

const SOL = 1_000_000_000n;
const DOLLAR = 1_000_000n;
const { hours: HOUR, days: DAY, weeks: WEEK } = SLOTS_PER_UNIT;

const USUAL = {
  takes: "take",
  keyKind: "solana",
  sessionSlots: null,
  every: "week",
  hasSubAccount: false,
  isFirst: false,
} as const;

/** A limit says how much. Without this one a role could not call the token program at all. */
const TRUSTED_PROGRAMS: Permission = { kind: "programCurated" };

function usdcEvery(window: bigint, dollars: bigint): Permission {
  return { kind: "tokenRecurring", mint: USDC.mint, amount: dollars * DOLLAR, window };
}

/** What Grow can invest every month, in USDC. */
export const INVESTMENTS: readonly number[] = [
  10, 25, 50, 75, 100, 150, 200, 250, 300, 400, 500, 750, 1_000,
];
/** Until another one is picked. */
export const FIRST_INVESTMENT = 100;

export const APPS: readonly AppExample[] = [
  {
    ...USUAL,
    id: "grow",
    name: "Grow",
    about: "Invests for you every month",
    takes: "invest",
    permissions: () => [usdcEvery(SLOTS_PER_MONTH, BigInt(FIRST_INVESTMENT)), TRUSTED_PROGRAMS],
    form: () => ({ asset: USDC.mint, amount: String(FIRST_INVESTMENT) }),
    every: "month",
    isFirst: true,
  },
  {
    ...USUAL,
    id: "arcade",
    name: "Arcade",
    about: "Tries to take too much",
    takes: "charge",
    permissions: () => [usdcEvery(SLOTS_PER_MONTH, 50n), TRUSTED_PROGRAMS],
    form: () => ({ asset: USDC.mint, amount: "20" }),
    isFirst: true,
  },
  {
    ...USUAL,
    id: "agent",
    name: "Agent",
    about: "An AI with a small daily budget",
    takes: "spend",
    permissions: () => [
      { kind: "solRecurring", amount: SOL, window: DAY },
      usdcEvery(DAY, 50n),
      TRUSTED_PROGRAMS,
    ],
    form: () => ({ asset: null, amount: "0.6" }),
    isFirst: true,
  },
  {
    ...USUAL,
    id: "shop",
    name: "Shop",
    about: "Your daily coffee",
    takes: "collect",
    permissions: ({ ownUsdc }) => [
      {
        kind: "tokenRecurringDestination",
        mint: USDC.mint,
        destination: ownUsdc,
        amount: 30n * DOLLAR,
        window: WEEK,
      },
      TRUSTED_PROGRAMS,
    ],
    // Seven coffees are 35 USDC, so the last one of each week does not fit.
    form: () => ({ asset: USDC.mint, amount: "5" }),
    every: "day",
    isFirst: true,
  },
  {
    ...USUAL,
    id: "phone",
    name: "Phone",
    about: "Approve once, pay for an hour",
    keyKind: "passkey",
    sessionSlots: 24n * HOUR,
    permissions: () => [{ kind: "solRecurring", amount: 2n * SOL, window: DAY }, TRUSTED_PROGRAMS],
    form: () => ({ asset: null, amount: "0.5", recipient: "Bob" }),
    every: null,
  },
  {
    ...USUAL,
    id: "staker",
    name: "Staking bot",
    about: "Stakes your SOL, up to a limit",
    permissions: () => [
      // A stake is paid from the SOL allowance, and counts against the staking one too.
      { kind: "solRecurring", amount: 5n * SOL, window: SLOTS_PER_MONTH },
      { kind: "stakeRecurring", amount: 5n * SOL, window: SLOTS_PER_MONTH },
      TRUSTED_PROGRAMS,
    ],
    form: () => ({ kind: "stake", amount: "2" }),
  },
  {
    ...USUAL,
    id: "desk",
    name: "Card desk",
    about: "Holds money, like a hotel does",
    permissions: () => [
      { kind: "manageLocks", maxSlots: 7n * DAY },
      { kind: "solLimit", amount: 95n * SOL },
      TRUSTED_PROGRAMS,
    ],
    form: () => ({ kind: "lock", asset: null, amount: "30", duration: 3n * DAY }),
  },
  {
    ...USUAL,
    id: "trader",
    name: "Trader",
    about: "Works from a sub-account with 10 SOL",
    permissions: () => [{ kind: "subAccountV2Create" }],
    form: () => ({ kind: "sendFromSubAccount", amount: "3" }),
    hasSubAccount: true,
  },
  {
    ...USUAL,
    id: "keeper",
    name: "Vault keeper",
    about: "Draws from another program",
    permissions: ({ vault }) => [
      {
        kind: "programScope",
        programId: "11111111111111111111111111111111",
        target: vault,
        balance: { kind: "sol" },
        limit: { kind: "recurring", amount: SOL, window: SLOTS_PER_MONTH },
      },
      TRUSTED_PROGRAMS,
    ],
    form: () => ({ kind: "drawFromVault", amount: "0.4" }),
  },
  {
    ...USUAL,
    id: "accountant",
    name: "Accountant",
    about: "Spends, but lets nobody in",
    keyKind: "passkey",
    permissions: () => [{ kind: "allButManageAuthority" }],
    form: () => ({ asset: USDC.mint, amount: "200", recipient: "Bob" }),
  },
  {
    ...USUAL,
    id: "admin",
    name: "Admin",
    about: "Lets people in, but cannot spend",
    keyKind: "ethereum",
    permissions: () => [{ kind: "manageAuthority" }],
    form: () => ({ asset: USDC.mint, amount: "100", recipient: "Bob" }),
    every: null,
  },
  {
    ...USUAL,
    id: "recovery",
    name: "Recovery key",
    about: "Can only replace a lost key",
    permissions: ({ otherRoleId }) => [{ kind: "replaceAuthority", roleId: otherRoleId }],
    form: ({ otherRoleId }) => ({ kind: "replaceKey", targetRoleId: otherRoleId }),
    every: null,
  },
  {
    ...USUAL,
    id: "own",
    name: "My app",
    about: "Pick from all 27 permissions",
    permissions: () => [],
    form: () => ({ asset: USDC.mint, amount: "60" }),
    isFirst: true,
  },
];

/** The examples ask for one role, take it or leave it. Your own app is yours to change. */
export function isFixed(app: AppId | null): boolean {
  return app !== null && app !== "own";
}

export function appOf(id: AppId): AppExample {
  const app = APPS.find((entry) => entry.id === id);
  if (app === undefined) throw new Error(`Unknown app ${id}`);
  return app;
}
