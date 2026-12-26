import { Keypair } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { travel } from "../src/chain/connection.ts";
import { createKey } from "../src/swig/keys.ts";
import { availableAt, refillsAt } from "../src/swig/permissions.ts";
import {
  LIMIT_USED_UP,
  MISSING_PERMISSION,
  SOL,
  stranger,
  swigRefusal,
  TestWallet,
  WINDOW_USED_UP,
} from "./testWallet.ts";

const DAY = 432_000n;
const EPOCH = 432_000n;
const sendSol = (amount: bigint) => ({ kind: "sendSol", amount, to: stranger() }) as const;

// Sequential: every test here moves this file's chain forward.
describe("time", () => {
  it("a recurring limit refills when the reader says it will, for every kind of key", async () => {
    const wallet = await TestWallet.open();
    const roles: number[] = [];
    for (const kind of ["solana", "ethereum", "passkey", "program"] as const) {
      roles.push(
        await wallet.grant(
          [{ kind: "solRecurring", amount: SOL, window: DAY }, { kind: "programCurated" }],
          createKey(kind),
        ),
      );
    }
    for (const role of roles) {
      expect(await wallet.attempt(role, sendSol(SOL))).toBeNull();
      expect(await wallet.attempt(role, sendSol(1n))).toEqual(WINDOW_USED_UP);
    }
    const view = await wallet.view();
    const limit = view.roles[1]?.permissions[0];
    if (limit === undefined) throw new Error("missing limit");
    const refill = refillsAt(limit, view.slot);
    if (refill === null) throw new Error("the limit should be waiting to refill");
    expect(availableAt(limit, view.slot)).toBe(0n);
    expect(availableAt(limit, refill - 1n)).toBe(0n);
    expect(availableAt(limit, refill)).toBe(SOL);

    await travel(refill - view.slot);
    for (const role of roles) expect(await wallet.attempt(role, sendSol(SOL))).toBeNull();
  });

  it("windows follow the chain's calendar, not the first spend", async () => {
    const wallet = await TestWallet.open();
    const role = await wallet.grant([
      { kind: "solRecurring", amount: SOL, window: DAY },
      { kind: "programCurated" },
    ]);
    expect(await wallet.attempt(role, sendSol(SOL))).toBeNull();
    const usage = (await wallet.view()).roles[1]?.permissions[0]?.usage;
    expect((usage?.windowEnd ?? 1n) % DAY).toBe(0n);
  });

  it("a session stops working once it expires", async () => {
    const wallet = await TestWallet.open();
    const role = await wallet.grant([{ kind: "all" }], createKey("passkey"), DAY);
    const sessionSecret = Buffer.from(Keypair.generate().secretKey).toString("hex");
    expect(
      await wallet.attempt(role, { kind: "startSession", slots: 1_000n, sessionSecret }),
    ).toBeNull();
    expect(await wallet.attempt(role, sendSol(1_000_000n))).toBeNull();
    await travel(1_100n);
    expect(await wallet.attempt(role, sendSol(1_000_000n))).toEqual(swigRefusal(3014));
  });

  it("an expired lock frees the funds", async () => {
    const wallet = await TestWallet.open([{ kind: "all" }, { kind: "manageLocks", maxSlots: DAY }]);
    const other = await wallet.grant([{ kind: "allButManageAuthority" }]);
    expect(
      await wallet.attempt(0, { kind: "lock", token: null, amount: 99n * SOL, slots: 1_000n }),
    ).toBeNull();
    expect(await wallet.attempt(other, sendSol(50n * SOL))).toEqual(swigRefusal(89));
    await travel(1_100n);
    expect(await wallet.attempt(other, sendSol(50n * SOL))).toBeNull();
  });

  it("stake limits count staking and unstaking, and stake unlocks after the epoch", async () => {
    const wallet = await TestWallet.open();
    wallet.stakeCount = 3;
    const allowed = [{ kind: "solLimit", amount: 50n * SOL }, { kind: "programCurated" }] as const;
    const none = await wallet.grant(allowed);
    const once = await wallet.grant([...allowed, { kind: "stakeLimit", amount: 3n * SOL }]);
    const repeating = await wallet.grant([
      ...allowed,
      { kind: "stakeRecurring", amount: 3n * SOL, window: DAY },
    ]);
    const all = await wallet.grant([...allowed, { kind: "stakeAll" }]);
    const stake = (index: number, amount = 2n * SOL) => ({ kind: "stake", index, amount }) as const;
    expect(await wallet.attempt(none, stake(0))).toEqual(MISSING_PERMISSION);
    expect(await wallet.attempt(once, stake(0))).toBeNull();
    expect(await wallet.attempt(once, stake(1))).toEqual(LIMIT_USED_UP);
    expect(await wallet.attempt(repeating, stake(1))).toBeNull();
    expect(await wallet.attempt(repeating, stake(2))).toEqual(WINDOW_USED_UP);
    expect(await wallet.attempt(all, stake(2, 20n * SOL))).toBeNull();
    expect((await wallet.view()).stakes.map((entry) => entry.state)).toEqual([
      "staked",
      "staked",
      "staked",
    ]);

    // Stake that has not lived through an epoch boundary was never active, so let it start first.
    await travel(EPOCH);
    expect(await wallet.attempt(all, { kind: "unstake", index: 2 })).toBeNull();
    expect((await wallet.view()).stakes[2]?.state).toBe("unstaking");
    const withdraw = { kind: "withdrawStake", index: 2, amount: 20n * SOL } as const;
    expect(await wallet.attempt(all, withdraw)).not.toBeNull();
    await travel(EPOCH);
    expect((await wallet.view()).stakes[2]?.state).toBe("withdrawable");
    expect(await wallet.attempt(all, withdraw)).toBeNull();
  });
});
