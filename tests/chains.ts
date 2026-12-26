import type { ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { PublicKey } from "@solana/web3.js";
import { findSurfpool, startChain } from "../scripts/chain.ts";

/**
 * One offline chain per test worker, loaded with real mainnet accounts. Time travel moves a whole
 * chain, so sharing one would make tests interfere with each other and with the running app.
 */
export const WORKERS = 4;
export const rpcPortOf = (worker: number) => 9100 + worker * 10;

const SNAPSHOT = resolve(import.meta.dirname, "../.surfpool/mainnet-accounts.json");
const MAINNET = process.env.SURFPOOL_DATASOURCE_RPC_URL ?? "https://api.mainnet-beta.solana.com";
const FAST_SLOT_MS = 50;

const ACCOUNTS = [
  "swigypWHEksbC64pWKwah1WTeh9JXwx8H1rJHLdbQMB",
  "mnoopTCrg4p8ry25e4bcWA9XZjbNjMTfgYVGGEdRsf3",
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
  "he1iusunGwqrNtafDtLdhsUQDFvo13z9sUa36PauBtk",
];

async function rpc(url: string, method: string, params: readonly unknown[]): Promise<unknown> {
  const response = await fetch(url, {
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

const UPGRADEABLE_LOADER = "BPFLoaderUpgradeab1e11111111111111111111111";

interface StoredAccount {
  readonly lamports: number;
  readonly owner: string;
  readonly executable: boolean;
  readonly rentEpoch: number;
  readonly data: string;
}

function toStoredAccount(value: unknown): StoredAccount {
  if (typeof value !== "object" || value === null) throw new Error("Missing mainnet account.");
  const { lamports, owner, executable, data } = value as Record<string, unknown>;
  if (typeof lamports !== "number" || typeof owner !== "string" || !Array.isArray(data)) {
    throw new Error("Unexpected account shape from the mainnet RPC.");
  }
  return { lamports, owner, executable: executable === true, rentEpoch: 0, data: String(data[0]) };
}

async function fetchAccounts(addresses: readonly string[]): Promise<[string, StoredAccount][]> {
  const result = await rpc(MAINNET, "getMultipleAccounts", [addresses, { encoding: "base64" }]);
  const values =
    typeof result === "object" && result !== null && "value" in result ? result.value : [];
  if (!Array.isArray(values)) throw new Error("Unexpected response from the mainnet RPC.");
  return addresses.map((address, i) => [address, toStoredAccount(values[i])]);
}

/** Saved once; delete `.surfpool/mainnet-accounts.json` to test against a newer Swig release. */
async function ensureSnapshot(): Promise<void> {
  if (existsSync(SNAPSHOT)) return;
  const accounts = await fetchAccounts(ACCOUNTS);
  // An upgradeable program account only points at the account that holds its code.
  const programData = accounts
    .filter(([, account]) => account.owner === UPGRADEABLE_LOADER)
    .map(([, account]) =>
      new PublicKey(Buffer.from(account.data, "base64").subarray(4, 36)).toBase58(),
    );
  const code = await fetchAccounts(programData);
  mkdirSync(dirname(SNAPSHOT), { recursive: true });
  writeFileSync(SNAPSHOT, JSON.stringify(Object.fromEntries([...accounts, ...code])));
}

const PROGRAM_DATA_TAG = 3;

/** A program does not exist before the slot it was deployed in, so start each chain after that. */
function lastDeploySlot(): number {
  const accounts: unknown = JSON.parse(readFileSync(SNAPSHOT, "utf8"));
  if (typeof accounts !== "object" || accounts === null) throw new Error("Unreadable snapshot.");
  const slots = Object.values(accounts).map((account: StoredAccount) => {
    const start = Buffer.from(account.data.slice(0, 64), "base64");
    const holdsCode =
      account.owner === UPGRADEABLE_LOADER && start.readUInt32LE(0) === PROGRAM_DATA_TAG;
    return holdsCode ? Number(start.readBigUInt64LE(4)) : 0;
  });
  return Math.max(...slots);
}

async function waitUntilReady(url: string, chain: ChildProcess): Promise<void> {
  const deadline = Date.now() + 10_000;
  for (;;) {
    try {
      await rpc(url, "getHealth", []);
      return;
    } catch (error) {
      if (chain.exitCode !== null || Date.now() > deadline) throw error;
      await new Promise((done) => setTimeout(done, 100));
    }
  }
}

export default async function setup(): Promise<() => void> {
  await ensureSnapshot();
  const surfpool = await findSurfpool();
  const start = lastDeploySlot() + 1_000_000;
  const chains = Array.from({ length: WORKERS }, (_, i) => {
    const rpcPort = rpcPortOf(i + 1);
    const ports = { rpc: rpcPort, ws: rpcPort + 1, tpu: rpcPort + 2 };
    const source = ["--offline", "--snapshot", SNAPSHOT];
    return {
      url: `http://127.0.0.1:${rpcPort}`,
      process: startChain(surfpool, ports, FAST_SLOT_MS, source),
    };
  });
  const stop = () => {
    for (const chain of chains) chain.process.kill("SIGKILL");
  };
  try {
    await Promise.all(
      chains.map(async (chain) => {
        await waitUntilReady(chain.url, chain.process);
        await rpc(chain.url, "surfnet_timeTravel", [{ absoluteSlot: start }]);
      }),
    );
  } catch (error) {
    stop();
    throw error;
  }
  return stop;
}
