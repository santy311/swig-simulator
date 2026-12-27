import { readFileSync } from "node:fs";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";
import explorer from "../api/explorer.ts";
import { tryNow } from "../src/app/guide.ts";
import { USDC } from "../src/app/tokens.ts";
import { changeForm, EXAMPLES, latest, letIn, start, useFakeStorage } from "./simulator.ts";

useFakeStorage();

const SITE = "https://explorer.solana.com";
/** The transaction that Explorer was showing when these were recorded. */
const RECORDED =
  "3o6RBk8KRNMcmn6i5kTLei2NS2YcVWHhnAPPiwizcB2MYR1XcQ4bTCjuhJiiHcZQFNDawXDUvFDrdfQF38gjjAeQ";
/** Everything that Explorer asked an RPC while it opened one transaction, in its own words. */
const QUESTIONS = readFileSync(`${import.meta.dirname}/fixtures/explorer-questions.json`, "utf8");

interface Question {
  readonly method: string;
  readonly params: readonly unknown[];
}

function questionsAbout(signature: string): Question[] {
  return JSON.parse(QUESTIONS.replaceAll(RECORDED, signature));
}

function send(link: string, body: unknown, headers: Record<string, string> = { origin: SITE }) {
  return explorer.fetch(
    new Request(`http://localhost/api/explorer?t=${link}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    }),
  );
}

async function ask(link: string, method: string, ...params: readonly unknown[]) {
  const response = await send(link, { jsonrpc: "2.0", id: "1", method, params });
  expect(response.status).toBe(200);
  return (await response.json()).result;
}

function lastLink(): { signature: string; packed: string } {
  const { outcome } = latest();
  if (outcome.kind !== "allowed" || outcome.packed === undefined) throw new Error("Not sent.");
  return { signature: outcome.signature, packed: outcome.packed };
}

const WRITTEN_OUT = { encoding: "jsonParsed", maxSupportedTransactionVersion: 0 };

/** Opens a link, changes what is in it, and closes it again. */
function forge(packed: string, change: (text: string) => string): string {
  const text = inflateRawSync(Buffer.from(packed, "base64url")).toString();
  return deflateRawSync(change(text)).toString("base64url");
}

describe("a payment's link to Explorer", () => {
  let signature: string;
  let packed: string;

  beforeAll(async () => {
    await start("shop");
    await tryNow(1);
    ({ signature, packed } = lastLink());
  });

  it("answers everything that Explorer asks", async () => {
    for (const question of questionsAbout(signature)) {
      const response = await send(packed, { jsonrpc: "2.0", id: "1", ...question });
      const body = await response.json();
      expect([question.method, response.status, "result" in body]).toEqual([
        question.method,
        200,
        true,
      ]);
    }
  });

  it("shows the money that moved", async () => {
    const { meta, transaction } = await ask(packed, "getTransaction", signature, WRITTEN_OUT);
    const amounts = (balances: { mint: string; uiTokenAmount: { uiAmountString: string } }[]) =>
      balances.map(({ mint, uiTokenAmount }) => [mint, uiTokenAmount.uiAmountString]).sort();
    const usdc = USDC.mint;
    expect(amounts(meta.preTokenBalances)).toEqual([
      [usdc, "0"],
      [usdc, "5000"],
    ]);
    expect(amounts(meta.postTokenBalances)).toEqual([
      [usdc, "4995"],
      [usdc, "5"],
    ]);
    expect(meta.postBalances[0]).toBe(meta.preBalances[0] - meta.fee);
    expect(transaction.signatures[0]).toBe(signature);
    expect(meta.innerInstructions.length).toBeGreaterThan(0);
  });

  it.runIf(import.meta.env.VITE_RPC_URL)("says the same as a real RPC", async () => {
    const response = await fetch(String(import.meta.env.VITE_RPC_URL), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getTransaction",
        params: [signature, { ...WRITTEN_OUT, commitment: "confirmed" }],
      }),
    });
    const real = (await response.json()).result;
    const ours = await ask(packed, "getTransaction", signature, WRITTEN_OUT);
    expect(ours.transaction.signatures).toEqual(real.transaction.signatures);
    expect(ours.transaction.message.accountKeys).toEqual(real.transaction.message.accountKeys);
    const programs = (calls: { programId: string }[]) => calls.map((call) => call.programId);
    expect(programs(ours.transaction.message.instructions)).toEqual(
      programs(real.transaction.message.instructions),
    );
    const { innerInstructions: _ours, loadedAddresses: _none, ...ourMeta } = ours.meta;
    const { innerInstructions: _real, ...realMeta } = real.meta;
    expect(ourMeta).toEqual(realMeta);
    expect([ours.slot, ours.version]).toEqual([real.slot, real.version]);
  });

  it("knows no other transaction", async () => {
    expect(await ask(packed, "getTransaction", RECORDED, WRITTEN_OUT)).toBeNull();
    const { value } = await ask(packed, "getSignatureStatuses", [RECORDED, signature]);
    expect([value[0], value[1].confirmationStatus]).toEqual([null, "finalized"]);
  });

  const question = { jsonrpc: "2.0", id: "1", method: "getGenesisHash", params: [] };

  it("is only for Explorer", async () => {
    expect((await send(packed, question, { origin: "https://example.com" })).status).toBe(403);
    expect((await send(packed, question, {})).status).toBe(403);
  });

  it("is not a page that can be opened", async () => {
    const url = `http://localhost/api/explorer?t=${packed}`;
    const response = await explorer.fetch(new Request(url, { headers: { origin: SITE } }));
    expect(response.status).toBe(405);
  });

  it("cannot claim that someone signed something else", async () => {
    const forged = forge(packed, (text) => {
      const record = JSON.parse(text);
      const bytes = Buffer.from(record.transaction[0], "base64");
      // The last bytes are what the program is told to do.
      bytes.writeUInt8((bytes.at(-5) ?? 0) ^ 1, bytes.length - 5);
      return JSON.stringify({ ...record, transaction: [bytes.toString("base64"), "base64"] });
    });
    expect((await send(forged, question)).status).toBe(400);
  });

  it.each([
    ["nothing", "", 400],
    ["nonsense", "nonsense", 400],
    ["no transaction", deflateRawSync("{}").toString("base64url"), 400],
    [
      "something that unpacks into 5 MB",
      deflateRawSync(Buffer.alloc(5e6)).toString("base64url"),
      400,
    ],
    ["far too much", "a".repeat(8_001), 414],
  ])("refuses a link with %s", async (_what, link, status) => {
    expect((await send(link, question)).status).toBe(status);
  });

  it("refuses a question that is too long", async () => {
    expect((await send(packed, { ...question, params: ["a".repeat(8_000)] })).status).toBe(413);
  });

  it("does not answer what Explorer has no need for", async () => {
    const response = await send(packed, { ...question, method: "sendTransaction" });
    expect((await response.json()).error.code).toBe(-32_601);
  });
});

describe("links", () => {
  it.each(EXAMPLES)("are short enough for all that $name does", async ({ id }) => {
    await start();
    const roleId = await letIn(id);
    const joined = lastLink();
    expect((await send(joined.packed, { id: 1, method: "getGenesisHash" })).status).toBe(200);
    changeForm(roleId, {});
    await tryNow(roleId);
    if (latest().outcome.kind !== "allowed") return;
    expect((await send(lastLink().packed, { id: 1, method: "getGenesisHash" })).status).toBe(200);
  });
});
