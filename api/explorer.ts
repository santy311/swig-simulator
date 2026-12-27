import { inflateRawSync } from "node:zlib";
import { ed25519 } from "@noble/curves/ed25519";
import { type VersionedMessage, VersionedTransaction } from "@solana/web3.js";
import bs58 from "bs58";
import type { LandedTransaction } from "../src/chain/landed.ts";

/**
 * Answers Solana Explorer about one transaction. The chain it landed on is in a visitor's browser,
 * where Explorer cannot ask, so the link to Explorer brings the transaction along as `t`. This only
 * unpacks it: nothing is stored, and it knows nothing that the link does not say.
 *
 * Who may call it, and how often, is decided before it runs: see `vercel.json` and the README.
 */

const EXPLORER = "https://explorer.solana.com";

const LONGEST_LINK = 8_000;
const LONGEST_QUESTION = 8_000;
/** Unpacked. A few bytes can unpack into gigabytes. */
const LARGEST_TRANSACTION = 100_000;

/** Of no real network, so that Explorer does not take this for one. */
const GENESIS_HASH = "3xr7JVAiUoSk42LTqwxH5YYN5DF1GkoYYooncquntFyz";
const SLOTS_PER_EPOCH = 432_000;
const METHOD_NOT_FOUND = -32_601;

const HEADERS = {
  "access-control-allow-origin": EXPLORER,
  "access-control-allow-headers": "content-type, solana-client",
  "access-control-max-age": "86400",
  "cache-control": "no-store",
};

function refuse(status: number, message: string): Response {
  return Response.json({ message }, { status, headers: HEADERS });
}

interface Landed {
  readonly record: LandedTransaction;
  readonly transaction: VersionedTransaction;
  readonly signature: string;
}

/** Throws when the link was not made by this app, or was changed. */
function unpack(link: string): Landed {
  const text = inflateRawSync(Buffer.from(link, "base64url"), {
    maxOutputLength: LARGEST_TRANSACTION,
  }).toString();
  const record: LandedTransaction = JSON.parse(text);
  const transaction = VersionedTransaction.deserialize(
    Buffer.from(record.transaction[0], "base64"),
  );
  // Without this, a link could claim that someone signed what they never saw.
  const { message, signatures } = transaction;
  const signed = message.serialize();
  const signers = message.staticAccountKeys.slice(0, message.header.numRequiredSignatures);
  const isSigned =
    signers.length > 0 &&
    signers.every((signer, index) => {
      const signature = signatures[index];
      return signature !== undefined && ed25519.verify(signature, signed, signer.toBytes());
    });
  if (!isSigned) throw new Error("A signature is missing or wrong.");
  return { record, transaction, signature: bs58.encode(signatures[0] ?? new Uint8Array()) };
}

/** The same transaction with addresses written out, which RPCs call `jsonParsed`. */
function writeOut({ record, transaction }: Landed) {
  const { message, signatures } = transaction;
  const addresses = message.staticAccountKeys.map((key) => key.toBase58());
  const instruction = (
    call: { programIdIndex: number; accounts: readonly number[]; data: string },
    stackHeight: number,
  ) => ({
    programId: addresses[call.programIdIndex],
    accounts: call.accounts.map((index) => addresses[index]),
    data: call.data,
    stackHeight,
  });
  return {
    ...record,
    transaction: {
      signatures: signatures.map((signature) => bs58.encode(signature)),
      message: {
        accountKeys: accountsOf(message),
        recentBlockhash: message.recentBlockhash,
        instructions: message.compiledInstructions.map((call) =>
          instruction(
            {
              programIdIndex: call.programIdIndex,
              accounts: call.accountKeyIndexes,
              data: bs58.encode(call.data),
            },
            1,
          ),
        ),
        addressTableLookups: [],
      },
    },
    meta: {
      ...record.meta,
      innerInstructions: record.meta.innerInstructions.map(({ index, instructions }) => ({
        index,
        instructions: instructions.map((call) => instruction(call, call.stackHeight)),
      })),
    },
  };
}

function accountsOf(message: VersionedMessage) {
  return message.staticAccountKeys.map((key, index) => ({
    pubkey: key.toBase58(),
    signer: message.isAccountSigner(index),
    writable: message.isAccountWritable(index),
    source: "transaction",
  }));
}

/** What Explorer asks for on a transaction's page. Undefined for anything else. */
function answer(landed: Landed, method: string, params: readonly unknown[]): unknown {
  const { record, signature } = landed;
  const [first, options] = params;
  const context = { slot: record.slot };
  switch (method) {
    case "getTransaction": {
      if (first !== signature) return null;
      const isWrittenOut = (options as { encoding?: string })?.encoding === "jsonParsed";
      return isWrittenOut ? writeOut(landed) : record;
    }
    case "getSignatureStatuses":
      return {
        context,
        value: (first as unknown[]).map((asked) =>
          asked === signature
            ? {
                slot: record.slot,
                confirmations: null,
                err: null,
                status: { Ok: null },
                confirmationStatus: "finalized",
              }
            : null,
        ),
      };
    // What accounts hold now is only known in the visitor's browser.
    case "getAccountInfo":
      return { context, value: null };
    case "getMultipleAccounts":
      return { context, value: (first as unknown[]).map(() => null) };
    case "getGenesisHash":
      return GENESIS_HASH;
    case "getFirstAvailableBlock":
      return 0;
    case "getEpochSchedule":
      return {
        slotsPerEpoch: SLOTS_PER_EPOCH,
        leaderScheduleSlotOffset: SLOTS_PER_EPOCH,
        warmup: false,
        firstNormalEpoch: 0,
        firstNormalSlot: 0,
      };
    case "getEpochInfo":
      return {
        absoluteSlot: record.slot,
        blockHeight: record.slot,
        epoch: Math.floor(record.slot / SLOTS_PER_EPOCH),
        slotIndex: record.slot % SLOTS_PER_EPOCH,
        slotsInEpoch: SLOTS_PER_EPOCH,
        transactionCount: null,
      };
    default:
      return undefined;
  }
}

async function reply(request: Request): Promise<Response> {
  if (request.headers.get("origin") !== EXPLORER) return refuse(403, "Only for Solana Explorer.");
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: HEADERS });
  if (request.method !== "POST") return refuse(405, "Only POST.");
  const link = new URL(request.url).searchParams.get("t") ?? "";
  if (link.length > LONGEST_LINK) return refuse(414, "The link is too long.");
  const question = await request.text();
  if (question.length > LONGEST_QUESTION) return refuse(413, "The question is too long.");
  try {
    const { id, method, params } = JSON.parse(question);
    const result = answer(unpack(link), method, params ?? []);
    const body =
      result === undefined
        ? { error: { code: METHOD_NOT_FOUND, message: `Not answered here: ${method}` } }
        : { result };
    return Response.json({ jsonrpc: "2.0", id, ...body }, { headers: HEADERS });
  } catch {
    return refuse(400, "This link does not hold a transaction, or the question makes no sense.");
  }
}

export default { fetch: reply };
