import { type ChildProcess, spawn } from "node:child_process";
import { startMainnetFork } from "./chain.ts";

/** One command for everything: the mainnet fork and the web app. Stopping one stops both. */
const chain = await startMainnetFork();
const web = spawn("pnpm", ["exec", "vite"], { stdio: "inherit" });

const both: readonly ChildProcess[] = [chain, web];
const stop = () => {
  for (const child of both) child.kill("SIGTERM");
};
for (const child of both) child.on("exit", stop);
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
