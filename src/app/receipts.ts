import type { Action } from "../swig/actions.ts";
import { availableAt } from "../swig/permissions.ts";
import type { WalletView } from "../swig/wallet.ts";
import type { Explanation } from "./explain.ts";
import { formatAsset } from "./format.ts";
import { toSpendLimit } from "./limits.ts";
import { roleName, subAccountName, tokenOf } from "./names.ts";
import type { SavedWallet } from "./saved.ts";
import { describePermission } from "./sentences.ts";

export interface Change {
  readonly label: string;
  readonly before: string;
  readonly after: string;
}

export type Outcome =
  | {
      readonly kind: "allowed";
      readonly signature: string;
      /** For the link to Solana Explorer. Older ones that a browser still remembers have none. */
      readonly packed?: string;
    }
  | { readonly kind: "refused"; readonly explanation: Explanation }
  /** Nothing was sent, because there was nothing to do it to. */
  | { readonly kind: "skipped"; readonly reason: string };

export interface Receipt {
  readonly id: number;
  readonly roleId: number;
  readonly roleName: string;
  /** Null when nothing was sent. */
  readonly action: Action | null;
  /** Reads after "wants to". */
  readonly sentence: string;
  /** The role's key was stolen, and this is the thief. */
  readonly isTheft: boolean;
  readonly slot: bigint;
  readonly outcome: Outcome;
  readonly changes: readonly Change[];
  readonly logs: readonly string[];
  /** The swig right after it. The chain only knows now, so this is how the slider goes back. */
  readonly view: WalletView;
}

function meterLines(saved: SavedWallet, view: WalletView): Map<string, string> {
  const lines = new Map<string, string>();
  lines.set("Your swig, SOL", formatAsset(view.lamports, null));
  for (const { token, amount } of view.tokens) {
    lines.set(
      `Your swig, ${token.symbol}`,
      amount === null ? "closed" : formatAsset(amount, token),
    );
  }
  for (const role of view.roles) {
    for (const granted of role.permissions) {
      const available = availableAt(granted, view.slot);
      if (available === null) continue;
      const limit = toSpendLimit(granted.permission);
      const token = limit?.family === "token" ? tokenOf(saved, limit.mint) : null;
      const label = describePermission(saved, granted.permission);
      lines.set(`${roleName(saved, role.id)}, ${label}`, `${formatAsset(available, token)} left`);
    }
  }
  for (const sub of view.subAccounts) {
    lines.set(
      subAccountName(sub),
      `${formatAsset(sub.lamports, null)}${sub.enabled ? "" : ", paused"}`,
    );
  }
  for (const stake of view.stakes) {
    lines.set(`Stake ${stake.index + 1}`, `${formatAsset(stake.lamports, null)}, ${stake.state}`);
  }
  for (const lock of view.locks) {
    const token = lock.mint === null ? null : tokenOf(saved, lock.mint);
    lines.set(`Hold ${lock.id}`, formatAsset(lock.amount, token));
  }
  if (view.vault !== null) lines.set("Vault", formatAsset(view.vault.lamports, null));
  return lines;
}

/** Everything a transaction moved, read from the chain before and after it. */
export function changesBetween(
  saved: SavedWallet,
  before: WalletView,
  after: WalletView,
): Change[] {
  const old = meterLines(saved, before);
  const current = meterLines(saved, after);
  const labels = new Set([...old.keys(), ...current.keys()]);
  return [...labels].flatMap((label) => {
    const was = old.get(label) ?? "none";
    const is = current.get(label) ?? "none";
    return was === is ? [] : [{ label, before: was, after: is }];
  });
}
