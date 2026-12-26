import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { WEB_PORT } from "./src/chain/config.ts";
import { WORKERS } from "./tests/chains.ts";

export default defineConfig({
  plugins: [react()],
  // By itself Vite may only listen on IPv6, and then 127.0.0.1 is refused.
  server: { host: "127.0.0.1", port: WEB_PORT, strictPort: true },
  test: {
    globalSetup: "tests/chains.ts",
    setupFiles: "tests/useWorkerChain.ts",
    maxWorkers: WORKERS,
    testTimeout: 30_000,
  },
});
