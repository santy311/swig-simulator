import { Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { findSwigPda, getCreateSwigInstruction } from "@swig-wallet/classic";
import { readClock, setLamports, setTokenBalance } from "../src/chain/connection.ts";
import { execute, type Refusal } from "../src/chain/transactions.ts";
import { type Action, buildAction, openVaultInstructions } from "../src/swig/actions.ts";
import { walletAddress } from "../src/swig/addresses.ts";
import { type AuthorityKey, createKey, toAuthorityInfo } from "../src/swig/keys.ts";
import { encodePermissions, type Permission } from "../src/swig/permissions.ts";
import {
  loadSwig,
  loadWallet,
  type Token,
  tokenProgramId,
  type WalletView,
} from "../src/swig/wallet.ts";

export const SOL = BigInt(LAMPORTS_PER_SOL);

export const USDC: Token = {
  mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  symbol: "USDC",
  decimals: 6,
  program: "token",
};

export const PYUSD: Token = {
  mint: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
  symbol: "PYUSD",
  decimals: 6,
  program: "token-2022",
};

interface Credentials {
  key: AuthorityKey;
  sessionSecret: string | null;
}

/** A funded wallet on the local chain, driven through the same code path as the app. */
export class TestWallet {
  readonly sponsor = Keypair.generate();
  readonly config: PublicKey;
  readonly address: PublicKey;
  stakeCount = 0;
  hasVault = false;
  private readonly credentials = new Map<number, Credentials>();

  private readonly id: Uint8Array;

  private constructor(id: Uint8Array) {
    this.id = id;
    this.config = findSwigPda(id);
    this.address = walletAddress(this.config);
  }

  static async open(permissions: readonly Permission[] = [{ kind: "all" }]): Promise<TestWallet> {
    const wallet = new TestWallet(crypto.getRandomValues(new Uint8Array(32)));
    const key = createKey("solana");
    await setLamports(wallet.sponsor.publicKey, 1_000n * SOL);
    const { verdict } = await execute({
      sponsor: wallet.sponsor,
      signers: [],
      instructions: [
        await getCreateSwigInstruction({
          payer: wallet.sponsor.publicKey,
          id: wallet.id,
          authorityInfo: toAuthorityInfo(key, null),
          actions: encodePermissions(permissions),
        }),
      ],
    });
    if (verdict.kind === "refused") throw new Error(JSON.stringify(verdict));
    wallet.credentials.set(0, { key, sessionSecret: null });
    await setLamports(wallet.address, 100n * SOL);
    return wallet;
  }

  async fund(token: Token, amount: bigint): Promise<void> {
    await setTokenBalance(this.address, new PublicKey(token.mint), amount, tokenProgramId(token));
  }

  async openVault(): Promise<void> {
    const instructions = await openVaultInstructions(this.sponsor.publicKey, this.config);
    const { verdict } = await execute({ sponsor: this.sponsor, signers: [], instructions });
    if (verdict.kind === "refused") throw new Error(JSON.stringify(verdict));
    this.hasVault = true;
  }

  /** Null when the program allowed it, otherwise the exact refusal. */
  async attempt(roleId: number, action: Action): Promise<Refusal | null> {
    const swig = await loadSwig(this.config);
    const credentials = this.credentials.get(roleId);
    if (swig === null || credentials === undefined) throw new Error(`No role ${roleId}`);
    const request = await buildAction(
      {
        swig,
        slot: (await readClock()).slot,
        roleId,
        sponsor: this.sponsor.publicKey,
        ...credentials,
      },
      action,
    );
    const { verdict } = await execute({ sponsor: this.sponsor, ...request });
    if (verdict.kind === "refused") return verdict.refusal;
    if (action.kind === "startSession") credentials.sessionSecret = action.sessionSecret;
    if (action.kind === "replaceKey") {
      this.credentials.set(action.roleId, { key: action.key, sessionSecret: null });
    }
    return null;
  }

  /** Adds a role as the owner and returns its id. */
  async grant(
    permissions: readonly Permission[],
    key: AuthorityKey = createKey("solana"),
    sessionSlots: bigint | null = null,
  ): Promise<number> {
    const refusal = await this.attempt(0, { kind: "addRole", key, sessionSlots, permissions });
    if (refusal !== null) throw new Error(`Could not add the role: ${JSON.stringify(refusal)}`);
    const roleId = Math.max(...(await this.view()).roles.map((role) => role.id));
    this.credentials.set(roleId, { key, sessionSecret: null });
    return roleId;
  }

  async view(): Promise<WalletView> {
    const view = await loadWallet({
      config: this.config,
      sponsor: this.sponsor.publicKey,
      tokens: [USDC, PYUSD],
      stakeCount: this.stakeCount,
      hasVault: this.hasVault,
    });
    if (view === null) throw new Error("The wallet is closed.");
    return view;
  }
}

export function stranger(): string {
  return Keypair.generate().publicKey.toBase58();
}

const SWIG = "swigypWHEksbC64pWKwah1WTeh9JXwx8H1rJHLdbQMB";
export const MISSING_PERMISSION: Refusal = { kind: "program", programId: SWIG, code: 3006 };
export const LIMIT_USED_UP: Refusal = { kind: "program", programId: SWIG, code: 3011 };
export const CANNOT_MANAGE: Refusal = { kind: "program", programId: SWIG, code: 3010 };
export const WINDOW_USED_UP: Refusal = { kind: "runtime", name: "InsufficientFunds" };
export const swigRefusal = (code: number): Refusal => ({ kind: "program", programId: SWIG, code });
