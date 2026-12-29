import type { ChainState } from "../chain/tabChain.ts";
import type { AuthorityKey } from "../swig/keys.ts";
import type { Permission } from "../swig/permissions.ts";
import type { Token, WalletView } from "../swig/wallet.ts";
import type { TryForm } from "./composer.ts";
import type { AppId } from "./examples.ts";
import type { Receipt } from "./receipts.ts";
import type { ControlId } from "./story.ts";

/** What a role tries to do. Whether it may is up to its permissions. */
export interface Habit {
  readonly form: TryForm;
  /** How often it tries by itself. Null when only a button makes it try. */
  readonly every: "day" | "week" | "month" | null;
}

export interface SavedRole extends Habit {
  readonly id: number;
  readonly name: string;
  /** Null for the owner. */
  readonly app: AppId | null;
  /** Where the money it takes goes. Null for the owner. */
  readonly address: string | null;
  readonly key: AuthorityKey;
  readonly sessionSecret: string | null;
  /** As last saved. The chain only keeps what is left of a one-time budget, not where it started. */
  readonly permissions: readonly Permission[];
}

export interface Contact {
  readonly name: string;
  readonly address: string;
}

/** Everything that playing the three months may change, as it was right before. */
export interface BeforePlay {
  /** Null when the chain is a surfpool, which cannot go back. */
  readonly chain: ChainState | null;
  readonly roles: readonly SavedRole[];
  readonly stakeCount: number;
  /** Receipts with a higher id came later. */
  readonly lastReceiptId: number;
}

/** What the browser remembers. Everything else is read from the chain. */
export interface SavedWallet {
  /** The wallet id the addresses derive from, as hex. */
  readonly walletId: string;
  /** Pays fees and rent. */
  readonly sponsorSecret: string;
  /** How the owner signs. */
  readonly control: ControlId;
  readonly roles: readonly SavedRole[];
  /** Where the slider begins, and the swig as it was then. */
  readonly start: { readonly slot: bigint; readonly view: WalletView };
  /** Null until somebody did something by themselves. */
  readonly beforePlay: BeforePlay | null;
  readonly contacts: readonly Contact[];
  readonly tokens: readonly Token[];
  readonly stakeCount: number;
  readonly hasVault: boolean;
  /** Everything that was tried, newest first. */
  readonly receipts: readonly Receipt[];
}

/** The two only make sense together, so they are written together. */
interface Saved {
  readonly wallet: SavedWallet;
  /** Where the slider stood. */
  readonly moment: bigint;
  /** Null when the chain is a surfpool, which remembers by itself. */
  readonly chain: ChainState | null;
}

export const STORAGE_KEY = "swig-simulator";
/** Goes up when a swig that was saved before does not fit any more. */
const VERSION = 2;

function replaceBigint(_key: string, value: unknown): unknown {
  return typeof value === "bigint" ? { $bigint: value.toString() } : value;
}

function reviveBigint(_key: string, value: unknown): unknown {
  return typeof value === "object" && value !== null && "$bigint" in value
    ? BigInt(String(value.$bigint))
    : value;
}

function isSavedWallet(value: unknown): value is SavedWallet {
  return (
    typeof value === "object" &&
    value !== null &&
    "walletId" in value &&
    "sponsorSecret" in value &&
    "control" in value &&
    "start" in value &&
    "roles" in value &&
    Array.isArray(value.roles) &&
    "contacts" in value &&
    Array.isArray(value.contacts) &&
    "tokens" in value &&
    Array.isArray(value.tokens) &&
    "beforePlay" in value &&
    "receipts" in value &&
    Array.isArray(value.receipts)
  );
}

function isSaved(value: unknown): value is Saved {
  return (
    typeof value === "object" &&
    value !== null &&
    "version" in value &&
    value.version === VERSION &&
    "moment" in value &&
    "chain" in value &&
    "wallet" in value &&
    isSavedWallet(value.wallet)
  );
}

/** Also when it is from another version, which cannot be read. */
export function hasSaved(): boolean {
  return localStorage.getItem(STORAGE_KEY) !== null;
}

export function readSaved(): Saved | null {
  const text = localStorage.getItem(STORAGE_KEY);
  if (text === null) return null;
  try {
    const value: unknown = JSON.parse(text, reviveBigint);
    return isSaved(value) ? value : null;
  } catch {
    // Not something this app wrote. Starting over is the only useful reading of it.
    return null;
  }
}

export function writeSaved(saved: Saved | null): void {
  if (saved === null) localStorage.removeItem(STORAGE_KEY);
  else {
    const text = JSON.stringify({ ...saved, version: VERSION }, replaceBigint);
    localStorage.setItem(STORAGE_KEY, text);
  }
}
