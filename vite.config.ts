import { text } from "node:stream/consumers";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import { WEB_PORT } from "./src/chain/config.ts";
import { WORKERS } from "./tests/chains.ts";

/** Vite does not run Vercel functions, so this lets `pnpm dev` answer for the one we have. */
const explorerFunction: Plugin = {
  name: "explorer-function",
  configureServer(server) {
    server.middlewares.use("/api/explorer", async (request, response) => {
      const { default: explorer } = await server.ssrLoadModule("/api/explorer.ts");
      const answer: Response = await explorer.fetch(
        new Request(`http://localhost${request.originalUrl}`, {
          method: request.method,
          headers: { origin: request.headers.origin ?? "" },
          body: request.method === "POST" ? await text(request) : undefined,
        }),
      );
      response.writeHead(answer.status, Object.fromEntries(answer.headers));
      response.end(await answer.text());
    });
  },
};

export default defineConfig({
  plugins: [react(), explorerFunction],
  // By itself Vite may only listen on IPv6, and then 127.0.0.1 is refused.
  server: {
    host: "127.0.0.1",
    port: WEB_PORT,
    strictPort: true,
    cors: { origin: "https://explorer.solana.com" },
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
