import { vi } from "vitest";
import { rpcPortOf } from "./chains.ts";

// Runs before each test file is imported, so src/chain/connection.ts connects to this worker's chain.
vi.stubEnv("VITE_RPC_URL", `http://127.0.0.1:${rpcPortOf(Number(process.env.VITEST_POOL_ID))}`);
