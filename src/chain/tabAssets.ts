import accountsUrl from "./accounts.json?url";
import runtimeUrl from "./runtime.wasm?url";
import { type StoredAccount, TabChain } from "./tabChain.ts";

/** An empty module with 64-bit memory, which Safari does not support yet. */
const NEEDS_MEMORY64 = Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0, 5, 3, 1, 4, 1);

export function canRunHere(): boolean {
  return WebAssembly.validate(NEEDS_MEMORY64);
}

export async function openTabChain(): Promise<TabChain> {
  const [module, accounts] = await Promise.all([
    WebAssembly.compileStreaming(fetch(runtimeUrl)),
    fetch(accountsUrl).then((response): Promise<Record<string, StoredAccount>> => response.json()),
  ]);
  return TabChain.open(module, accounts);
}
