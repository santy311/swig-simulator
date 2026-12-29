import {
  type AccountMeta,
  type Keypair,
  PublicKey,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  SystemProgram,
  TransactionInstruction,
} from "@solana/web3.js";
import {
  compactInstructions,
  getCompactInstructionEncoder,
  getTransactionInstructionFromWeb3Instruction,
  prepareSecp256r1Payload,
  prepareSecpPayload,
  type Role,
  SolAccountMeta,
  SolInstruction,
} from "@swig-wallet/classic";
import {
  SWIG_PROGRAM,
  subAccountV1Address,
  subAccountV2Address,
  subAccountV2State,
  walletAddress,
} from "./addresses.ts";
import { approvalInstruction, type Proof } from "./keys.ts";

/**
 * Swig instructions 16 to 23. `@swig-wallet/classic` 3.0.0 can grant these permissions but has no
 * builders for the instructions themselves, so they are laid out here from the program's
 * `interface` crate. Each one is: fixed arguments, then the acting role's proof. The first two have
 * a builder that does not work for everybody.
 */
const REMOVE_AUTHORITY = 2;
const WITHDRAW_FROM_SUB_ACCOUNT_V1 = 7;
const REPLACE_AUTHORITY = 16;
const SET_RENT_CLAIMER = 17;
const CREATE_SUB_ACCOUNT = 18;
const TOGGLE_SUB_ACCOUNT = 19;
const SUB_ACCOUNT_SIGN = 20;
const WITHDRAW_FROM_SUB_ACCOUNT = 21;
const CLOSE_SUB_ACCOUNT_V1 = 22;
const CLOSE_SUB_ACCOUNT_V2 = 23;

export interface Actor {
  readonly role: Role;
  readonly proof: Proof;
  readonly slot: bigint;
}

export interface BuiltInstructions {
  readonly instructions: TransactionInstruction[];
  readonly signers: readonly Keypair[];
}

const writable = (pubkey: PublicKey): AccountMeta => ({
  pubkey,
  isSigner: false,
  isWritable: true,
});
const readonly = (pubkey: PublicKey): AccountMeta => ({
  pubkey,
  isSigner: false,
  isWritable: false,
});
const payerMeta = (pubkey: PublicKey): AccountMeta => ({
  pubkey,
  isSigner: true,
  isWritable: true,
});

function layout(length: number, write: (view: DataView) => void): Uint8Array {
  const bytes = new Uint8Array(length);
  write(new DataView(bytes.buffer));
  return bytes;
}

function nextCounter(role: Role): number {
  const { authority } = role;
  return "odometer" in authority && typeof authority.odometer === "function"
    ? Number(authority.odometer())
    : 0;
}

function passkeyBytes(role: Role): Uint8Array {
  const { authority } = role;
  if ("publicKeyBytes" in authority && authority.publicKeyBytes instanceof Uint8Array) {
    return authority.publicKeyBytes;
  }
  throw new Error("This role is not signed for with a passkey.");
}

function toBuffer(...parts: Uint8Array[]): Buffer {
  return Buffer.concat(parts);
}

function proofAccounts(proof: Proof): AccountMeta[] {
  switch (proof.kind) {
    case "signature":
      return [{ pubkey: proof.signer.publicKey, isSigner: true, isWritable: false }];
    case "approval":
      return [readonly(SYSVAR_INSTRUCTIONS_PUBKEY)];
    case "message":
      return proof.curve === "k1" ? [] : [readonly(SYSVAR_INSTRUCTIONS_PUBKEY)];
  }
}

/**
 * Append the acting role's proof. The proof account always takes the next free position after
 * `accounts`, and the payload tells the program which position that is.
 */
async function authorize(
  actor: Actor,
  accounts: AccountMeta[],
  message: Uint8Array,
  trailing: AccountMeta[] = [],
): Promise<BuiltInstructions> {
  const { proof, role, slot } = actor;
  const keys = [...accounts, ...proofAccounts(proof), ...trailing];
  const position = Uint8Array.of(accounts.length);
  const build = (payload: Uint8Array) =>
    new TransactionInstruction({
      programId: SWIG_PROGRAM,
      keys,
      data: toBuffer(message, payload),
    });

  if (proof.kind === "signature") {
    return { instructions: [build(position)], signers: [proof.signer] };
  }

  if (proof.kind === "approval") {
    const [first, second] = accounts;
    if (first === undefined || second === undefined) {
      throw new Error("An approving program needs two accounts to check.");
    }
    const approval = approvalInstruction(proof, first.pubkey, second.pubkey);
    return { instructions: [approval, build(position)], signers: [] };
  }

  const metas = keys.map(SolAccountMeta.from);
  const options = { signingFn: proof.sign, currentSlot: slot, odometer: nextCounter(role) };
  if (proof.curve === "k1") {
    const payload = await prepareSecpPayload(message, metas, options);
    return { instructions: [build(payload)], signers: [] };
  }
  const { authorityPayload, sigVerifyIx } = await prepareSecp256r1Payload(
    message,
    metas,
    passkeyBytes(role),
    options,
  );
  const verify = getTransactionInstructionFromWeb3Instruction(sigVerifyIx.toWeb3Instruction());
  return { instructions: [verify, build(authorityPayload)], signers: [] };
}

