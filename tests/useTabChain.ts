import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { vi } from "vitest";
import { TabChain } from "../src/chain/tabChain.ts";

const CHAIN = resolve(import.meta.dirname, "../src/chain");

// Runs before each test file is imported. There is no web server here to load these from.
vi.mock("../src/chain/tabAssets.ts", () => ({
  canRunHere: () => true,
  openTabChain: async () =>
    TabChain.open(
      await WebAssembly.compile(readFileSync(`${CHAIN}/runtime.wasm`)),
      JSON.parse(readFileSync(`${CHAIN}/accounts.json`, "utf8")),
    ),
}));
