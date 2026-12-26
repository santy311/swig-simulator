import {
  ACCOUNT_SIZE,
  AccountLayout,
  getAssociatedTokenAddressSync,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { type AccountInfo, PublicKey } from "@solana/web3.js";
import {
  AuthorityType,
  isProgramExecBasedAuthority,
  type Role,
  SolPublicKey,
  Swig,
} from "@swig-wallet/classic";
import { connection, readClock } from "../chain/connection.ts";
import {
  STAKE_SPACE,
  stakeAddress,
  subAccountV1Address,
  subAccountV2Address,
  subAccountV2State,
  vaultAddress,
  walletAddress,
} from "./addresses.ts";
import type { KeyKind } from "./keys.ts";
import { decodePermissions, type GrantedPermission, readSubAccountV1 } from "./permissions.ts";

export interface Token {
  readonly mint: string;
  readonly symbol: string;
  readonly decimals: number;
  readonly program: "token" | "token-2022";
}

export interface TokenHolding {
  readonly token: Token;
  readonly account: string;
  /** Null once the token account has been closed. */
  readonly amount: bigint | null;
}

export interface Session {
  readonly maxSlots: bigint;
  readonly key: string | null;
  readonly expiresAt: bigint;
}

export interface RoleView {
  readonly id: number;
  readonly keyKind: KeyKind;
  /** Base58 for Solana keys and programs, hex for the others. */
  readonly address: string;
  readonly session: Session | null;
  readonly permissions: readonly GrantedPermission[];
}

export interface SubAccountRef {
  readonly version: 1 | 2;
  /** The owning role for version 1, the sub-account number for version 2. */
  readonly id: number;
}

export interface SubAccountView extends SubAccountRef {
  readonly address: string;
  readonly lamports: bigint;
  readonly enabled: boolean;
}

export interface LockView {
  readonly id: number;
  readonly roleId: number;
  /** Null for SOL. */
  readonly mint: string | null;
  readonly amount: bigint;
  readonly expiresAt: bigint;
}

export interface StakeView {
  readonly index: number;
  readonly address: string;
  readonly lamports: bigint;
  readonly delegated: bigint;
  readonly state: "undelegated" | "staked" | "unstaking" | "withdrawable";
}

export interface WalletView {
  readonly slot: bigint;
  readonly epoch: bigint;
  readonly time: number;
  readonly config: string;
  readonly address: string;
  readonly lamports: bigint;
  /** The rent minimum: SOL the wallet cannot send while it stays open. */
  readonly reserve: bigint;
  readonly tokens: readonly TokenHolding[];
  readonly roles: readonly RoleView[];
  readonly subAccounts: readonly SubAccountView[];
  readonly locks: readonly LockView[];
  readonly stakes: readonly StakeView[];
  /** The SOL account in another program that shows what a program scope does. */
  readonly vault: { readonly address: string; readonly lamports: bigint } | null;
  readonly rentClaimer: string | null;
}

/** What has to be known besides the config address to find everything a wallet owns. */
export interface WalletScope {
  readonly config: PublicKey;
  readonly sponsor: PublicKey;
  readonly tokens: readonly Token[];
  readonly stakeCount: number;
  readonly hasVault: boolean;
}

/** Reads the config and the clock together: a role's limits only mean something at a slot. */
export async function loadSwig(config: PublicKey): Promise<Swig | null> {
  const account = await connection.getAccountInfo(config);
  // A closed wallet keeps a one-byte marker so its address can never be used again.
  if (account === null || account.data.length <= 1) return null;
  return Swig.fromRawAccountData(new SolPublicKey(config.toBytes()), account.data);
}

export function tokenProgramId(token: Token): PublicKey {
  return token.program === "token" ? TOKEN_PROGRAM_ID : TOKEN_2022_PROGRAM_ID;
}

export function tokenAccountOf(owner: PublicKey, token: Token): PublicKey {
  return getAssociatedTokenAddressSync(
    new PublicKey(token.mint),
    owner,
    true,
    tokenProgramId(token),
  );
}

function keyKindOf(type: AuthorityType): KeyKind {
  switch (type) {
    case AuthorityType.Ed25519:
    case AuthorityType.Ed25519Session:
      return "solana";
    case AuthorityType.Secp256k1:
    case AuthorityType.Secp256k1Session:
      return "ethereum";
    case AuthorityType.Secp256r1:
    case AuthorityType.Secp256r1Session:
      return "passkey";
    case AuthorityType.ProgramExec:
    case AuthorityType.ProgramExecSession:
      return "program";
    default:
      throw new Error(`Unknown authority type ${type}.`);
  }
}

function sessionOf(role: Role): Session | null {
  if (!role.isSessionBased()) return null;
  const { sessionKey, expirySlot, maxDuration } = role.authority;
  const unused = sessionKey.toBytes().every((byte) => byte === 0);
  return {
    maxSlots: maxDuration,
    key: unused ? null : sessionKey.toBase58(),
    expiresAt: expirySlot,
  };
}

function toRoleView(role: Role): RoleView {
  return {
    id: role.id,
    keyKind: keyKindOf(role.authority.type),
    address: isProgramExecBasedAuthority(role.authority)
      ? role.authority.programId.toBase58()
      : role.authority.addressString,
    session: sessionOf(role),
    permissions: decodePermissions(role.actions),
  };
}

const NEVER_DEACTIVATED = 0xffff_ffff_ffff_ffffn;

function toStakeView(
  index: number,
  address: PublicKey,
  account: AccountInfo<Buffer> | null | undefined,
  epoch: bigint,
): StakeView[] {
  if (!account || account.data.length < STAKE_SPACE) return [];
  const { data } = account;
  const lamports = BigInt(account.lamports);
  const base = { index, address: address.toBase58(), lamports };
  const isDelegated = data.readUInt32LE(0) === 2;
  if (!isDelegated) return [{ ...base, delegated: 0n, state: "undelegated" }];
  const delegated = data.readBigUInt64LE(156);
  const activationEpoch = data.readBigUInt64LE(164);
  const deactivationEpoch = data.readBigUInt64LE(172);
  if (deactivationEpoch === NEVER_DEACTIVATED) return [{ ...base, delegated, state: "staked" }];
  // Stake undone in the epoch it started in was never active, so there is nothing to wait for.
  const isFree = epoch > deactivationEpoch || activationEpoch === deactivationEpoch;
  return [{ ...base, delegated, state: isFree ? "withdrawable" : "unstaking" }];
}

export async function loadWallet(scope: WalletScope): Promise<WalletView | null> {
  const [swig, clock, reserve] = await Promise.all([
    loadSwig(scope.config),
    readClock(),
    connection.getMinimumBalanceForRentExemption(0),
  ]);
  if (swig === null) return null;
  const { config } = scope;
  const wallet = walletAddress(config);
  const walletId = Uint8Array.from(swig.id);
  const roles = swig.roles.map(toRoleView);

  const tokenAccounts = scope.tokens.map((token) => tokenAccountOf(wallet, token));
  const v1Owners = swig.roles.flatMap((role) => {
    const subAccount = readSubAccountV1(role.actions);
    return subAccount === null ? [] : [{ roleId: role.id, enabled: subAccount.enabled }];
  });
  const v2Ids = Array.from({ length: swig.subAccountV2Counter() ?? 0 }, (_, id) => id);
  const stakes = await Promise.all(
    Array.from({ length: scope.stakeCount }, (_, index) => stakeAddress(wallet, index)),
  );
  const vault = scope.hasVault ? await vaultAddress(scope.sponsor, wallet) : null;

  const addresses = [
    wallet,
    ...tokenAccounts,
    ...v1Owners.map(({ roleId }) => subAccountV1Address(walletId, roleId)),
    ...v2Ids.flatMap((id) => [subAccountV2State(config, id), subAccountV2Address(config, id)]),
    ...stakes,
    ...(vault === null ? [] : [vault]),
  ];
  const found = await connection.getMultipleAccountsInfo(addresses);
  const accountAt = new Map(addresses.map((address, i) => [address.toBase58(), found[i] ?? null]));
  const accountOf = (address: PublicKey) => accountAt.get(address.toBase58()) ?? null;

  const v1SubAccounts = v1Owners.map(({ roleId, enabled }): SubAccountView => {
    const address = subAccountV1Address(walletId, roleId);
    const lamports = BigInt(accountOf(address)?.lamports ?? 0);
    return { version: 1, id: roleId, address: address.toBase58(), lamports, enabled };
  });
  const v2SubAccounts = v2Ids.flatMap((id): SubAccountView[] => {
    const state = accountOf(subAccountV2State(config, id));
    if (state === null || state.data.length < 4) return [];
    const address = subAccountV2Address(config, id);
    const lamports = BigInt(accountOf(address)?.lamports ?? 0);
    const enabled = state.data.readUInt8(3) === 1;
    return [{ version: 2, id, address: address.toBase58(), lamports, enabled }];
  });

  return {
    slot: clock.slot,
    epoch: clock.epoch,
    time: clock.time,
    config: config.toBase58(),
    address: wallet.toBase58(),
    lamports: BigInt(accountOf(wallet)?.lamports ?? 0),
    reserve: BigInt(reserve),
    tokens: scope.tokens.map((token, i) => {
      const address = tokenAccounts[i] ?? tokenAccountOf(wallet, token);
      const account = accountOf(address);
      const isOpen = account !== null && account.data.length >= ACCOUNT_SIZE;
      return {
        token,
        account: address.toBase58(),
        amount: isOpen ? AccountLayout.decode(account.data.subarray(0, ACCOUNT_SIZE)).amount : null,
      };
    }),
    roles,
    subAccounts: [...v1SubAccounts, ...v2SubAccounts],
    locks: swig.authorizationLocks().locks.map((lock) => ({
      id: lock.lockId,
      roleId: lock.roleId,
      mint: lock.mint.every((byte) => byte === 0)
        ? null
        : new PublicKey(Uint8Array.from(lock.mint)).toBase58(),
      amount: lock.amount,
      expiresAt: lock.expirySlot,
    })),
    stakes: stakes.flatMap((address, i) =>
      toStakeView(i, address, accountOf(address), clock.epoch),
    ),
    vault:
      vault === null
        ? null
        : { address: vault.toBase58(), lamports: BigInt(accountOf(vault)?.lamports ?? 0) },
    rentClaimer: swig.rentClaimer()?.toBase58() ?? null,
  };
}
