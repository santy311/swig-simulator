import { describe, expect, it } from "vitest";
import { APPROVAL_PROGRAM, createKey } from "../src/swig/keys.ts";
import {
  CANNOT_MANAGE,
  MISSING_PERMISSION,
  SOL,
  stranger,
  swigRefusal,
  TestWallet,
  USDC,
} from "./testWallet.ts";

const sendSol = (amount: bigint) => ({ kind: "sendSol", amount, to: stranger() }) as const;
const addRole = () =>
  ({
    kind: "addRole",
    key: createKey("solana"),
    sessionSlots: null,
    permissions: [{ kind: "programCurated" }],
  }) as const;

function solanaKey() {
  const key = createKey("solana");
  if (key.kind === "program") throw new Error("unreachable");
  return key;
}

describe.concurrent("admin permissions", () => {
  it("ManageAuthority runs roles but cannot spend; AllButManageAuthority is the reverse", async () => {
    const wallet = await TestWallet.open();
    const manager = await wallet.grant([{ kind: "manageAuthority" }]);
    const operator = await wallet.grant([{ kind: "allButManageAuthority" }]);
    expect(await wallet.attempt(manager, addRole())).toBeNull();
    expect(await wallet.attempt(manager, sendSol(1n))).toEqual(MISSING_PERMISSION);
    expect(await wallet.attempt(operator, sendSol(SOL))).toBeNull();
    expect(await wallet.attempt(operator, addRole())).toEqual(CANNOT_MANAGE);
  });

  it("a role can always leave, but the first role cannot be removed", async () => {
    const wallet = await TestWallet.open();
    const manager = await wallet.grant([{ kind: "manageAuthority" }]);
    const guest = await wallet.grant([{ kind: "programCurated" }]);
    expect(await wallet.attempt(manager, { kind: "removeRole", roleId: 0 })).toEqual(
      swigRefusal(3012),
    );
    expect(await wallet.attempt(guest, { kind: "removeRole", roleId: manager })).toEqual(
      CANNOT_MANAGE,
    );
    expect(await wallet.attempt(guest, { kind: "removeRole", roleId: guest })).toBeNull();
  });

  it("ReplaceAuthority changes the key of one named role and nothing else", async () => {
    const wallet = await TestWallet.open();
    const guarded = await wallet.grant([{ kind: "programCurated" }]);
    const recovery = await wallet.grant([{ kind: "replaceAuthority", roleId: guarded }]);
    const before = (await wallet.view()).roles.find((role) => role.id === guarded)?.address;
    expect(
      await wallet.attempt(recovery, { kind: "replaceKey", roleId: 0, key: solanaKey() }),
    ).toEqual(MISSING_PERMISSION);
    expect(
      await wallet.attempt(recovery, { kind: "replaceKey", roleId: guarded, key: solanaKey() }),
    ).toBeNull();
    const after = (await wallet.view()).roles.find((role) => role.id === guarded);
    expect(after?.address).not.toBe(before);
    expect(after?.permissions[0]?.permission).toEqual({ kind: "programCurated" });
  });

  it("CloseSwigAuthority closes token accounts, sets the rent claimer and closes the wallet", async () => {
    const wallet = await TestWallet.open();
    await wallet.fund(USDC, 0n);
    const closer = await wallet.grant([{ kind: "closeSwig" }]);
    const guest = await wallet.grant([{ kind: "programCurated" }]);
    const to = stranger();
    const closeUsdc = { kind: "closeTokenAccount", token: USDC, to } as const;
    expect(await wallet.attempt(guest, closeUsdc)).toEqual(MISSING_PERMISSION);
    expect(await wallet.attempt(closer, closeUsdc)).toBeNull();
    expect((await wallet.view()).tokens[0]?.amount).toBeNull();
    expect(await wallet.attempt(guest, { kind: "setRentClaimer", to })).toEqual(MISSING_PERMISSION);
    expect(await wallet.attempt(closer, { kind: "setRentClaimer", to })).toBeNull();
    expect(await wallet.attempt(closer, { kind: "setRentClaimer", to })).toEqual(swigRefusal(59));
    expect(await wallet.attempt(closer, { kind: "closeWallet", to })).toEqual(swigRefusal(49));
    const { lamports, reserve } = await wallet.view();
    expect(await wallet.attempt(0, { kind: "sendSol", amount: lamports - reserve, to })).toBeNull();
    expect(await wallet.attempt(closer, { kind: "closeWallet", to })).toBeNull();
    await expect(wallet.view()).rejects.toThrow("closed");
  });
});

describe.concurrent("program approval", () => {
  it("can only replace keys when its prefix leaves room for the program's own proof", async () => {
    const wallet = await TestWallet.open();
    const target = await wallet.grant([{ kind: "programCurated" }]);
    const approver = (prefix: string) =>
      wallet.grant([{ kind: "manageAuthority" }], {
        kind: "program",
        programId: APPROVAL_PROGRAM,
        prefix,
      });
    const replace = () => ({ kind: "replaceKey", roleId: target, key: solanaKey() }) as const;
    expect(await wallet.attempt(await approver("approve"), replace())).toEqual(swigRefusal(3035));
    expect(await wallet.attempt(await approver("rplauth1"), replace())).toBeNull();
  });
});

