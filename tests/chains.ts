import type { ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { firstSlotFor } from "../src/chain/tabChain.ts";
import { findSurfpool, startChain } from "./surfpool.ts";

/**
 * One offline chain per test worker, loaded with real mainnet accounts. Time travel moves a whole
 * chain, so sharing one would make tests interfere with each other and with the running app.
 */
export const WORKERS = 4;
export const rpcPortOf = (worker: number) => 9100 + worker * 10;

const ACCOUNTS = resolve(import.meta.dirname, "../src/chain/accounts.json");
const FAST_SLOT_MS = 50;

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
  const surfpool = await findSurfpool();
  const start = Number(firstSlotFor(JSON.parse(readFileSync(ACCOUNTS, "utf8"))));
  const chains = Array.from({ length: WORKERS }, (_, i) => {
    const rpcPort = rpcPortOf(i + 1);
    const ports = { rpc: rpcPort, ws: rpcPort + 1, tpu: rpcPort + 2 };
    return {
      url: `http://127.0.0.1:${rpcPort}`,
      process: startChain(surfpool, ports, FAST_SLOT_MS, ACCOUNTS),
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
