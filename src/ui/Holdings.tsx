import { ChevronDown, Lock, Plus } from "lucide-react";
import { formatAsset, shorten } from "../app/format.ts";
import { addMoney, addToken, openVault } from "../app/money.ts";
import { addressName, roleName, subAccountName, tokenOf } from "../app/names.ts";
import type { Shown } from "../app/story.ts";
import { MORE_TOKENS, USDC } from "../app/tokens.ts";
import { describeSlots } from "../chain/duration.ts";
import type { Token, WalletView } from "../swig/wallet.ts";
import { useBusy } from "./settled.ts";

const TEN_SOL = 10_000_000_000n;

const STAKE_WORDS = {
  undelegated: "not staked",
  staked: "staked",
  unstaking: "unstaking",
  withdrawable: "ready to withdraw",
} as const;

function AddToken({ held }: { readonly held: readonly Token[] }) {
  const isBusy = useBusy();
  const rest = MORE_TOKENS.filter((token) => !held.some(({ mint }) => mint === token.mint));
  if (rest.length === 0) return null;
  return (
    <details>
      <summary className="link">Add a token</summary>
      <div className="token-choices">
        {rest.map((token) => (
          <button
            key={token.mint}
            type="button"
            className="button"
            disabled={isBusy}
            onClick={() => addToken(token)}
          >
            {token.symbol}
          </button>
        ))}
      </div>
    </details>
  );
}

interface BalanceProps {
  readonly name: string;
  readonly text: string;
  readonly onAdd: (() => void) | null;
}

function Balance({ name, text, onAdd }: BalanceProps) {
  const isBusy = useBusy();
  return (
    <li>
      <span>{name}</span>
      <strong>{text}</strong>
      {onAdd !== null && (
        <button
          type="button"
          className="icon-button"
          aria-label={`Add ${name}`}
          disabled={isBusy}
          onClick={onAdd}
        >
          <Plus size={15} aria-hidden />
        </button>
      )}
    </li>
  );
}

/** Commas only: with an "and", the line gets a second row as soon as a sub-account has money. */
const LIST = new Intl.ListFormat("en", { type: "unit", style: "short" });

/** The money besides the big number, wherever it is. */
function summaryOf(view: WalletView): string {
  const sum = (amounts: readonly bigint[]) => amounts.reduce((total, amount) => total + amount, 0n);
  const inSol = [
    { words: "in sub-accounts", lamports: sum(view.subAccounts.map((sub) => sub.lamports)) },
    { words: "staked", lamports: sum(view.stakes.map((stake) => stake.lamports)) },
  ];
  const tokens = view.tokens.filter(
    ({ token, amount }) => token.mint !== USDC.mint && (amount ?? 0n) > 0n,
  );
  const all = LIST.format([
    formatAsset(view.lamports, null),
    ...tokens.map(({ token, amount }) => formatAsset(amount ?? 0n, token)),
    ...inSol
      .filter(({ lamports }) => lamports > 0n)
      .map(({ words, lamports }) => `${formatAsset(lamports, null)} ${words}`),
  ]);
  return `plus ${all}`;
}

/** Everything else the swig has. Closed, it is one line. */
export function Holdings({ shown }: { readonly shown: Shown }) {
  const { saved, view, slot } = shown;
  const isBusy = useBusy();
  const holds = view.locks.filter((lock) => lock.amount > 0n && lock.expiresAt > slot);
  return (
    <details className="holdings">
      <summary>
        <span>{summaryOf(view)}</span>
        <ChevronDown size={16} aria-hidden />
      </summary>
      <ul>
        <Balance
          name="SOL"
          text={formatAsset(view.lamports, null)}
          onAdd={() => addMoney(null, TEN_SOL)}
        />
        {view.tokens.map(({ token, amount }) => (
          <Balance
            key={token.mint}
            name={token.symbol}
            text={amount === null ? "closed" : formatAsset(amount, token)}
            onAdd={() => addMoney(token.mint, 1_000n * 10n ** BigInt(token.decimals))}
          />
        ))}
        {view.subAccounts.map((sub) => (
          <Balance
            key={sub.address}
            name={`${subAccountName(sub)}${sub.enabled ? "" : ", paused"}`}
            text={formatAsset(sub.lamports, null)}
            onAdd={null}
          />
        ))}
        {view.stakes.map((stake) => (
          <Balance
            key={stake.address}
            name={`Stake ${stake.index + 1}, ${STAKE_WORDS[stake.state]}`}
            text={formatAsset(stake.lamports, null)}
            onAdd={null}
          />
        ))}
        {view.vault !== null && (
          <Balance
            name="Vault, outside your swig"
            text={formatAsset(view.vault.lamports, null)}
            onAdd={null}
          />
        )}
      </ul>
      {holds.map((lock) => (
        <p key={lock.id} className="soft">
          <Lock size={12} aria-hidden />{" "}
          {formatAsset(lock.amount, lock.mint === null ? null : tokenOf(saved, lock.mint))} held by{" "}
          {roleName(saved, lock.roleId)} for {describeSlots(lock.expiresAt - slot)}
        </p>
      ))}
      {view.rentClaimer !== null && (
        <p className="soft">Freed rent goes to {addressName(saved, view, view.rentClaimer)}</p>
      )}
      <AddToken held={saved.tokens} />
      {view.vault === null && (
        <button type="button" className="link" disabled={isBusy} onClick={openVault}>
          Open a vault in another program
        </button>
      )}
      <p className="soft" title={view.address}>
        {shorten(view.address)}
      </p>
      {saved.beforePlay !== null && (
        <p className="small soft">The three months start over with this change.</p>
      )}
    </details>
  );
}
