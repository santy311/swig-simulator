import { formatAsset } from "../app/format.ts";
import type { OpenWallet } from "../app/store.ts";
import { USDC } from "../app/tokens.ts";
import type { WalletView } from "../swig/wallet.ts";
import { useCounted } from "./counted.ts";
import { Holdings } from "./Holdings.tsx";
import { Member, type Shown } from "./Member.tsx";

interface TreasuryProps {
  readonly wallet: OpenWallet;
  /** Money leaves the balance as soon as it is on its way. */
  readonly view: WalletView;
  readonly shown: Shown;
}

/** The swig: what it holds, and everyone who can use it. */
export function Treasury({ wallet, view, shown }: TreasuryProps) {
  const balance = view.tokens.find(({ token }) => token.mint === USDC.mint)?.amount ?? 0n;
  const counted = useCounted(balance, USDC.decimals);
  return (
    <section className="treasury card" aria-label="Your swig">
      <p className="soft">Your swig</p>
      <p className="balance">
        <span data-money aria-hidden>
          {formatAsset(counted, USDC)}
        </span>
        <span className="visually-hidden">{formatAsset(balance, USDC)}</span>
      </p>
      <Holdings wallet={wallet} view={view} slot={shown.slot} />
      <ul className="members">
        {wallet.saved.roles.map((role) => (
          <Member key={role.id} wallet={wallet} role={role} shown={shown} />
        ))}
      </ul>
    </section>
  );
}