/** Only for roles with sessions: the SDK takes everything it knows about the session for a key. */
export function removeAuthority(
  actor: Actor,
  config: PublicKey,
  payer: PublicKey,
  roleId: number,
): Promise<BuiltInstructions> {
  const args = layout(16, (view) => {
    view.setUint16(0, REMOVE_AUTHORITY, true);
    // How long the proof is: the position of the account that signs.
    view.setUint16(2, 1, true);
    view.setUint32(8, actor.role.id, true);
    view.setUint32(12, roleId, true);
  });
  const accounts = [writable(config), payerMeta(payer), readonly(SystemProgram.programId)];
  return authorize(actor, accounts, args);
}

const REPLACE_AUTHORITY_DOMAIN = "swig-replace-authority-v1";
const REPLACE_AUTHORITY_APPROVAL = "rplauth1";

/** Swap the key that controls a role, keeping its id, permissions and limits. */
export async function replaceAuthority(
  actor: Actor,
  config: PublicKey,
  target: Role,
  newAuthority: Uint8Array,
): Promise<BuiltInstructions> {
  const args = layout(16, (view) => {
    view.setUint16(0, REPLACE_AUTHORITY, true);
    view.setUint32(4, actor.role.id, true);
    view.setUint32(8, target.id, true);
    view.setUint16(12, newAuthority.length, true);
  });
  const message = toBuffer(args, newAuthority);
  if (actor.proof.kind !== "approval") return authorize(actor, [writable(config)], message);

  // An approving program has to name exactly which key replaces which, not just approve anything.
  const wallet = walletAddress(config);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    Uint8Array.from([
      ...Buffer.from(REPLACE_AUTHORITY_DOMAIN),
      ...config.toBytes(),
      ...wallet.toBytes(),
      ...args.subarray(4, 12),
      ...layout(2, (view) => view.setUint16(0, target.authorityType, true)),
      ...target.authority.address,
      ...newAuthority,
    ]),
  );
  const data = toBuffer(Buffer.from(REPLACE_AUTHORITY_APPROVAL), new Uint8Array(digest));
  const accounts = [writable(config), readonly(wallet)];
  return authorize({ ...actor, proof: { ...actor.proof, data } }, accounts, message);
}

export function setRentClaimer(
  actor: Actor,
  config: PublicKey,
  payer: PublicKey,
  claimer: PublicKey,
): Promise<BuiltInstructions> {
  const args = layout(8, (view) => {
    view.setUint16(0, SET_RENT_CLAIMER, true);
    view.setUint32(4, actor.role.id, true);
  });
  return authorize(
    actor,
    [writable(config), payerMeta(payer), readonly(SystemProgram.programId)],
    toBuffer(args, claimer.toBytes()),
  );
}

export function createSubAccount(
  actor: Actor,
  config: PublicKey,
  payer: PublicKey,
  id: number,
): Promise<BuiltInstructions> {
  const args = layout(16, (view) => {
    view.setUint16(0, CREATE_SUB_ACCOUNT, true);
    view.setUint32(4, actor.role.id, true);
  });
  return authorize(
    actor,
    [
      writable(config),
      payerMeta(payer),
      writable(subAccountV2State(config, id)),
      writable(subAccountV2Address(config, id)),
      readonly(SystemProgram.programId),
    ],
    args,
  );
}

export function toggleSubAccount(
  actor: Actor,
  config: PublicKey,
  payer: PublicKey,
  id: number,
  enabled: boolean,
): Promise<BuiltInstructions> {
  const args = layout(16, (view) => {
    view.setUint16(0, TOGGLE_SUB_ACCOUNT, true);
    view.setUint8(2, enabled ? 1 : 0);
    view.setUint32(4, actor.role.id, true);
    view.setUint32(8, id, true);
  });
  const accounts = [writable(config), payerMeta(payer), writable(subAccountV2State(config, id))];
  return authorize(actor, accounts, args);
}

