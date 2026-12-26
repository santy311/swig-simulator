import { PublicKey } from "@solana/web3.js";
import {
  ACTION_HEADER_LENGTH,
  type ActionPayload,
  Actions,
  decodeActionPayload,
  getActionHeaderDecoder,
  getActionHeaderEncoder,
  getProgramScopeEncoder,
  NumericType,
  Permission as OnChainPermission,
  ProgramScopeType,
} from "@swig-wallet/classic";

/** Which number inside an account a program scope watches. */
export type ScopeBalance =
  | { readonly kind: "sol" }
  | { readonly kind: "bytes"; readonly start: number; readonly width: 1 | 4 | 8 | 16 };

export type ScopeLimit =
  | { readonly kind: "none" }
  | { readonly kind: "once"; readonly amount: bigint }
  | { readonly kind: "recurring"; readonly amount: bigint; readonly window: bigint };

/** One permission as a person configures it. Amounts are base units, windows are slots. */
export type Permission =
  | { readonly kind: "all" }
  | { readonly kind: "allButManageAuthority" }
  | { readonly kind: "manageAuthority" }
  | { readonly kind: "replaceAuthority"; readonly roleId: number }
  | { readonly kind: "closeSwig" }
  | { readonly kind: "manageLocks"; readonly maxSlots: bigint }
  | { readonly kind: "solLimit"; readonly amount: bigint }
  | { readonly kind: "solRecurring"; readonly amount: bigint; readonly window: bigint }
  | { readonly kind: "solDestination"; readonly destination: string; readonly amount: bigint }
  | {
      readonly kind: "solRecurringDestination";
      readonly destination: string;
      readonly amount: bigint;
      readonly window: bigint;
    }
  | { readonly kind: "tokenLimit"; readonly mint: string; readonly amount: bigint }
  | {
      readonly kind: "tokenRecurring";
      readonly mint: string;
      readonly amount: bigint;
      readonly window: bigint;
    }
  | {
      readonly kind: "tokenDestination";
      readonly mint: string;
      /** The recipient's token account, not the recipient. */
      readonly destination: string;
      readonly amount: bigint;
    }
  | {
      readonly kind: "tokenRecurringDestination";
      readonly mint: string;
      readonly destination: string;
      readonly amount: bigint;
      readonly window: bigint;
    }
  | { readonly kind: "stakeAll" }
  | { readonly kind: "stakeLimit"; readonly amount: bigint }
  | { readonly kind: "stakeRecurring"; readonly amount: bigint; readonly window: bigint }
  | { readonly kind: "programAll" }
  | { readonly kind: "programCurated" }
  | { readonly kind: "program"; readonly programId: string }
  | {
      readonly kind: "programScope";
      readonly programId: string;
      readonly target: string;
      readonly balance: ScopeBalance;
      readonly limit: ScopeLimit;
    }
  | { readonly kind: "subAccount" }
  | { readonly kind: "subAccountV2Create" }
  | { readonly kind: "subAccountV2All"; readonly subAccountId: number }
  | { readonly kind: "subAccountV2Sign"; readonly subAccountId: number }
  | { readonly kind: "subAccountV2Withdraw"; readonly subAccountId: number }
  | { readonly kind: "subAccountV2Toggle"; readonly subAccountId: number };

export type PermissionKind = Permission["kind"];

/** How much of a limit is left, as stored on chain. */
export interface Usage {
  readonly remaining: bigint;
  /** The last slot of the current window; the limit refills on the first spend after it. */
  readonly windowEnd: bigint | null;
}

export interface GrantedPermission {
  readonly permission: Permission;
  readonly usage: Usage | null;
}

const NUMERIC_TYPE_BY_WIDTH = {
  1: NumericType.U8,
  4: NumericType.U32,
  8: NumericType.U64,
  16: NumericType.U128,
} as const;

function base58(bytes: Iterable<number>): string {
  return new PublicKey(Uint8Array.from(bytes)).toBase58();
}

/**
 * The SDK's `programScopeLimit` and `programScopeRecurringLimit` builders store scope type `Basic`
 * with the limit already counted as spent, so the program never enforces them. Encode it here.
 */
