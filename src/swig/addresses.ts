import { PublicKey, StakeProgram, SystemProgram } from "@solana/web3.js";
import { SWIG_PROGRAM_ADDRESS_STRING } from "@swig-wallet/classic";

export const SWIG_PROGRAM = new PublicKey(SWIG_PROGRAM_ADDRESS_STRING);

function u32(value: number): Buffer {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32LE(value);
  return bytes;
}

function derive(...seeds: Uint8Array[]): PublicKey {
  return PublicKey.findProgramAddressSync(seeds, SWIG_PROGRAM)[0];
}

export function walletAddress(config: PublicKey): PublicKey {
  return derive(Buffer.from("swig-wallet-address"), config.toBytes());
}

/** The older sub-account: one per role, derived from the wallet id. */
export function subAccountV1Address(walletId: Uint8Array, roleId: number): PublicKey {
  return derive(Buffer.from("sub-account"), walletId, u32(roleId));
}

export function subAccountV2State(config: PublicKey, id: number): PublicKey {
  return derive(Buffer.from("sub-account-v2-state-address"), config.toBytes(), u32(id));
}

export function subAccountV2Address(config: PublicKey, id: number): PublicKey {
  return derive(Buffer.from("sub-account-v2-address"), config.toBytes(), u32(id));
}

export const STAKE_SPACE = StakeProgram.space;

/** Stake accounts sit at seeded addresses, so the wallet can create them without another signer. */
export function stakeAddress(wallet: PublicKey, index: number): Promise<PublicKey> {
  return PublicKey.createWithSeed(wallet, `stake-${index}`, StakeProgram.programId);
}

/** A nonce account the wallet controls: SOL that sits outside the wallet, in another program. */
export function vaultAddress(sponsor: PublicKey, wallet: PublicKey): Promise<PublicKey> {
  return PublicKey.createWithSeed(sponsor, vaultSeed(wallet), SystemProgram.programId);
}

/** Seeds are limited to 32 characters. */
export function vaultSeed(wallet: PublicKey): string {
  return `vault-${wallet.toBase58().slice(0, 24)}`;
}