export function signWithSubAccount(
  actor: Actor,
  config: PublicKey,
  id: number,
  inner: readonly TransactionInstruction[],
): Promise<BuiltInstructions> {
  const address = subAccountV2Address(config, id);
  const accounts = [
    writable(config),
    readonly(subAccountV2State(config, id)),
    writable(address),
    readonly(SystemProgram.programId),
  ];
  // Inner instructions refer to accounts by position, so the proof account must already hold its
  // place while they are compacted.
  const fixed = [...accounts, ...proofAccounts(actor.proof)];
  const compacted = compactInstructions(
    config,
    fixed.map(SolAccountMeta.from),
    inner.map(SolInstruction.from),
    [address],
  );
  const encoded = toBuffer(
    Uint8Array.of(compacted.compactIxs.length),
    ...compacted.compactIxs.map((ix) => Uint8Array.from(getCompactInstructionEncoder().encode(ix))),
  );
  const args = layout(16, (view) => {
    view.setUint16(0, SUB_ACCOUNT_SIGN, true);
    view.setUint16(2, encoded.length, true);
    view.setUint32(4, actor.role.id, true);
    view.setUint32(8, id, true);
  });
  const trailing = compacted.accounts.slice(fixed.length).map(toAccountMeta);
  return authorize(actor, accounts, toBuffer(args, encoded), trailing);
}

function toAccountMeta(meta: SolAccountMeta): AccountMeta {
  return {
    pubkey: new PublicKey(meta.publicKey.toBytes()),
    isSigner: meta.signer,
    isWritable: meta.writable,
  };
}

export function withdrawFromSubAccount(
  actor: Actor,
  config: PublicKey,
  payer: PublicKey,
  id: number,
  lamports: bigint,
): Promise<BuiltInstructions> {
  const args = layout(24, (view) => {
    view.setUint16(0, WITHDRAW_FROM_SUB_ACCOUNT, true);
    view.setUint32(4, actor.role.id, true);
    view.setUint32(8, id, true);
    view.setBigUint64(16, lamports, true);
  });
  const accounts = [
    writable(config),
    payerMeta(payer),
    readonly(subAccountV2State(config, id)),
    writable(subAccountV2Address(config, id)),
    writable(walletAddress(config)),
  ];
  // Only this instruction still reserves the proof position when an Ethereum key needs none.
  const isEthereum = actor.proof.kind === "message" && actor.proof.curve === "k1";
  const placeholder = isEthereum ? [readonly(SystemProgram.programId)] : [];
  return authorize(actor, accounts, args, [...placeholder, readonly(SystemProgram.programId)]);
}

/**
 * Only for roles approved by a program. `@swig-wallet/lib` 3.0.0 puts their proof account last here,
 * where the program expects it before the wallet address, so every such withdrawal is rejected.
 */
export function withdrawFromSubAccountV1(
  actor: Actor,
  config: PublicKey,
  walletId: Uint8Array,
  payer: PublicKey,
  ownerRoleId: number,
  lamports: bigint,
): Promise<BuiltInstructions> {
  const args = layout(16, (view) => {
    view.setUint16(0, WITHDRAW_FROM_SUB_ACCOUNT_V1, true);
    view.setUint32(4, actor.role.id, true);
    view.setBigUint64(8, lamports, true);
  });
  const accounts = [
    writable(config),
    payerMeta(payer),
    writable(subAccountV1Address(walletId, ownerRoleId)),
  ];
  return authorize(actor, accounts, args, [
    writable(walletAddress(config)),
    readonly(SystemProgram.programId),
  ]);
}

export function closeSubAccount(
  actor: Actor,
  config: PublicKey,
  walletId: Uint8Array,
  payer: PublicKey,
  target: { readonly version: 1 | 2; readonly id: number },
  rentClaimer: PublicKey | null,
): Promise<BuiltInstructions> {
  const args = layout(16, (view) => {
    view.setUint16(0, target.version === 1 ? CLOSE_SUB_ACCOUNT_V1 : CLOSE_SUB_ACCOUNT_V2, true);
    view.setUint32(4, actor.role.id, true);
    view.setUint32(8, target.id, true);
  });
  const owned =
    target.version === 1
      ? [writable(subAccountV1Address(walletId, target.id))]
      : [
          writable(subAccountV2State(config, target.id)),
          writable(subAccountV2Address(config, target.id)),
        ];
  const accounts = [
    writable(config),
    payerMeta(payer),
    ...owned,
    writable(walletAddress(config)),
    // The program's own id marks "no rent claimer set".
    rentClaimer === null ? readonly(SWIG_PROGRAM) : writable(rentClaimer),
    readonly(SystemProgram.programId),
  ];
  return authorize(actor, accounts, args);
}