function encodeProgramScope(permission: Extract<Permission, { kind: "programScope" }>): Uint8Array {
  const { balance, limit } = permission;
  const scopeType = {
    none: ProgramScopeType.Basic,
    once: ProgramScopeType.Limit,
    recurring: ProgramScopeType.RecurringLimit,
  }[limit.kind];
  const data = getProgramScopeEncoder().encode({
    currentAmount: 0n,
    limit: limit.kind === "none" ? 0n : limit.amount,
    window: limit.kind === "recurring" ? limit.window : 0n,
    lastReset: 0n,
    programId: new PublicKey(permission.programId).toBytes(),
    targetAccount: new PublicKey(permission.target).toBytes(),
    scopeType,
    numericType: balance.kind === "sol" ? NumericType.U64 : NUMERIC_TYPE_BY_WIDTH[balance.width],
    balance_field_start: balance.kind === "sol" ? 0n : BigInt(balance.start),
    balance_field_end: balance.kind === "sol" ? 0n : BigInt(balance.start + balance.width),
  });
  const header = getActionHeaderEncoder().encode({
    permission: OnChainPermission.ProgramScope,
    length: data.length,
    boundary: ACTION_HEADER_LENGTH + data.length,
  });
  return Uint8Array.from([...header, ...data]);
}

function encodeOne(permission: Permission): Uint8Array {
  const actions = Actions.set();
  switch (permission.kind) {
    case "programScope":
      return encodeProgramScope(permission);
    case "all":
      return actions.all().get().bytes();
    case "allButManageAuthority":
      return actions.allButManageAuthority().get().bytes();
    case "manageAuthority":
      return actions.manageAuthority().get().bytes();
    case "replaceAuthority":
      return actions.replaceAuthority({ roleId: permission.roleId }).get().bytes();
    case "closeSwig":
      return actions.closeSwigAuthority().get().bytes();
    case "manageLocks":
      return actions
        .manageAuthorizationLocks({ maxDurationSlots: permission.maxSlots })
        .get()
        .bytes();
    case "solLimit":
      return actions.solLimit({ amount: permission.amount }).get().bytes();
    case "solRecurring":
      return actions
        .solRecurringLimit({ recurringAmount: permission.amount, window: permission.window })
        .get()
        .bytes();
    case "solDestination":
      return actions
        .solDestinationLimit({ destination: permission.destination, amount: permission.amount })
        .get()
        .bytes();
    case "solRecurringDestination":
      return actions
        .solRecurringDestinationLimit({
          destination: permission.destination,
          recurringAmount: permission.amount,
          window: permission.window,
        })
        .get()
        .bytes();
    case "tokenLimit":
      return actions.tokenLimit({ mint: permission.mint, amount: permission.amount }).get().bytes();
    case "tokenRecurring":
      return actions
        .tokenRecurringLimit({
          mint: permission.mint,
          recurringAmount: permission.amount,
          window: permission.window,
        })
        .get()
        .bytes();
    case "tokenDestination":
      return actions
        .tokenDestinationLimit({
          mint: permission.mint,
          destination: permission.destination,
          amount: permission.amount,
        })
        .get()
        .bytes();
    case "tokenRecurringDestination":
      return actions
        .tokenRecurringDestinationLimit({
          mint: permission.mint,
          destination: permission.destination,
          recurringAmount: permission.amount,
          window: permission.window,
        })
        .get()
        .bytes();
    case "stakeAll":
      return actions.stakeAll().get().bytes();
    case "stakeLimit":
      return actions.stakeLimit({ amount: permission.amount }).get().bytes();
    case "stakeRecurring":
      return actions
        .stakeRecurringLimit({ recurringAmount: permission.amount, window: permission.window })
        .get()
        .bytes();
    case "programAll":
      return actions.programAll().get().bytes();
    case "programCurated":
      return actions.programCurated().get().bytes();
    case "program":
      return actions.programLimit({ programId: permission.programId }).get().bytes();
    case "subAccount":
      return actions.subAccount().get().bytes();
    case "subAccountV2Create":
      return actions.subAccountV2Create().get().bytes();
    case "subAccountV2All":
      return actions.subAccountV2All(permission).get().bytes();
    case "subAccountV2Sign":
      return actions.subAccountV2Sign(permission).get().bytes();
    case "subAccountV2Withdraw":
      return actions.subAccountV2Withdraw(permission).get().bytes();
    case "subAccountV2Toggle":
      return actions.subAccountV2Toggle(permission).get().bytes();
  }
}

/** Encode a permission list exactly as given: nothing is added behind the user's back. */
export function encodePermissions(permissions: readonly Permission[]): Actions {
  const encoded = permissions.map(encodeOne);
  const buffer = new Uint8Array(encoded.reduce((total, bytes) => total + bytes.length, 0));
  const view = new DataView(buffer.buffer);
  let offset = 0;
  for (const bytes of encoded) {
    buffer.set(bytes, offset);
    // Each header carries the offset at which its own entry ends in the combined list.
    view.setUint32(offset + 4, offset + bytes.length, true);
    offset += bytes.length;
  }
  return Actions.from(buffer, permissions.length);
}

