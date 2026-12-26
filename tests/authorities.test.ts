import { Keypair } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { createKey, type KeyKind } from "../src/swig/keys.ts";
import type { Permission } from "../src/swig/permissions.ts";
import { SOL, stranger, swigRefusal, TestWallet } from "./testWallet.ts";

const KINDS: readonly KeyKind[] = ["solana", "ethereum", "passkey", "program"];
const HOUR = 18_000n;
const sendSol = (amount: bigint) => ({ kind: "sendSol", amount, to: stranger() }) as const;
const newSecret = () => Buffer.from(Keypair.generate().secretKey).toString("hex");
const everything: readonly Permission[] = [
  { kind: "all" },
  { kind: "subAccount" },
  { kind: "manageLocks", maxSlots: HOUR },
];

describe.concurrent.each(KINDS)("%s key", (kind) => {
  it("signs every kind of instruction", async () => {
    const wallet = await TestWallet.open();
    const role = await wallet.grant(
      [...everything, { kind: "subAccountV2Create" }],
      createKey(kind),
    );
    const other = await wallet.grant([{ kind: "programAll" }]);
    const attempt = (action: Parameters<TestWallet["attempt"]>[1]) => wallet.attempt(role, action);

    expect(await attempt(sendSol(SOL))).toBeNull();
    expect(
      await attempt({
        kind: "updateRole",
        roleId: other,
        permissions: [{ kind: "programCurated" }],
      }),
    ).toBeNull();
    const key = createKey("solana");
    if (key.kind === "program") throw new Error("unreachable");
    // Program approval has its own rules for this one, covered in admin.test.ts.
    if (kind !== "program") {
      expect(await attempt({ kind: "replaceKey", roleId: other, key })).toBeNull();
    }
    expect(await attempt({ kind: "removeRole", roleId: other })).toBeNull();

    for (const version of [1, 2] as const) {
      const ref = { version, id: version === 1 ? role : 0 };
      expect(await attempt({ kind: "createSubAccount", version })).toBeNull();
      const sub = (await wallet.view()).subAccounts.find((entry) => entry.version === version);
      expect(sub?.enabled).toBe(true);
      expect(
        await attempt({ kind: "sendSol", amount: 2n * SOL, to: sub?.address ?? "" }),
      ).toBeNull();
      expect(
        await attempt({ kind: "sendFromSubAccount", from: ref, amount: SOL, to: stranger() }),
      ).toBeNull();
      expect(
        await attempt({ kind: "withdrawFromSubAccount", from: ref, amount: SOL / 2n }),
      ).toBeNull();
      expect(await attempt({ kind: "toggleSubAccount", target: ref, enabled: false })).toBeNull();
      expect(await attempt({ kind: "closeSubAccount", target: ref })).toBeNull();
    }

    expect(await attempt({ kind: "lock", token: null, amount: SOL, slots: 1_000n })).toBeNull();
    expect((await wallet.view()).locks).toHaveLength(1);
    expect(await attempt({ kind: "releaseLock", lockId: 0 })).toBeNull();
    expect(await attempt({ kind: "setRentClaimer", to: stranger() })).toBeNull();
    expect((await wallet.view()).rentClaimer).not.toBeNull();
  });

  it("works through a session key", async () => {
    const wallet = await TestWallet.open();
    const role = await wallet.grant([{ kind: "all" }], createKey(kind), HOUR);
    await expect(wallet.attempt(role, sendSol(SOL))).rejects.toThrow("Start a session first");
    const start = (slots: bigint) =>
      wallet.attempt(role, { kind: "startSession", slots, sessionSecret: newSecret() });
    expect(await start(HOUR + 1n)).toEqual(swigRefusal(3022));
    expect(await start(600n)).toBeNull();
    const { session, keyKind } = (await wallet.view()).roles[1] ?? {};
    expect(keyKind).toBe(kind);
    expect(session?.maxSlots).toBe(HOUR);
    expect(await wallet.attempt(role, sendSol(SOL))).toBeNull();
  });
});
