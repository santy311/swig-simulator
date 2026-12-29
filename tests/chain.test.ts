import { p256 } from "@noble/curves/p256";
import { Keypair, PublicKey, TransactionInstruction } from "@solana/web3.js";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { MORE_TOKENS, USDC } from "../src/app/tokens.ts";
import { connection, setLamports } from "../src/chain/connection.ts";
import { simulate } from "../src/chain/transactions.ts";
import { useFakeStorage } from "./simulator.ts";
import { SOL } from "./testWallet.ts";

useFakeStorage();

const SECP256R1 = new PublicKey("Secp256r1SigVerify1111111111111111111111111");
const HEADER = 16;
const KEY_AT = HEADER;
const SIGNATURE_AT = KEY_AT + 33;
const MESSAGE_AT = SIGNATURE_AT + 64;
const S_AT = SIGNATURE_AT + 32;

describe("a passkey's signature", () => {
  const sponsor = Keypair.generate();
  const secret = p256.utils.randomPrivateKey();
  const message = Buffer.from("swig");
  const signature = p256.sign(message, secret, { prehash: true, lowS: true });

  function signedMessage(): Buffer {
    const header = Buffer.alloc(HEADER);
    const here = 0xffff;
    header[0] = 1;
    [SIGNATURE_AT, here, KEY_AT, here, MESSAGE_AT, message.length, here].forEach((value, index) => {
      header.writeUInt16LE(value, 2 + index * 2);
    });
    return Buffer.concat([
      header,
      p256.getPublicKey(secret, true),
      signature.toCompactRawBytes(),
      message,
    ]);
  }

  async function outcomeOf(data: Buffer): Promise<string> {
    const instruction = new TransactionInstruction({ programId: SECP256R1, keys: [], data });
    const verdict = await simulate({ sponsor, signers: [], instructions: [instruction] });
    return verdict.kind === "allowed" ? "allowed" : JSON.stringify(verdict.refusal);
  }

  beforeAll(() => setLamports(sponsor.publicKey, SOL));

  it("counts when it is the key's own", async () => {
    expect(await outcomeOf(signedMessage())).toBe("allowed");
  });

  // The error numbers are the precompile's, and both chains have to agree on them.
  it.each<[string, (data: Buffer) => void, number]>([
    ["is for another message", (data) => data.write("gwis", MESSAGE_AT), 2],
    ["was changed", (data) => data.writeUInt8(data.readUInt8(S_AT + 9) ^ 1, S_AT + 9), 2],
    ["is all zeros", (data) => data.fill(0, SIGNATURE_AT, MESSAGE_AT), 2],
    [
      "is the second valid one for the same message",
      (data) =>
        data.write((p256.CURVE.n - signature.s).toString(16).padStart(64, "0"), S_AT, "hex"),
      2,
    ],
    ["names no point on the curve", (data) => data.fill(0xff, KEY_AT + 1, SIGNATURE_AT), 0],
    ["points outside its data", (data) => data.writeUInt16LE(60_000, 2), 3],
    ["is not there", (data) => data.writeUInt8(0, 0), 4],
    ["claims to be nine", (data) => data.writeUInt8(9, 0), 4],
  ])("is refused when it %s", async (_, spoil, code) => {
    const data = signedMessage();
    spoil(data);
    expect(JSON.parse(await outcomeOf(data))).toMatchObject({ kind: "program", code });
  });
});

it("offers tokens as they are on mainnet", async () => {
  for (const token of [USDC, ...MORE_TOKENS]) {
    const account = await connection.getAccountInfo(new PublicKey(token.mint));
    expect([token.symbol, account?.data[44]]).toEqual([token.symbol, token.decimals]);
  }
});

it("goes on after the page was closed in the middle of a month", async () => {
  const load = async () => {
    vi.resetModules();
    const [store, guide, roles, story] = await Promise.all([
      import("../src/app/store.ts"),
      import("../src/app/guide.ts"),
      import("../src/app/roles.ts"),
      import("../src/app/story.ts"),
    ]);
    await store.connect();
    const slideToWeek = (week: number) =>
      guide.slideTo(story.momentOfStop(store.openWallet().saved, week));
    const outcomes = () =>
      store.openWallet().saved.receipts.map(({ outcome }) => (outcome.kind === "allowed" ? 1 : 0));
    return { store, roles, slideToWeek, outcomes };
  };

  const first = await load();
  await first.store.createSwig("passkey");
  const { id } = await first.roles.askToJoin("arcade");
  await first.roles.saveDraft(id);
  await first.slideToWeek(3);
  const before = first.store.openWallet();

  const second = await load();
  expect(second.store.openWallet().saved).toEqual(before.saved);
  expect(second.store.openWallet().view.roles).toEqual(before.view.roles);
  await second.slideToWeek(6);
  // Creating the swig, letting it in, then two a month: week 3 and 4 are refused, 5 and 6 are not.
  expect(second.outcomes()).toEqual([1, 1, 0, 0, 1, 1, 1, 1]);
});
