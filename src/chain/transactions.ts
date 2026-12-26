import {
  ComputeBudgetProgram,
  type Keypair,
  type TransactionError,
  type TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import { connection, setLamports } from "./surfpool.ts";

export interface TransactionRequest {
  readonly instructions: readonly TransactionInstruction[];
  readonly sponsor: Keypair;
  readonly signers: readonly Keypair[];
}

/** `code` is a program's custom error number; `name` is a runtime error such as InsufficientFunds. */
export type Refusal =
  | { readonly kind: "program"; readonly programId: string; readonly code: number }
  | { readonly kind: "runtime"; readonly name: string };

export type Verdict =
  | { readonly kind: "allowed"; readonly logs: readonly string[] }
  | { readonly kind: "refused"; readonly refusal: Refusal; readonly logs: readonly string[] };

export interface SentTransaction {
  readonly signature: string;
  readonly slot: number;
}

const COMPUTE_LIMIT = 1_000_000;
const CONFIRM_TIMEOUT_MS = 15_000;

const KEY_LAMPORTS = 1_000_000_000n;
const knownKeys = new Set<string>();

/**
 * Keys made here have no account anywhere, and the fork asks mainnet about a missing account every
 * time. That is slow, and runs into the public RPC's limits. So each key gets an account once.
 */
async function introduce({ signers }: TransactionRequest): Promise<void> {
  for (const { publicKey } of signers) {
    const address = publicKey.toBase58();
    if (knownKeys.has(address)) continue;
    await setLamports(publicKey, KEY_LAMPORTS);
    knownKeys.add(address);
  }
}

async function compile(request: TransactionRequest): Promise<VersionedTransaction> {
  await introduce(request);
  const { blockhash } = await connection.getLatestBlockhash();
  const message = new TransactionMessage({
    payerKey: request.sponsor.publicKey,
    recentBlockhash: blockhash,
    instructions: [
      ComputeBudgetProgram.setComputeUnitLimit({ units: COMPUTE_LIMIT }),
      ...request.instructions,
    ],
  }).compileToV0Message();
  const transaction = new VersionedTransaction(message);
  transaction.sign([request.sponsor, ...request.signers]);
  return transaction;
}

const FAILED_PROGRAM = /^Program (\w+) failed: /;

function toRefusal(error: TransactionError | string, logs: readonly string[]): Refusal {
  if (typeof error === "object" && "InstructionError" in error) {
    const [, detail]: unknown[] = Array.isArray(error.InstructionError)
      ? error.InstructionError
      : [];
    if (typeof detail === "object" && detail !== null && "Custom" in detail) {
      // The innermost failing program is logged first; its callers only pass its error on.
      const programId = logs.map((line) => FAILED_PROGRAM.exec(line)?.[1]).find(Boolean) ?? "";
      return { kind: "program", programId, code: Number(detail.Custom) };
    }
    if (typeof detail === "string") return { kind: "runtime", name: detail };
  }
  return { kind: "runtime", name: typeof error === "string" ? error : JSON.stringify(error) };
}

async function check(transaction: VersionedTransaction): Promise<Verdict> {
  const { value } = await connection.simulateTransaction(transaction, { sigVerify: false });
  const logs = value.logs ?? [];
  return value.err === null
    ? { kind: "allowed", logs }
    : { kind: "refused", refusal: toRefusal(value.err, logs), logs };
}

/** Ask the real program what would happen, without changing anything. */
export async function simulate(request: TransactionRequest): Promise<Verdict> {
  return check(await compile(request));
}

/** Simulate, and only if the program agrees, send and wait until the transaction is processed. */
export async function execute(
  request: TransactionRequest,
): Promise<{ readonly verdict: Verdict; readonly sent: SentTransaction | null }> {
  const transaction = await compile(request);
  const verdict = await check(transaction);
  if (verdict.kind === "refused") return { verdict, sent: null };

  const signature = await connection.sendRawTransaction(transaction.serialize(), {
    skipPreflight: true,
  });
  const deadline = Date.now() + CONFIRM_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const status = (await connection.getSignatureStatuses([signature])).value[0];
    if (status) {
      return status.err === null
        ? { verdict, sent: { signature, slot: status.slot } }
        : {
            verdict: { kind: "refused", refusal: toRefusal(status.err, []), logs: [] },
            sent: null,
          };
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("The local chain did not confirm the transaction. Is surfpool still running?");
}
