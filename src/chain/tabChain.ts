import {
  AccountLayout,
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { Keypair, PublicKey, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import bs58 from "bs58";
import { SLOT_MS } from "./config.ts";
import type { LandedTransaction, TokenBalance } from "./landed.ts";

/** What `runtime/src/lib.rs` offers. It is a 64-bit module, so its pointers are bigints. */
interface Runtime {
  readonly memory: WebAssembly.Memory;
  allocate(length: bigint): bigint;
  release(pointer: bigint, length: bigint): void;
  answer_pointer(): bigint;
  answer_length(): bigint;
  set_clock(slot: bigint, unixTimestamp: bigint): void;
  set_account(pointer: bigint, length: bigint): number;
  get_account(pointer: bigint): void;
  rent_for(dataLength: bigint): bigint;
  latest_blockhash(): void;
  run(pointer: bigint, length: bigint, keep: number): void;
}

interface Account {
  readonly lamports: bigint;
  readonly owner: PublicKey;
  readonly executable: boolean;
  readonly data: Buffer;
}

/** An account as mainnet's RPC gave it, with its data as base64. */
export interface StoredAccount {
  readonly lamports: number;
  readonly owner: string;
  readonly executable: boolean;
  readonly rentEpoch: number;
  readonly data: string;
}

/** Enough to continue later: what changed since the chain was opened. */
export interface ChainState {
  readonly slot: bigint;
  readonly accounts: Readonly<Record<string, StoredAccount>>;
}

interface RunResult {
  readonly err: unknown;
  readonly logs: readonly string[];
  readonly unitsConsumed: number;
  readonly signature: string;
  readonly fee: number;
  /** For each instruction, the ones that a program called from there. */
  readonly innerInstructions: readonly (readonly {
    readonly programIdIndex: number;
    readonly accounts: readonly number[];
    readonly data: readonly number[];
    readonly stackHeight: number;
  }[])[];
}

interface Balances {
  readonly lamports: readonly number[];
  readonly tokens: readonly TokenBalance[];
}

const ACCOUNT_HEADER = 73;
const AMOUNT_OFFSET = 64;
const DECIMALS_OFFSET = 44;
/** Token-2022 says here which of its accounts have extensions, and are not mints. */
const ACCOUNT_TYPE_OFFSET = 165;
const TOKEN_ACCOUNT = 2;
const UPGRADEABLE_LOADER = "BPFLoaderUpgradeab1e11111111111111111111111";
const PROGRAM_DATA_TAG = 3;

/** A program does not exist before the slot it was deployed in, so a chain starts after that. */
export function firstSlotFor(accounts: Readonly<Record<string, StoredAccount>>): bigint {
  let latest = 0n;
  for (const { owner, data } of Object.values(accounts)) {
    if (owner !== UPGRADEABLE_LOADER) continue;
    const start = Buffer.from(data.slice(0, 64), "base64");
    if (start.readUInt32LE(0) !== PROGRAM_DATA_TAG) continue;
    const deployed = start.readBigUInt64LE(4);
    if (deployed > latest) latest = deployed;
  }
  return latest + 1_000_000n;
}

function isTokenAccount({ owner, data }: Account): boolean {
  if (!owner.equals(TOKEN_PROGRAM_ID) && !owner.equals(TOKEN_2022_PROGRAM_ID)) return false;
  return data.length === AccountLayout.span || data[ACCOUNT_TYPE_OFFSET] === TOKEN_ACCOUNT;
}

function toDecimal(amount: bigint, decimals: number): string {
  if (decimals === 0) return amount.toString();
  const digits = amount.toString().padStart(decimals + 1, "0");
  return `${digits.slice(0, -decimals)}.${digits.slice(-decimals)}`.replace(/\.?0+$/, "");
}

const FAUCET_LAMPORTS = 1_000_000_000_000n;

/** Nothing is at an address without lamports. */
const EMPTY: Account = {
  lamports: 0n,
  owner: PublicKey.default,
  executable: false,
  data: Buffer.alloc(0),
};

function pack({ lamports, owner, executable, data }: Account): StoredAccount {
  return {
    lamports: Number(lamports),
    owner: owner.toBase58(),
    executable,
    rentEpoch: 0,
    data: data.toString("base64"),
  };
}

function unpack({ lamports, owner, executable, data }: StoredAccount): Account {
  return {
    lamports: BigInt(lamports),
    owner: new PublicKey(owner),
    executable,
    data: Buffer.from(data, "base64"),
  };
}

/**
 * A chain that lives in this browser tab. It answers the RPC calls this app makes, and the few of
 * surfpool's that move time and money, so the app can use either.
 */
export class TabChain {
  private readonly runtime: Runtime;
  /** The accounts it was opened with. */
  private readonly originals: Readonly<Record<string, StoredAccount>>;
  private readonly faucet = Keypair.generate();
  private readonly landed = new Map<string, LandedTransaction>();
  private readonly changed = new Set<string>();
  private readonly firstSlot: bigint;
  private slot: bigint;
  private readonly firstTime = Math.floor(Date.now() / 1000);

  private constructor(runtime: Runtime, originals: Readonly<Record<string, StoredAccount>>) {
    this.runtime = runtime;
    this.originals = originals;
    this.firstSlot = firstSlotFor(originals);
    this.slot = this.firstSlot;
  }

  static async open(
    module: WebAssembly.Module,
    accounts: Readonly<Record<string, StoredAccount>>,
  ): Promise<TabChain> {
    const { exports } = await WebAssembly.instantiate(module);
    const chain = new TabChain(exports as unknown as Runtime, accounts);
    chain.moveTo(chain.firstSlot);
    chain.load(accounts);
    chain.setLamports(chain.faucet.publicKey, FAUCET_LAMPORTS);
    chain.changed.clear();
    return chain;
  }

  state(): ChainState {
    const accounts: Record<string, StoredAccount> = {};
    for (const address of this.changed) {
      const account = this.read(new PublicKey(address));
      if (account !== null) accounts[address] = pack(account);
    }
    return { slot: this.slot, accounts };
  }

  /** Goes to a state from before or after. What changed since the chain was opened is undone. */
  restore({ slot, accounts }: ChainState): void {
    for (const address of this.changed) {
      const original = this.originals[address];
      this.write(new PublicKey(address), original === undefined ? EMPTY : unpack(original));
    }
    this.changed.clear();
    this.load(accounts);
    this.moveTo(slot);
  }

  private load(accounts: Readonly<Record<string, StoredAccount>>): void {
    // A program's own account only points at its code, so the code has to be there first.
    for (const isExecutable of [false, true]) {
      for (const [address, stored] of Object.entries(accounts)) {
        if (stored.executable === isExecutable) this.write(new PublicKey(address), unpack(stored));
      }
    }
  }

  /** Answers one RPC call with what would be its `result`. */
  answer(method: string, params: readonly unknown[]): unknown {
    const [first, second, third, fourth] = params;
    switch (method) {
      case "getAccountInfo":
        return this.withContext(this.describe(new PublicKey(String(first))));
      case "getMultipleAccounts":
        return this.withContext(
          (first as string[]).map((address) => this.describe(new PublicKey(address))),
        );
      case "getMinimumBalanceForRentExemption":
        return Number(this.runtime.rent_for(BigInt(Number(first))));
      case "getLatestBlockhash":
        return this.withContext({
          blockhash: this.blockhash(),
          lastValidBlockHeight: Number(this.slot) + 150,
        });
      case "simulateTransaction": {
        const { err, logs, unitsConsumed } = this.run(Buffer.from(String(first), "base64"), false);
        return this.withContext({ err, logs, unitsConsumed, accounts: null, returnData: null });
      }
      case "sendTransaction":
        return this.send(Buffer.from(String(first), "base64"));
      case "getSignatureStatuses":
        return this.withContext(
          (first as string[]).map((signature) => {
            const landed = this.landed.get(signature);
            return landed === undefined
              ? null
              : {
                  slot: landed.slot,
                  confirmations: null,
                  err: null,
                  confirmationStatus: "finalized",
                };
          }),
        );
      case "getTransaction":
        return this.landed.get(String(first)) ?? null;
      case "surfnet_timeTravel":
        this.moveTo(BigInt((first as { absoluteSlot: number }).absoluteSlot));
        return null;
      case "surfnet_setAccount":
        this.setLamports(
          new PublicKey(String(first)),
          BigInt((second as { lamports: number }).lamports),
        );
        return null;
      case "surfnet_setTokenAccount":
        this.setTokenBalance(
          new PublicKey(String(first)),
          new PublicKey(String(second)),
          BigInt((third as { amount: number }).amount),
          new PublicKey(String(fourth)),
        );
        return null;
      default:
        throw new Error(`The chain in this tab does not know ${method}.`);
    }
  }

  /** Unix seconds. */
  private now(): number {
    return Math.floor(this.firstTime + (Number(this.slot - this.firstSlot) * SLOT_MS) / 1000);
  }

  private moveTo(slot: bigint): void {
    this.slot = slot;
    this.runtime.set_clock(slot, BigInt(this.now()));
  }

  private withContext<Value>(value: Value) {
    return { context: { slot: Number(this.slot) }, value };
  }

  private setLamports(address: PublicKey, lamports: bigint): void {
    this.write(address, { ...(this.read(address) ?? EMPTY), lamports });
  }

  /** The token program lays out the account, so that every extension of the mint is respected. */
  private setTokenBalance(
    owner: PublicKey,
    mint: PublicKey,
    amount: bigint,
    program: PublicKey,
  ): void {
    const address = getAssociatedTokenAddressSync(mint, owner, true, program);
    if (this.read(address) === null) {
      const message = new TransactionMessage({
        payerKey: this.faucet.publicKey,
        recentBlockhash: this.blockhash(),
        instructions: [
          createAssociatedTokenAccountIdempotentInstruction(
            this.faucet.publicKey,
            address,
            owner,
            mint,
            program,
          ),
        ],
      }).compileToV0Message();
      const transaction = new VersionedTransaction(message);
      transaction.sign([this.faucet]);
      this.send(Buffer.from(transaction.serialize()));
    }
    const account = this.read(address);
    if (account === null || account.data.length < AccountLayout.span) {
      throw new Error("The token account could not be made.");
    }
    account.data.writeBigUInt64LE(amount, AMOUNT_OFFSET);
    this.write(address, account);
  }

  private balancesOf(addresses: readonly PublicKey[]): Balances {
    const accounts = addresses.map((address) => this.read(address));
    const tokens = accounts.flatMap((account, accountIndex): TokenBalance[] => {
      if (account === null || !isTokenAccount(account)) return [];
      const { mint, owner, amount } = AccountLayout.decode(account.data);
      const decimals = this.read(mint)?.data[DECIMALS_OFFSET] ?? 0;
      const uiAmountString = toDecimal(amount, decimals);
      const uiAmount = Number(uiAmountString);
      return [
        {
          accountIndex,
          mint: mint.toBase58(),
          owner: owner.toBase58(),
          programId: account.owner.toBase58(),
          uiTokenAmount: { amount: amount.toString(), decimals, uiAmount, uiAmountString },
        },
      ];
    });
    return { lamports: accounts.map((account) => Number(account?.lamports ?? 0n)), tokens };
  }

  private send(bytes: Buffer): string {
    const { message } = VersionedTransaction.deserialize(bytes);
    const before = this.balancesOf(message.staticAccountKeys);
    const { err, logs, signature, fee, unitsConsumed, innerInstructions } = this.run(bytes, true);
    if (err !== null) throw new Error(`${JSON.stringify(err)}\n${logs.join("\n")}`);
    const after = this.balancesOf(message.staticAccountKeys);
    this.landed.set(signature, {
      slot: Number(this.slot),
      blockTime: this.now(),
      version: 0,
      transaction: [bytes.toString("base64"), "base64"],
      meta: {
        err: null,
        fee,
        computeUnitsConsumed: unitsConsumed,
        logMessages: logs,
        preBalances: before.lamports,
        postBalances: after.lamports,
        preTokenBalances: before.tokens,
        postTokenBalances: after.tokens,
        innerInstructions: innerInstructions.flatMap((calls, index) =>
          calls.length === 0
            ? []
            : [
                {
                  index,
                  instructions: calls.map((call) => ({
                    ...call,
                    data: bs58.encode(Uint8Array.from(call.data)),
                  })),
                },
              ],
        ),
      },
    });
    for (const [index, key] of message.staticAccountKeys.entries()) {
      // The faucet is this tab's own, and never runs dry.
      if (message.isAccountWritable(index) && !key.equals(this.faucet.publicKey)) {
        this.changed.add(key.toBase58());
      }
    }
    // The next one lands in the next slot, and names a new blockhash.
    this.moveTo(this.slot + 1n);
    return signature;
  }

  // Talking to the runtime

  private withInput<Result>(bytes: Uint8Array, call: (pointer: bigint, length: bigint) => Result) {
    const length = BigInt(bytes.length);
    const pointer = this.runtime.allocate(length);
    new Uint8Array(this.runtime.memory.buffer).set(bytes, Number(pointer));
    try {
      return call(pointer, length);
    } finally {
      this.runtime.release(pointer, length);
    }
  }

  private lastAnswer(): Buffer {
    const start = Number(this.runtime.answer_pointer());
    const end = start + Number(this.runtime.answer_length());
    return Buffer.from(new Uint8Array(this.runtime.memory.buffer).slice(start, end));
  }

  /** Null when there is nothing, which is also what a closed account is. */
  private read(address: PublicKey): Account | null {
    this.withInput(address.toBytes(), (pointer) => this.runtime.get_account(pointer));
    const bytes = this.lastAnswer();
    if (bytes.length === 0) return null;
    const lamports = bytes.readBigUInt64LE(64);
    if (lamports === 0n) return null;
    return {
      owner: new PublicKey(bytes.subarray(32, 64)),
      lamports,
      executable: bytes[72] === 1,
      data: bytes.subarray(ACCOUNT_HEADER),
    };
  }

  private write(address: PublicKey, { owner, lamports, executable, data }: Account): void {
    const header = Buffer.alloc(ACCOUNT_HEADER);
    header.set(address.toBytes(), 0);
    header.set(owner.toBytes(), 32);
    header.writeBigUInt64LE(lamports, 64);
    header[72] = executable ? 1 : 0;
    const isAccepted = this.withInput(Buffer.concat([header, data]), (pointer, length) =>
      this.runtime.set_account(pointer, length),
    );
    if (!isAccepted) {
      throw new Error(`${address.toBase58()} was not accepted: ${this.lastAnswer().toString()}`);
    }
    this.changed.add(address.toBase58());
  }

  private describe(address: PublicKey) {
    const account = this.read(address);
    if (account === null) return null;
    const stored = pack(account);
    return { ...stored, data: [stored.data, "base64"] };
  }

  private blockhash(): string {
    this.runtime.latest_blockhash();
    return new PublicKey(this.lastAnswer()).toBase58();
  }

  private run(transaction: Uint8Array, keep: boolean): RunResult {
    this.withInput(transaction, (pointer, length) =>
      this.runtime.run(pointer, length, keep ? 1 : 0),
    );
    const result: RunResult | { unreadable: string } = JSON.parse(this.lastAnswer().toString());
    if ("unreadable" in result) throw new Error(`Unreadable transaction: ${result.unreadable}`);
    return result;
  }
}

/** Answers `fetch` calls that a web3.js `Connection` makes, without a network. */
export function fetchFrom(chain: Promise<TabChain>): typeof fetch {
  return async (_url, init) => {
    const { id, method, params } = JSON.parse(String(init?.body));
    const open = await chain;
    try {
      return Response.json({ jsonrpc: "2.0", id, result: open.answer(method, params ?? []) });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return Response.json({ jsonrpc: "2.0", id, error: { code: -32_000, message } });
    }
  };
}
