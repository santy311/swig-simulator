import { Connection, PublicKey } from "@solana/web3.js";
import type { LandedTransaction } from "./landed.ts";
import { openTabChain } from "./tabAssets.ts";
import { type ChainState, fetchFrom, type TabChain } from "./tabChain.ts";

/** Tests also run against a surfpool, to check the chain in this tab. The app never sets this. */
const SURFPOOL_URL = import.meta.env.VITE_RPC_URL;
const RPC_URL = SURFPOOL_URL ?? "http://this-tab.invalid";
let tab: TabChain | null = null;

async function openTab(): Promise<TabChain> {
  tab = await openTabChain();
  return tab;
}

const ask = SURFPOOL_URL === undefined ? fetchFrom(openTab()) : fetch;

export const connection = new Connection(RPC_URL, {
  commitment: "processed",
  fetch: ask,
  disableRetryOnRateLimit: true,
});

const CLOCK_SYSVAR = new PublicKey("SysvarC1ock11111111111111111111111111111111");
const CLOCK_WAIT_MS = 15_000;

export interface ChainClock {
  readonly slot: bigint;
  readonly epoch: bigint;
  /** Unix seconds. */
  readonly time: number;
}

/** What the program sees as "now". `getSlot` can run ahead of it right after time travel. */
export async function readClock(): Promise<ChainClock> {
  const account = await connection.getAccountInfo(CLOCK_SYSVAR);
  if (account === null) throw new Error("The chain has no clock account.");
  return {
    slot: account.data.readBigUInt64LE(0),
    epoch: account.data.readBigUInt64LE(16),
    time: Number(account.data.readBigInt64LE(32)),
  };
}

/** For what the connection has no method for, or would take apart. */
async function call(method: string, params: readonly unknown[]): Promise<unknown> {
  const response = await ask(RPC_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const body: unknown = await response.json();
  if (typeof body !== "object" || body === null || !("result" in body)) {
    throw new Error(`${method} failed: ${JSON.stringify(body)}`);
  }
  return body.result;
}

/** Null when it did not land. */
export async function readTransaction(signature: string): Promise<LandedTransaction | null> {
  const options = {
    encoding: "base64",
    commitment: "confirmed",
    maxSupportedTransactionVersion: 0,
  };
  return (await call("getTransaction", [signature, options])) as LandedTransaction | null;
}

/**
 * Move the chain forward by `slots`. Surfpool answers before the clock account catches up, so a
 * transaction sent straight away would still run in the past: wait until programs see the new slot.
 */
export async function travel(slots: bigint): Promise<ChainClock> {
  const target = (await readClock()).slot + slots;
  await call("surfnet_timeTravel", [{ absoluteSlot: Number(target) }]);
  const deadline = Date.now() + CLOCK_WAIT_MS;
  for (;;) {
    const clock = await readClock();
    if (clock.slot >= target) return clock;
    if (Date.now() > deadline) throw new Error("The chain did not reach the requested time.");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

export async function setLamports(address: PublicKey, lamports: bigint): Promise<void> {
  await call("surfnet_setAccount", [address.toBase58(), { lamports: Number(lamports) }]);
}

export async function setTokenBalance(
  owner: PublicKey,
  mint: PublicKey,
  amount: bigint,
  tokenProgram: PublicKey,
): Promise<void> {
  await call("surfnet_setTokenAccount", [
    owner.toBase58(),
    mint.toBase58(),
    { amount: Number(amount) },
    tokenProgram.toBase58(),
  ]);
}

/** What to remember of the chain in this tab. A surfpool remembers by itself. */
export function readChain(): ChainState | null {
  return tab?.state() ?? null;
}

export function restoreChain(state: ChainState | null): void {
  if (state !== null) tab?.restore(state);
}
