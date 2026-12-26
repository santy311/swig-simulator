import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

/** SBPF v3 programs such as Swig fail with `InvalidProgramForExecution` on older releases. */
const MINIMUM_SURFPOOL = "1.12.0";

const WORK_DIR = resolve(import.meta.dirname, "../.surfpool");
const RELEASES = "https://github.com/solana-foundation/surfpool/releases/download";

/** Published SHA-256 of each `MINIMUM_SURFPOOL` release archive. Update both together. */
const ARCHIVE_SHA256: Record<string, string> = {
  "darwin-arm64": "6a82037f89f3c324559ca1fdc0c2687d62ea71560c0ccf63037c09531d468d0e",
  "darwin-x64": "992fabc841301244a964a917110186aea4df6a938706775bd221912de6d4b007",
  "linux-x64": "a575087a7e8c432510dd7bdd4b53fb4dcfc7a5dc28ae48420c21534ea689f306",
};

function versionOf(binary: string): string | null {
  const { stdout } = spawnSync(binary, ["--version"], { encoding: "utf8" });
  return /\d+\.\d+\.\d+/.exec(stdout ?? "")?.[0] ?? null;
}

function isRecentEnough(version: string | null): boolean {
  return version !== null && version.localeCompare(MINIMUM_SURFPOOL, "en", { numeric: true }) >= 0;
}

/**
 * Use the installed surfpool when it is new enough. Otherwise keep a private copy of the official
 * release inside this project, leaving the installed one alone.
 */
export async function findSurfpool(): Promise<string> {
  const installed = process.env.SURFPOOL_BIN ?? "surfpool";
  if (isRecentEnough(versionOf(installed))) return installed;

  const directory = join(WORK_DIR, `surfpool-${MINIMUM_SURFPOOL}`);
  const binary = join(directory, "surfpool");
  if (existsSync(binary)) return binary;

  const platform = `${process.platform}-${process.arch}`;
  const expected = ARCHIVE_SHA256[platform];
  if (expected === undefined) {
    throw new Error(
      `Install surfpool ${MINIMUM_SURFPOOL} or newer, or set SURFPOOL_BIN. There is no ready-made build for ${platform}.`,
    );
  }
  console.log(`Downloading surfpool ${MINIMUM_SURFPOOL} into .surfpool (about 32 MB)…`);
  const response = await fetch(`${RELEASES}/v${MINIMUM_SURFPOOL}/surfpool-${platform}.tar.gz`);
  if (!response.ok) throw new Error(`Could not download surfpool: HTTP ${response.status}`);
  const archive = Buffer.from(await response.arrayBuffer());
  if (createHash("sha256").update(archive).digest("hex") !== expected) {
    throw new Error("The surfpool download does not match its published checksum.");
  }
  mkdirSync(directory, { recursive: true });
  const archivePath = join(directory, "surfpool.tar.gz");
  writeFileSync(archivePath, archive);
  const unpacked = spawnSync("tar", ["-xzf", archivePath, "-C", directory]);
  if (unpacked.status !== 0) throw new Error("Could not unpack the surfpool download.");
  return binary;
}

export function startChain(
  surfpool: string,
  ports: { readonly rpc: number; readonly ws: number; readonly tpu: number },
  slotMs: number,
  accountsFile: string,
): ChildProcess {
  return spawn(
    surfpool,
    [
      "start",
      ...["--port", String(ports.rpc), "--ws-port", String(ports.ws)],
      ...["--tpu-quic-port", String(ports.tpu)],
      ...["--slot-time", String(slotMs), "--log-level", "warn"],
      ...["--log-path", join(WORK_DIR, "logs", String(ports.rpc))],
      ...["--no-tui", "--no-studio", "--no-deploy"],
      ...["--offline", "--snapshot", accountsFile],
    ],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
}
