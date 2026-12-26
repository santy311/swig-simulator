import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { PublicKey } from "@solana/web3.js";
import type { StoredAccount } from "../src/chain/tabChain.ts";

/**
 * Copies the mainnet accounts that the simulator's chain starts with, the Swig program among them.
 * Run it with `pnpm accounts` to simulate a newer release of Swig, then run the tests.
 */
const MAINNET = process.env.MAINNET_RPC_URL ?? "https://api.mainnet-beta.solana.com";
const FILE = resolve(import.meta.dirname, "../src/chain/accounts.json");
const UPGRADEABLE_LOADER = "BPFLoaderUpgradeab1e11111111111111111111111";

const ADDRESSES = [
  // Programs: Swig, the stand-in for a login or multisig, and Memo.
  "swigypWHEksbC64pWKwah1WTeh9JXwx8H1rJHLdbQMB",
  "mnoopTCrg4p8ry25e4bcWA9XZjbNjMTfgYVGGEdRsf3",
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
  // Tokens: USDC, PYUSD, USDT, JUP and BONK.
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
  "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
  "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  // The validator that the examples stake with.
  "he1iusunGwqrNtafDtLdhsUQDFvo13z9sUa36PauBtk",
];

interface RpcAccount {
  readonly lamports: number;
  readonly owner: string;
  readonly executable: boolean;
  readonly data: readonly [string, "base64"];
}

async function fetchAccounts(addresses: readonly string[]): Promise<[string, StoredAccount][]> {
  const response = await fetch(MAINNET, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "getMultipleAccounts",
      params: [addresses, { encoding: "base64" }],
    }),
  });
  if (!response.ok) throw new Error(`Mainnet answered HTTP ${response.status}.`);
  const { result }: { result: { value: readonly (RpcAccount | null)[] } } = await response.json();
  return addresses.map((address, index) => {
    const account = result.value[index];
    if (account == null) throw new Error(`${address} is not on mainnet.`);
    const { lamports, owner, executable, data } = account;
    // Surfpool loads the same file, and asks for `rentEpoch`.
    return [address, { lamports, owner, executable, rentEpoch: 0, data: data[0] }];
  });
}

const accounts = await fetchAccounts(ADDRESSES);
// An upgradeable program's account only points at the account that holds its code.
const code = accounts
  .filter(([, account]) => account.owner === UPGRADEABLE_LOADER)
  .map(([, { data }]) => new PublicKey(Buffer.from(data, "base64").subarray(4, 36)).toBase58());
const all = Object.fromEntries([...accounts, ...(await fetchAccounts(code))]);
writeFileSync(FILE, `${JSON.stringify(all)}\n`);
console.log(`Saved ${Object.keys(all).length} accounts.`);