function recurring(stored: {
  readonly recurringAmount: bigint;
  readonly window: bigint;
  readonly lastReset: bigint;
  readonly currentAmount: bigint;
}): Usage {
  return { remaining: stored.currentAmount, windowEnd: stored.lastReset + stored.window };
}

function decodeOne(payload: ActionPayload): GrantedPermission {
  const plain = (permission: Permission): GrantedPermission => ({ permission, usage: null });
  switch (payload.permission) {
    case OnChainPermission.All:
      return plain({ kind: "all" });
    case OnChainPermission.AllButManageAuthority:
      return plain({ kind: "allButManageAuthority" });
    case OnChainPermission.ManageAuthority:
      return plain({ kind: "manageAuthority" });
    case OnChainPermission.ReplaceAuthority:
      return plain({ kind: "replaceAuthority", roleId: payload.data.roleId });
    case OnChainPermission.CloseSwigAuthority:
      return plain({ kind: "closeSwig" });
    case OnChainPermission.ManageAuthorizationLocks:
      return plain({ kind: "manageLocks", maxSlots: payload.data.maxDurationSlots });
    case OnChainPermission.SolLimit:
      return {
        permission: { kind: "solLimit", amount: payload.data.amount },
        usage: { remaining: payload.data.amount, windowEnd: null },
      };
    case OnChainPermission.SolRecurringLimit:
      return {
        permission: {
          kind: "solRecurring",
          amount: payload.data.recurringAmount,
          window: payload.data.window,
        },
        usage: recurring(payload.data),
      };
    case OnChainPermission.SolDestinationLimit:
      return {
        permission: {
          kind: "solDestination",
          destination: base58(payload.data.destination),
          amount: payload.data.amount,
        },
        usage: { remaining: payload.data.amount, windowEnd: null },
      };
    case OnChainPermission.SolRecurringDestinationLimit:
      return {
        permission: {
          kind: "solRecurringDestination",
          destination: base58(payload.data.destination),
          amount: payload.data.recurringAmount,
          window: payload.data.window,
        },
        usage: recurring(payload.data),
      };
    case OnChainPermission.TokenLimit:
      return {
        permission: {
          kind: "tokenLimit",
          mint: base58(payload.data.mint),
          amount: payload.data.amount,
        },
        usage: { remaining: payload.data.amount, windowEnd: null },
      };
    case OnChainPermission.TokenRecurringLimit:
      return {
        permission: {
          kind: "tokenRecurring",
          mint: base58(payload.data.mint),
          amount: payload.data.recurringAmount,
          window: payload.data.window,
        },
        usage: recurring(payload.data),
      };
    case OnChainPermission.TokenDestinationLimit:
      return {
        permission: {
          kind: "tokenDestination",
          mint: base58(payload.data.mint),
          destination: base58(payload.data.destination),
          amount: payload.data.amount,
        },
        usage: { remaining: payload.data.amount, windowEnd: null },
      };
    case OnChainPermission.TokenRecurringDestinationLimit:
      return {
        permission: {
          kind: "tokenRecurringDestination",
          mint: base58(payload.data.mint),
          destination: base58(payload.data.destination),
          amount: payload.data.recurringAmount,
          window: payload.data.window,
        },
        usage: recurring(payload.data),
      };
    case OnChainPermission.StakeAll:
      return plain({ kind: "stakeAll" });
    case OnChainPermission.StakeLimit:
      return {
        permission: { kind: "stakeLimit", amount: payload.data.amount },
        usage: { remaining: payload.data.amount, windowEnd: null },
      };
    case OnChainPermission.StakeRecurringLimit:
      return {
        permission: {
          kind: "stakeRecurring",
          amount: payload.data.recurringAmount,
          window: payload.data.window,
        },
        usage: recurring(payload.data),
      };
    case OnChainPermission.ProgramAll:
      return plain({ kind: "programAll" });
    case OnChainPermission.ProgramCurated:
      return plain({ kind: "programCurated" });
    case OnChainPermission.Program:
      return plain({ kind: "program", programId: base58(payload.data.programId) });
    case OnChainPermission.ProgramScope:
      return decodeProgramScope(payload.data);
    case OnChainPermission.SubAccount:
      return plain({ kind: "subAccount" });
    case OnChainPermission.SubAccountV2Create:
      return plain({ kind: "subAccountV2Create" });
    case OnChainPermission.SubAccountV2All:
      return plain({ kind: "subAccountV2All", subAccountId: payload.data.subAccountId });
    case OnChainPermission.SubAccountV2Sign:
      return plain({ kind: "subAccountV2Sign", subAccountId: payload.data.subAccountId });
    case OnChainPermission.SubAccountV2Withdraw:
      return plain({ kind: "subAccountV2Withdraw", subAccountId: payload.data.subAccountId });
    case OnChainPermission.SubAccountV2Toggle:
      return plain({ kind: "subAccountV2Toggle", subAccountId: payload.data.subAccountId });
  }
}

