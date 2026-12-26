import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { WEB_PORT } from "./src/chain/config.ts";
import { WORKERS } from "./tests/chains.ts";

export default defineConfig({
  plugins: [react()],
  // By itself Vite may only listen on IPv6, and then 127.0.0.1 is refused.
  server: {
    host: "127.0.0.1",
    port: WEB_PORT,
    strictPort: true,
    watch: { ignored: ["**/runtime/**"] },
  },
  test: {
    testTimeout: 30_000,
    maxWorkers: WORKERS,
    // The same tests on the chain that the app uses, and on surfpool to check that chain.
    projects: [
      { extends: true, test: { name: "tab", setupFiles: "tests/useTabChain.ts" } },
      {
        extends: true,
        test: {
          name: "surfpool",
          globalSetup: "tests/chains.ts",
          setupFiles: "tests/useWorkerChain.ts",
        },
      },
    ],
  },
});