describe.concurrent("sub-accounts", () => {
  it("version 2 splits create, spend, withdraw, pause and full control", async () => {
    const wallet = await TestWallet.open();
    const creator = await wallet.grant([{ kind: "subAccountV2Create" }]);
    // Even the owner's "do anything" does not reach version 2 sub-accounts.
    expect(await wallet.attempt(0, { kind: "createSubAccount", version: 2 })).toEqual(
      swigRefusal(63),
    );
    expect(await wallet.attempt(creator, { kind: "createSubAccount", version: 2 })).toBeNull();
    const [first] = (await wallet.view()).subAccounts;
    expect(
      await wallet.attempt(0, { kind: "sendSol", amount: 5n * SOL, to: first?.address ?? "" }),
    ).toBeNull();

    const ref = { version: 2, id: 0 } as const;
    const spend = { kind: "sendFromSubAccount", from: ref, amount: SOL, to: stranger() } as const;
    const withdraw = { kind: "withdrawFromSubAccount", from: ref, amount: SOL } as const;
    const pause = { kind: "toggleSubAccount", target: ref, enabled: false } as const;
    const resume = { ...pause, enabled: true } as const;
    const DENIED = swigRefusal(64);
    expect(await wallet.attempt(0, spend)).toEqual(DENIED);

    const signer = await wallet.grant([{ kind: "subAccountV2Sign", subAccountId: 0 }]);
    const withdrawer = await wallet.grant([{ kind: "subAccountV2Withdraw", subAccountId: 0 }]);
    const toggler = await wallet.grant([{ kind: "subAccountV2Toggle", subAccountId: 0 }]);
    const full = await wallet.grant([{ kind: "subAccountV2All", subAccountId: 0 }]);
    expect(await wallet.attempt(signer, spend)).toBeNull();
    expect(await wallet.attempt(signer, withdraw)).toEqual(DENIED);
    expect(await wallet.attempt(withdrawer, withdraw)).toBeNull();
    expect(await wallet.attempt(withdrawer, pause)).toEqual(DENIED);
    expect(await wallet.attempt(toggler, pause)).toBeNull();
    expect(await wallet.attempt(full, spend)).toEqual(swigRefusal(68));
    expect(await wallet.attempt(full, resume)).toBeNull();
    expect(await wallet.attempt(full, spend)).toBeNull();
    expect(await wallet.attempt(full, withdraw)).toBeNull();
  });

  it("version 1 belongs to the role that created it", async () => {
    const wallet = await TestWallet.open();
    const owner = await wallet.grant([{ kind: "subAccount" }]);
    const guest = await wallet.grant([{ kind: "programCurated" }]);
    expect(await wallet.attempt(guest, { kind: "createSubAccount", version: 1 })).toEqual(
      swigRefusal(36),
    );
    expect(await wallet.attempt(owner, { kind: "createSubAccount", version: 1 })).toBeNull();
    const [sub] = (await wallet.view()).subAccounts;
    expect(sub).toMatchObject({ version: 1, id: owner, enabled: true });
  });
});

describe.concurrent("locks", () => {
  const LONG = 10_000n;

  it("needs ManageAuthorizationLocks even for the owner, and holds funds against other roles", async () => {
    const wallet = await TestWallet.open();
    const lock = (amount: bigint, slots = LONG) =>
      ({ kind: "lock", token: null, amount, slots }) as const;
    expect(await wallet.attempt(0, lock(SOL))).toEqual(MISSING_PERMISSION);
    const holder = await wallet.grant([
      { kind: "manageLocks", maxSlots: LONG },
      { kind: "solLimit", amount: 90n * SOL },
      { kind: "programCurated" },
    ]);
    expect(await wallet.attempt(holder, lock(SOL, LONG + 100n))).toEqual(swigRefusal(82));
    expect(await wallet.attempt(holder, lock(91n * SOL))).toEqual(swigRefusal(85));
    expect(await wallet.attempt(holder, lock(80n * SOL))).toBeNull();
    expect(await wallet.attempt(0, sendSol(30n * SOL))).toEqual(swigRefusal(89));
    expect(await wallet.attempt(0, sendSol(10n * SOL))).toBeNull();
    expect(await wallet.attempt(holder, sendSol(50n * SOL))).toBeNull();
    expect((await wallet.view()).locks[0]?.amount).toBe(30n * SOL);
  });

  it("covers tokens too", async () => {
    const wallet = await TestWallet.open([
      { kind: "all" },
      { kind: "manageLocks", maxSlots: LONG },
    ]);
    await wallet.fund(USDC, 100n);
    expect(
      await wallet.attempt(0, { kind: "lock", token: USDC, amount: 60n, slots: LONG }),
    ).toBeNull();
    expect((await wallet.view()).locks[0]).toMatchObject({ mint: USDC.mint, amount: 60n });
  });
});
