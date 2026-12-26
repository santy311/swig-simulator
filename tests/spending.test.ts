import { PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { tokenAccountOf } from "../src/swig/wallet.ts";
import {
  LIMIT_USED_UP,
  MISSING_PERMISSION,
  PYUSD,
  SOL,
  stranger,
  swigRefusal,
  TestWallet,
  USDC,
  WINDOW_USED_UP,
} from "./testWallet.ts";

const HOUR = 18_000n;
const sendSol = (amount: bigint, to = stranger()) => ({ kind: "sendSol", amount, to }) as const;
const sendUsdc = (amount: bigint, to = stranger()) =>
  ({ kind: "sendToken", token: USDC, amount, to }) as const;

describe.concurrent("spending permissions", () => {
  it("All spends freely; a spend limit alone cannot spend at all", async () => {
    const wallet = await TestWallet.open();
    expect(await wallet.attempt(0, sendSol(3n * SOL))).toBeNull();
    const limitOnly = await wallet.grant([{ kind: "solLimit", amount: SOL }]);
    expect(await wallet.attempt(limitOnly, sendSol(1n))).toEqual(MISSING_PERMISSION);
  });

  it("SolLimit counts down once and never refills", async () => {
    const wallet = await TestWallet.open();
    const role = await wallet.grant([
      { kind: "solLimit", amount: 2n * SOL },
      { kind: "programCurated" },
    ]);
    expect(await wallet.attempt(role, sendSol((3n * SOL) / 2n))).toBeNull();
    expect(await wallet.attempt(role, sendSol(SOL))).toEqual(LIMIT_USED_UP);
    const view = await wallet.view();
    expect(view.roles[1]?.permissions[0]?.usage).toEqual({ remaining: SOL / 2n, windowEnd: null });
  });

  it("SolRecurringLimit refuses past its window amount", async () => {
    const wallet = await TestWallet.open();
    const role = await wallet.grant([
      { kind: "solRecurring", amount: SOL, window: HOUR },
      { kind: "programCurated" },
    ]);
    expect(await wallet.attempt(role, sendSol(SOL))).toBeNull();
    expect(await wallet.attempt(role, sendSol(1n))).toEqual(WINDOW_USED_UP);
  });

  it("SOL destination limits only pay the named address", async () => {
    const wallet = await TestWallet.open();
    const [once, repeating] = [stranger(), stranger()];
    const role = await wallet.grant([
      { kind: "solDestination", destination: once, amount: SOL },
      { kind: "solRecurringDestination", destination: repeating, amount: SOL, window: HOUR },
      { kind: "programCurated" },
    ]);
    expect(await wallet.attempt(role, sendSol(SOL, once))).toBeNull();
    expect(await wallet.attempt(role, sendSol(1n, once))).toEqual(swigRefusal(3029));
    expect(await wallet.attempt(role, sendSol(SOL, repeating))).toBeNull();
    expect(await wallet.attempt(role, sendSol(1n, repeating))).toEqual(swigRefusal(3030));
    expect(await wallet.attempt(role, sendSol(1n))).toEqual(MISSING_PERMISSION);
  });

  it("token limits are per mint, for both token programs", async () => {
    const wallet = await TestWallet.open();
    await Promise.all([wallet.fund(USDC, 1_000_000_000n), wallet.fund(PYUSD, 1_000_000_000n)]);
    const role = await wallet.grant([
      { kind: "tokenLimit", mint: USDC.mint, amount: 50_000_000n },
      { kind: "tokenRecurring", mint: PYUSD.mint, amount: 10_000_000n, window: HOUR },
      { kind: "programCurated" },
    ]);
    const sendPyusd = (amount: bigint) =>
      ({ kind: "sendToken", token: PYUSD, amount, to: stranger() }) as const;
    expect(await wallet.attempt(role, sendUsdc(50_000_000n))).toBeNull();
    expect(await wallet.attempt(role, sendUsdc(1n))).toEqual(LIMIT_USED_UP);
    expect(await wallet.attempt(role, sendPyusd(10_000_000n))).toBeNull();
    expect(await wallet.attempt(role, sendPyusd(1n))).toEqual(WINDOW_USED_UP);
    expect(await wallet.attempt(role, sendSol(1n))).toEqual(MISSING_PERMISSION);
  });

  it("token destination limits match the recipient's token account", async () => {
    const wallet = await TestWallet.open();
    await wallet.fund(USDC, 1_000_000_000n);
    const [once, repeating] = [stranger(), stranger()];
    const accountOf = (owner: string) => tokenAccountOf(new PublicKey(owner), USDC).toBase58();
    const role = await wallet.grant([
      {
        kind: "tokenDestination",
        mint: USDC.mint,
        destination: accountOf(once),
        amount: 5_000_000n,
      },
      {
        kind: "tokenRecurringDestination",
        mint: USDC.mint,
        destination: accountOf(repeating),
        amount: 5_000_000n,
        window: HOUR,
      },
      { kind: "programCurated" },
    ]);
    expect(await wallet.attempt(role, sendUsdc(5_000_000n, once))).toBeNull();
    expect(await wallet.attempt(role, sendUsdc(1n, once))).toEqual(swigRefusal(3031));
    expect(await wallet.attempt(role, sendUsdc(5_000_000n, repeating))).toBeNull();
    expect(await wallet.attempt(role, sendUsdc(1n, repeating))).toEqual(swigRefusal(3032));
    expect(await wallet.attempt(role, sendUsdc(1n))).toEqual(MISSING_PERMISSION);
  });
});

describe.concurrent("program permissions", () => {
  const memo = { kind: "memo", text: "hello" } as const;
  const MEMO = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";

  it("ProgramAll, ProgramCurated and Program decide which programs can be called", async () => {
    const wallet = await TestWallet.open();
    const any = await wallet.grant([{ kind: "programAll" }]);
    const curated = await wallet.grant([{ kind: "programCurated" }]);
    const memoOnly = await wallet.grant([
      { kind: "program", programId: MEMO },
      { kind: "solLimit", amount: SOL },
    ]);
    expect(await wallet.attempt(any, memo)).toBeNull();
    expect(await wallet.attempt(curated, memo)).toEqual(MISSING_PERMISSION);
    expect(await wallet.attempt(memoOnly, memo)).toBeNull();
    expect(await wallet.attempt(memoOnly, sendSol(1n))).toEqual(MISSING_PERMISSION);
  });

  it("ProgramScope caps what leaves one account in another program", async () => {
    const wallet = await TestWallet.open();
    await wallet.openVault();
    const { vaultAddress } = await import("../src/swig/addresses.ts");
    const target = (await vaultAddress(wallet.sponsor.publicKey, wallet.address)).toBase58();
    const scope = {
      kind: "programScope",
      programId: "11111111111111111111111111111111",
      target,
      balance: { kind: "sol" },
    } as const;
    const draw = (amount: bigint) => ({ kind: "drawFromVault", amount }) as const;
    const once = await wallet.grant([
      { ...scope, limit: { kind: "once", amount: SOL } },
      { kind: "programCurated" },
    ]);
    const repeating = await wallet.grant([
      { ...scope, limit: { kind: "recurring", amount: SOL, window: HOUR } },
      { kind: "programCurated" },
    ]);
    const unlimited = await wallet.grant([
      { ...scope, limit: { kind: "none" } },
      { kind: "programCurated" },
    ]);
    expect(await wallet.attempt(once, draw((3n * SOL) / 4n))).toBeNull();
    expect((await wallet.view()).roles[1]?.permissions[0]?.usage?.remaining).toBe(SOL / 4n);
    expect(await wallet.attempt(once, draw(SOL / 2n))).toEqual(LIMIT_USED_UP);
    expect(await wallet.attempt(repeating, draw(SOL))).toBeNull();
    expect(await wallet.attempt(repeating, draw(1n))).toEqual(LIMIT_USED_UP);
    expect(await wallet.attempt(unlimited, draw(2n * SOL))).toBeNull();
    // Without a scope of its own, a role that may call the program is not held back at all.
    const unscoped = await wallet.grant([{ kind: "programCurated" }]);
    expect(await wallet.attempt(unscoped, draw(SOL + 1n))).toBeNull();
    const cannotCall = await wallet.grant([{ kind: "manageAuthority" }]);
    expect(await wallet.attempt(cannotCall, draw(1n))).toEqual(MISSING_PERMISSION);
  });
});
