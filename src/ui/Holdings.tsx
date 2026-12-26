import { ChevronDown, Lock, Plus } from "lucide-react";
import { type FormEvent, useState } from "react";
import { formatAsset, shorten } from "../app/format.ts";
import { addressName, roleName, subAccountName, tokenOf } from "../app/names.ts";
import { addMoney, addToken, type OpenWallet, openVault, useSimulator } from "../app/store.ts";
import { USDC } from "../app/tokens.ts";
import { describeSlots } from "../chain/duration.ts";
import type { WalletView } from "../swig/wallet.ts";

const TEN_SOL = 10_000_000_000n;

const STAKE_WORDS = {
  undelegated: "not staked",
  staked: "staked",
  unstaking: "unstaking",
  withdrawable: "ready to withdraw",
} as const;

function AddTokenForm() {
  const [symbol, setSymbol] = useState("");
  const [mint, setMint] = useState("");
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    await addToken(symbol.trim(), mint.trim());
    setSymbol("");
    setMint("");
  };
  return (
    <details>
      <summary className="link">Add a token</summary>
      <form className="token-form" onSubmit={submit}>
        <input
          className="field"
          aria-label="Name"
          placeholder="Name, like BONK"
          value={symbol}
          onChange={(event) => setSymbol(event.target.value)}
        />
        <input
          className="field"
          aria-label="Mint address"
          placeholder="Mainnet mint address"
          value={mint}
          onChange={(event) => setMint(event.target.value)}
        />
        <button
          type="submit"
          className="button"
          disabled={symbol.trim() === "" || mint.trim().length < 32}
        >
          Add
        </button>
      </form>
    </details>
  );
}

interface BalanceProps {
  readonly name: string;
  readonly text: string;
  readonly onAdd: (() => void) | null;
}

function Balance({ name, text, onAdd }: BalanceProps) {
  const isBusy = useSimulator((state) => state.busy !== null);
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

/** The money besides the big number, wherever it is. */
function summaryOf(view: WalletView, slot: bigint): string {
  const sum = (amounts: readonly bigint[]) => amounts.reduce((total, amount) => total + amount, 0n);
  const inSol = [
    { words: "in sub-accounts", lamports: sum(view.subAccounts.map((sub) => sub.lamports)) },
    { words: "staked", lamports: sum(view.stakes.map((stake) => stake.lamports)) },
  ];
  const tokens = view.tokens.filter(
    ({ token, amount }) => token.mint !== USDC.mint && (amount ?? 0n) > 0n,
  );
  const held = view.locks.some((lock) => lock.amount > 0n && lock.expiresAt > slot);
  return [
    formatAsset(view.lamports, null),
    ...tokens.map(({ token, amount }) => formatAsset(amount ?? 0n, token)),
    ...inSol
      .filter(({ lamports }) => lamports > 0n)
      .map(({ words, lamports }) => `${formatAsset(lamports, null)} ${words}`),
    ...(held ? ["some on hold"] : []),
  ].join(", ");
}

interface HoldingsProps {
  readonly wallet: OpenWallet;
  /** The swig at the slider's moment. */
  readonly view: WalletView;
  readonly slot: bigint;
}

/** Everything else the swig has. Closed, it is one line. */
export function Holdings({ wallet, view, slot }: HoldingsProps) {
  const { saved } = wallet;
  const isBusy = useSimulator((state) => state.busy !== null);
  const holds = view.locks.filter((lock) => lock.amount > 0n && lock.expiresAt > slot);
  return (
    <details className="holdings">
      <summary>
        and {summaryOf(view, slot)} <ChevronDown size={14} aria-hidden />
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
            name="Vault, outside the wallet"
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
      <AddTokenForm />
      {view.vault === null && (
        <button type="button" className="link" disabled={isBusy} onClick={openVault}>
          Open a vault in another program
        </button>
      )}
      <p className="soft" title={view.address}>
        {shorten(view.address)}
      </p>
    </details>
  );
}
