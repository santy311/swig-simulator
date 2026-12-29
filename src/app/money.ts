import { PublicKey } from "@solana/web3.js";
import { setLamports, setTokenBalance } from "../chain/connection.ts";
import { execute } from "../chain/transactions.ts";
import { openVaultInstructions } from "../swig/actions.ts";
import { keypairFrom } from "../swig/keys.ts";
import { type Token, tokenProgramId } from "../swig/wallet.ts";
import { startOverWith } from "./guide.ts";
import type { SavedWallet } from "./saved.ts";
import { configOf, openWallet, readWallet, show, whileBusy } from "./store.ts";

/** Reads the swig again after its money changed without a transaction of its own. */
async function refresh(saved: SavedWallet): Promise<void> {
  const view = await readWallet(saved);
  if (view !== null) show(saved, view);
}

export async function setSubAccountMoney(address: string, amount: bigint): Promise<void> {
  await setLamports(new PublicKey(address), amount);
  await refresh(openWallet().saved);
}

/** Null is SOL, or else it is a token's mint. */
export function addMoney(asset: string | null, amount: bigint): Promise<void> {
  return whileBusy("Adding money", () =>
    startOverWith(async () => {
      const { saved, view } = openWallet();
      const address = new PublicKey(view.address);
      if (asset === null) {
        await setLamports(address, view.lamports + amount);
      } else {
        const holding = view.tokens.find((entry) => entry.token.mint === asset);
        if (holding === undefined) return false;
        const total = (holding.amount ?? 0n) + amount;
        const program = tokenProgramId(holding.token);
        await setTokenBalance(address, new PublicKey(asset), total, program);
      }
      await refresh(saved);
      return true;
    }),
  );
}

export function addToken(token: Token): Promise<void> {
  return whileBusy("Adding the token", () =>
    startOverWith(async () => {
      const { saved, view } = openWallet();
      const owners = [view.address, ...saved.contacts.map((contact) => contact.address)];
      for (const owner of owners) {
        const mint = new PublicKey(token.mint);
        await setTokenBalance(new PublicKey(owner), mint, 0n, tokenProgramId(token));
      }
      await refresh({ ...saved, tokens: [...saved.tokens, token] });
      return true;
    }),
  );
}

/** Opens it on the chain. Whoever asks for it has to read the swig again. */
export async function putVaultOnChain(saved: SavedWallet): Promise<void> {
  const sponsor = keypairFrom(saved.sponsorSecret);
  const instructions = await openVaultInstructions(sponsor.publicKey, configOf(saved));
  const { verdict } = await execute({ sponsor, signers: [], instructions });
  if (verdict.kind === "refused") throw new Error("Could not open the vault.");
}

export async function createVault(): Promise<void> {
  const { saved } = openWallet();
  await putVaultOnChain(saved);
  await refresh({ ...saved, hasVault: true });
}

export function openVault(): Promise<void> {
  return whileBusy("Opening the vault", () =>
    startOverWith(async () => {
      await createVault();
      return true;
    }),
  );
}
