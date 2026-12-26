import { PublicKey } from "@solana/web3.js";
import { type Token, tokenAccountOf, type WalletView } from "../swig/wallet.ts";
import { shorten } from "./format.ts";
import type { Contact, SavedWallet } from "./saved.ts";

export function roleName(saved: SavedWallet, roleId: number): string {
  return saved.roles.find((role) => role.id === roleId)?.name ?? `Role ${roleId}`;
}

export function subAccountName(ref: { version: 1 | 2; id: number }): string {
  return ref.version === 2 ? `sub-account ${ref.id}` : `the sub-account of role ${ref.id}`;
}

export function tokenOf(saved: SavedWallet, mint: string): Token {
  const known = saved.tokens.find((token) => token.mint === mint);
  return known ?? { mint, symbol: shorten(mint), decimals: 0, program: "token" };
}

/** A name for any address the person has seen in the app, or its short form. */
export function addressName(saved: SavedWallet, view: WalletView, address: string): string {
  const contact = saved.contacts.find((entry) => entry.address === address);
  if (contact !== undefined) return contact.name;
  if (address === view.address) return "The wallet";
  const sub = view.subAccounts.find((entry) => entry.address === address);
  return sub === undefined ? shorten(address) : subAccountName(sub);
}

/** Token limits name a token account. Find whose it is. */
export function tokenAccountOwner(
  contacts: readonly Contact[],
  token: Token,
  account: string,
): Contact | null {
  return (
    contacts.find(
      (contact) => tokenAccountOf(new PublicKey(contact.address), token).toBase58() === account,
    ) ?? null
  );
}
