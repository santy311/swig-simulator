import { decimalsOf, formatAmount } from "../app/format.ts";
import { spendOf } from "../app/limits.ts";
import { useSimulator } from "../app/store.ts";
import { newsOf, type Shown } from "../app/story.ts";
import { USDC } from "../app/tokens.ts";
import { Holdings } from "./Holdings.tsx";
import { Member } from "./Member.tsx";

/** Who makes the big number smaller while it plays. The open page already says so for its own app. */
function Payment({ shown }: { readonly shown: Shown }) {
  const page = useSimulator((state) => state.page);
  const isPlaying = useSimulator((state) => state.isPlaying);
  const news = newsOf(shown);
  if (!isPlaying || news === null || String(news.roleId) === page) return null;
  if (news.action === null || news.outcome.kind !== "allowed") return null;
  const spend = spendOf(news.action);
  if (spend?.token?.mint !== USDC.mint) return null;
  return (
    <span key={news.id} className="payment">
      <strong>−{formatAmount(spend.amount, decimalsOf(spend.token))}</strong> {news.roleName}
    </span>
  );
}

/** The swig: what it holds, and everyone who can use it. */
export function Treasury({ shown }: { readonly shown: Shown }) {
  const { saved, view } = shown;
  const balance = view.tokens.find(({ token }) => token.mint === USDC.mint)?.amount ?? 0n;
  return (
    <section className="treasury card" aria-labelledby="treasury-title">
      <h1 id="treasury-title">Your swig</h1>
      <p className="balance">
        <strong>{formatAmount(balance, USDC.decimals)}</strong> USDC
        <Payment shown={shown} />
      </p>
      <Holdings shown={shown} />
      <div className="members-title">
        <h2>Who can use it</h2>
        <span className="soft small">
          {saved.roles.length === 1 ? "1 role" : `${saved.roles.length} roles`}
        </span>
      </div>
      <ul className="rows">
        {saved.roles.map((role) => (
          <Member key={role.id} shown={shown} role={role} />
        ))}
      </ul>
    </section>
  );
}