type StoredProgramScope = Extract<
  ActionPayload,
  { permission: OnChainPermission.ProgramScope }
>["data"];

const WIDTH_BY_NUMERIC_TYPE = {
  [NumericType.U8]: 1,
  [NumericType.U32]: 4,
  [NumericType.U64]: 8,
  [NumericType.U128]: 16,
} as const;

function decodeProgramScope(scope: StoredProgramScope): GrantedPermission {
  const limit: ScopeLimit = {
    [ProgramScopeType.Basic]: { kind: "none" } as const,
    [ProgramScopeType.Limit]: { kind: "once", amount: scope.limit } as const,
    [ProgramScopeType.RecurringLimit]: {
      kind: "recurring",
      amount: scope.limit,
      window: scope.window,
    } as const,
  }[scope.scopeType];
  const watchesSol = scope.balance_field_start === 0n && scope.balance_field_end === 0n;
  return {
    permission: {
      kind: "programScope",
      programId: base58(scope.programId),
      target: base58(scope.targetAccount),
      balance: watchesSol
        ? { kind: "sol" }
        : {
            kind: "bytes",
            start: Number(scope.balance_field_start),
            width: WIDTH_BY_NUMERIC_TYPE[scope.numericType],
          },
      limit,
    },
    // Scopes count up what was spent, unlike every other limit, which counts down what is left.
    usage:
      limit.kind === "none"
        ? null
        : {
            remaining: scope.limit - scope.currentAmount,
            windowEnd: limit.kind === "recurring" ? scope.lastReset + scope.window : null,
          },
  };
}

function readPayloads(actions: Actions): ActionPayload[] {
  const buffer = Uint8Array.from(actions.bytes());
  const payloads: ActionPayload[] = [];
  let offset = 0;
  while (payloads.length < actions.count) {
    const body = offset + ACTION_HEADER_LENGTH;
    const header = getActionHeaderDecoder().decode(buffer.slice(offset, body));
    offset = body + header.length;
    payloads.push(decodeActionPayload(header.permission, buffer.slice(body, offset)));
  }
  return payloads;
}

export function decodePermissions(actions: Actions): GrantedPermission[] {
  return readPayloads(actions).map(decodeOne);
}

/** A version 1 sub-account is recorded inside the owner's permission, zeroed until it is created. */
export function readSubAccountV1(actions: Actions): { readonly enabled: boolean } | null {
  for (const payload of readPayloads(actions)) {
    if (payload.permission !== OnChainPermission.SubAccount) continue;
    const isCreated = payload.data.subAccount.some((byte) => byte !== 0);
    return isCreated ? { enabled: payload.data.enabled } : null;
  }
  return null;
}

/** The configured size of a limit, or null for permissions that are not limits. */
export function limitOf(permission: Permission): bigint | null {
  if (permission.kind === "programScope") {
    return permission.limit.kind === "none" ? null : permission.limit.amount;
  }
  return "amount" in permission ? permission.amount : null;
}

/** What the program would let the role use right now, counting a refill that is already due. */
export function availableAt(granted: GrantedPermission, slot: bigint): bigint | null {
  if (granted.usage === null) return null;
  const { remaining, windowEnd } = granted.usage;
  if (windowEnd === null || slot <= windowEnd) return remaining;
  return limitOf(granted.permission);
}

/** The first slot at which a partly used limit is full again, or null if nothing is pending. */
export function refillsAt(granted: GrantedPermission, slot: bigint): bigint | null {
  const windowEnd = granted.usage?.windowEnd ?? null;
  if (windowEnd === null || slot > windowEnd) return null;
  return granted.usage?.remaining === limitOf(granted.permission) ? null : windowEnd + 1n;
}
