import { Check, CircleCheck, CircleMinus, CircleX, Copy, ExternalLink } from "lucide-react";
import { useState } from "react";
import { explorerLink } from "../app/explorer.ts";
import { shorten } from "../app/format.ts";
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

/** The whole signature. Click it to copy it. */
function Signature({ signature }: { readonly signature: string }) {
  const [isCopied, setCopied] = useState(false);
  const Icon = isCopied ? Check : Copy;
  const copy = async () => {
    await navigator.clipboard.writeText(signature);
    setCopied(true);
  };
  return (
    <button type="button" className="signature" title="Copy signature" onClick={copy}>
      <code>{signature}</code>
      <Icon size={14} aria-label={isCopied ? "Copied" : "Copy"} />
    </button>
  );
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
        {outcome.kind === "allowed" && (
          <code className="receipt-signature">{shorten(outcome.signature)}</code>
        )}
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
            {outcome.explanation.reason} It was not sent, so it has no signature.{" "}
            <code>{outcome.explanation.technical}</code>
          </p>
        )}
        {outcome.kind === "skipped" && <p>Nothing was sent to the chain.</p>}
        {outcome.kind === "allowed" && <Signature signature={outcome.signature} />}
        {outcome.kind === "allowed" && outcome.packed !== undefined && (
          <a
            className="link small explorer"
            href={explorerLink(outcome.signature, outcome.packed)}
            target="_blank"
            rel="noreferrer"
          >
            Open in Explorer
            <ExternalLink size={14} aria-hidden />
          </a>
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
