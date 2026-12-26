import { CircleCheck, CircleMinus, CircleX, Copy } from "lucide-react";
import { useState } from "react";
import { tell } from "../app/narration.ts";
import type { Outcome, Receipt } from "../app/receipts.ts";
import type { SavedWallet } from "../app/saved.ts";
import { weekOfReceipt } from "../app/story.ts";

const SHORT_LIST = 5;

function OutcomeIcon({ kind }: { readonly kind: Outcome["kind"] }) {
  if (kind === "allowed") return <CircleCheck size={16} aria-label="Allowed" />;
  if (kind === "refused") return <CircleX size={16} aria-label="Refused" />;
  return <CircleMinus size={16} aria-label="Skipped" />;
}

interface TransactionProps {
  readonly saved: SavedWallet;
  readonly receipt: Receipt;
}

function Transaction({ saved, receipt }: TransactionProps) {
  const { outcome, changes, logs } = receipt;
  const week = weekOfReceipt(saved, receipt);
  return (
    <details className="receipt">
      <summary>
        <span className="receipt-icon" data-kind={outcome.kind}>
          <OutcomeIcon kind={outcome.kind} />
        </span>
        <span className="receipt-text">{tell(saved.roles, receipt).text}</span>
        <span className="receipt-when">
          {week === null ? "Before" : week === 0 ? "Start" : `Week ${week}`}
        </span>
      </summary>
      <div className="receipt-body">
        {changes.length > 0 && (
          <table>
            <tbody>
              {changes.map((change) => (
                <tr key={change.label}>
                  <th scope="row">{change.label}</th>
                  <td>{change.before}</td>
                  <td>{change.after}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {outcome.kind === "refused" && (
          <p>
            {outcome.explanation.reason} <code>{outcome.explanation.technical}</code>
          </p>
        )}
        {outcome.kind === "skipped" && <p>Nothing was sent to the chain.</p>}
        {outcome.kind === "allowed" && (
          <button
            type="button"
            className="link"
            onClick={() => navigator.clipboard.writeText(outcome.signature)}
          >
            <Copy size={12} aria-hidden /> Copy signature
          </button>
        )}
        {logs.length > 0 && (
          <details className="logs">
            <summary>Program log</summary>
            <pre>{logs.join("\n")}</pre>
          </details>
        )}
      </div>
    </details>
  );
}

interface TransactionsProps {
  readonly saved: SavedWallet;
  /** Newest first, up to the slider's moment. */
  readonly receipts: readonly Receipt[];
}

export function Transactions({ saved, receipts }: TransactionsProps) {
  const [isLong, setIsLong] = useState(false);
  if (receipts.length === 0) return null;
  return (
    <section className="transactions" aria-label="Transactions">
      <h2>Transactions</h2>
      {(isLong ? receipts : receipts.slice(0, SHORT_LIST)).map((receipt) => (
        <Transaction key={receipt.id} saved={saved} receipt={receipt} />
      ))}
      {receipts.length > SHORT_LIST && (
        <button type="button" className="link small" onClick={() => setIsLong(!isLong)}>
          {isLong ? "Show fewer" : `Show all ${receipts.length}`}
        </button>
      )}
    </section>
  );
}
