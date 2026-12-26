import { p256 } from "@noble/curves/nist";
import { secp256k1 } from "@noble/curves/secp256k1";
import { Keypair, PublicKey, TransactionInstruction } from "@solana/web3.js";
import {
  type CreateAuthorityInfo,
  createEd25519AuthorityInfo,
  createEd25519SessionAuthorityInfo,
  createProgramExecAuthorityInfo,
  createProgramExecSessionAuthorityInfo,
  createSecp256k1AuthorityInfo,
  createSecp256k1SessionAuthorityInfo,
  createSecp256r1AuthorityInfo,
  createSecp256r1SessionAuthorityInfo,
  getSigningFnForSecp256k1PrivateKey,
  getSigningFnForSecp256r1PrivateKey,
  type SigningFn,
} from "@swig-wallet/classic";

/** Metaplex Noop accepts any accounts and any bytes, so it can stand in for an approval program. */
export const APPROVAL_PROGRAM = "mnoopTCrg4p8ry25e4bcWA9XZjbNjMTfgYVGGEdRsf3";

/** A throwaway key that lives in this browser. Secrets are hex so they can be saved as JSON. */
export type AuthorityKey =
  | { readonly kind: "solana"; readonly secret: string }
  | { readonly kind: "ethereum"; readonly secret: string }
  | { readonly kind: "passkey"; readonly secret: string }
  | { readonly kind: "program"; readonly programId: string; readonly prefix: string };

export type KeyKind = AuthorityKey["kind"];

function toHex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("hex");
}

export function createKey(kind: KeyKind): AuthorityKey {
  switch (kind) {
    case "solana":
      return { kind, secret: toHex(Keypair.generate().secretKey) };
    case "ethereum":
      return { kind, secret: toHex(secp256k1.utils.randomPrivateKey()) };
    case "passkey":
      return { kind, secret: toHex(p256.utils.randomPrivateKey()) };
    case "program":
      return { kind, programId: APPROVAL_PROGRAM, prefix: "approve" };
  }
}

export function keypairFrom(secret: string): Keypair {
  return Keypair.fromSecretKey(Uint8Array.from(Buffer.from(secret, "hex")));
}

/** What `CreateV1` and `AddAuthorityV1` store. `sessionSlots` picks the session variant. */
export function toAuthorityInfo(
  key: AuthorityKey,
  sessionSlots: bigint | null,
): CreateAuthorityInfo {
  switch (key.kind) {
    case "solana": {
      const address = keypairFrom(key.secret).publicKey;
      return sessionSlots === null
        ? createEd25519AuthorityInfo(address)
        : createEd25519SessionAuthorityInfo(address, sessionSlots);
    }
    case "ethereum": {
      const publicKey = secp256k1.getPublicKey(key.secret, false);
      return sessionSlots === null
        ? createSecp256k1AuthorityInfo(publicKey)
        : createSecp256k1SessionAuthorityInfo(publicKey, sessionSlots);
    }
    case "passkey": {
      const publicKey = p256.getPublicKey(key.secret, true);
      return sessionSlots === null
        ? createSecp256r1AuthorityInfo(publicKey)
        : createSecp256r1SessionAuthorityInfo(publicKey, sessionSlots);
    }
    case "program": {
      const program = new PublicKey(key.programId).toBytes();
      const prefix = Buffer.from(key.prefix, "utf8");
      return sessionSlots === null
        ? createProgramExecAuthorityInfo(program, prefix)
        : createProgramExecSessionAuthorityInfo(program, prefix, sessionSlots);
    }
  }
}

/** The bytes `ReplaceAuthorityV1` takes for a new signer. A program cannot replace a signer. */
export function replacementBytes(key: Exclude<AuthorityKey, { kind: "program" }>): Uint8Array {
  return toAuthorityInfo(key, null).data;
}

export type Proof =
  | { readonly kind: "signature"; readonly signer: Keypair }
  | { readonly kind: "message"; readonly curve: "k1" | "r1"; readonly sign: SigningFn }
  | { readonly kind: "approval"; readonly programId: PublicKey; readonly data: Buffer };

/** How this key shows the Swig program that it agreed to an instruction. */
export function proofOf(key: AuthorityKey): Proof {
  switch (key.kind) {
    case "solana":
      return { kind: "signature", signer: keypairFrom(key.secret) };
    case "ethereum":
      return {
        kind: "message",
        curve: "k1",
        sign: getSigningFnForSecp256k1PrivateKey(key.secret),
      };
    case "passkey":
      return {
        kind: "message",
        curve: "r1",
        sign: getSigningFnForSecp256r1PrivateKey(key.secret),
      };
    case "program":
      return {
        kind: "approval",
        programId: new PublicKey(key.programId),
        data: Buffer.from(key.prefix, "utf8"),
      };
  }
}

/**
 * The call that has to come right before the Swig instruction. The program checks that its first
 * two accounts are the same as the Swig instruction's first two.
 */
export function approvalInstruction(
  proof: Extract<Proof, { kind: "approval" }>,
  first: PublicKey,
  second: PublicKey,
): TransactionInstruction {
  return new TransactionInstruction({
    programId: proof.programId,
    data: proof.data,
    keys: [first, second].map((pubkey) => ({ pubkey, isSigner: false, isWritable: false })),
  });
}
