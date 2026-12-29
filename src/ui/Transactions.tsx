import { Check, ChevronRight, Copy, ExternalLink, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { explorerLink } from "../app/explorer.ts";
import { shorten } from "../app/format.ts";
import { pause } from "../app/guide.ts";
import { OWNER } from "../app/names.ts";
import { describeTry } from "../app/narration.ts";
import type { Receipt } from "../app/receipts.ts";
import type { SavedWallet } from "../app/saved.ts";
import { isTake } from "../app/sentences.ts";
import { dayOf, type Shown, stopsPerWeek, weekOfReceipt } from "../app/story.ts";
import { DAY_NAMES } from "../app/usage.ts";
import { appColor } from "./roleColor.ts";
import { RoleIcon } from "./Tile.tsx";

/** The whole signature. Click it to copy it. */
function Signature({ signature }: { readonly signature: string }) {
  const [isCopied, setCopied] = useState(false);
  const code = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!isCopied) return;
    const timer = setTimeout(() => setCopied(false), 2_000);
    return () => clearTimeout(timer);
  }, [isCopied]);
  const Icon = isCopied ? Check : Copy;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(signature);
      setCopied(true);
    } catch {
      // The browser does not allow it. Selected, it can still be copied by hand.
      if (code.current !== null) getSelection()?.selectAllChildren(code.current);
    }
  };
  return (
    <button type="button" className="signature" title="Copy the signature" onClick={copy}>
      <code ref={code}>{signature}</code>
      <Icon size={14} aria-label={isCopied ? "Copied" : "Copy"} />
    </button>
  );
}

function describeWhen(saved: SavedWallet, receipt: Receipt): string {
  const week = weekOfReceipt(saved, receipt) ?? 0;
  if (week === 0) return "At the start";
  const day = stopsPerWeek(saved) === 1 ? null : dayOf(receipt.slot - saved.start.slot);
  return day === null ? `Week ${week}` : `Week ${week}, ${DAY_NAMES[day]?.slice(0, 3)}`;
}

interface OutcomeProps {
  readonly saved: SavedWallet;
  readonly receipt: Receipt;
}

/** How it ended, in a word. The details say why. */
function Outcome({ saved, receipt }: OutcomeProps) {
  const { outcome, action, roleId } = receipt;
  if (outcome.kind === "refused") {
    return (
      <span>
        <X size={14} strokeWidth={3} aria-hidden /> Refused
      </span>
    );
  }
  if (outcome.kind === "skipped") return <span>Nothing sent</span>;
  const role = saved.roles.find((entry) => entry.id === roleId);
  return <span>{action !== null && isTake(role, action) ? "Paid" : "Done"}</span>;
}

/** Everything a developer wants to know about it. */
function Details({ receipt }: { readonly receipt: Receipt }) {
  const { outcome, changes, logs } = receipt;
  return (
    <div className="transaction-details">
      {changes.length > 0 && (
        <table>
          <tbody>
            {changes.map((change) => (
              <tr key={change.label}>
                <th scope="row">{change.label}</th>
                <td>{change.before}</td>
                <td>→ {change.after}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {outcome.kind === "refused" && (
        <p>
          {outcome.explanation.reason} The Swig program refuses it before it is sent, so it has no
          signature. <code>{outcome.explanation.technical}</code>
        </p>
      )}
      {outcome.kind === "skipped" && <p>{outcome.reason} So there was nothing to send.</p>}
      {outcome.kind === "allowed" && <Signature signature={outcome.signature} />}
      {logs.length > 0 && (
        <details>
          <summary className="link">Program log</summary>
          <pre>{logs.join("\n")}</pre>
        </details>
      )}
    </div>
  );
}

interface TransactionProps extends OutcomeProps {
  /** The one above it is from a later week. */
  readonly isNewWeek: boolean;
}

function Transaction({ saved, receipt, isNewWeek }: TransactionProps) {
  const [isOpen, setOpen] = useState(false);
  const toggle = () => {
    // The next payment would take it away.
    if (!isOpen) pause();
    setOpen(!isOpen);
  };
  const { roleId, roleName, outcome } = receipt;
  const app = saved.roles.find((role) => role.id === roleId)?.app ?? null;
  return (
    <li style={appColor(app, roleId)} data-new-week={isNewWeek}>
      <button type="button" aria-expanded={isOpen} onClick={toggle}>
        <ChevronRight size={16} aria-hidden />
        <span className="soft">{describeWhen(saved, receipt)}</span>
        <span className="transaction-who">
          {(app !== null || roleId === OWNER) && <RoleIcon app={app} control={saved.control} />}
          <strong>{roleId === OWNER ? "You" : roleName}</strong>
        </span>
        <span>{describeTry(saved, receipt)}</span>
        <Outcome saved={saved} receipt={receipt} />
      </button>
      {outcome.kind === "allowed" && outcome.packed !== undefined && (
        <a
          href={explorerLink(outcome.signature, outcome.packed)}
          target="_blank"
          rel="noreferrer"
          title="Open in Solana Explorer"
        >
          <code>{shorten(outcome.signature)}</code>
          <ExternalLink size={14} aria-label="Open in Solana Explorer" />
        </a>
      )}
      {isOpen && <Details receipt={receipt} />}
    </li>
  );
}

interface TransactionsProps {
  readonly shown: Shown;
  /** Whose page is open. Null for an app that is not in. */
  readonly roleId: number | null;
}

/** Which one it is, while there is only one. */
function describeLatest(own: Receipt | undefined): string {
  if (own === undefined) return "Latest transaction";
  return own.roleId === OWNER ? "Your latest transaction" : `${own.roleName}’s latest transaction`;
}

/** Every transaction up to the moment on screen. Closed, it is only the latest one of the open page. */
export function Transactions({ shown, roleId }: TransactionsProps) {
  const [isLong, setIsLong] = useState(false);
  const { saved, receipts } = shown;
  // Who was let in before the first week is on screen already.
  if (receipts.every((receipt) => weekOfReceipt(saved, receipt) === null)) return null;
  const own = receipts.find((receipt) => receipt.roleId === roleId);
  const listed = isLong ? receipts : own === undefined ? receipts.slice(0, 1) : [own];
  const weeks = listed.map((receipt) => weekOfReceipt(saved, receipt));
  return (
    <section className="transactions" aria-labelledby="transactions-title">
      <header>
        <h2 id="transactions-title">{isLong ? "All transactions" : describeLatest(own)}</h2>
        <p className="small soft">
          The real Swig program decides, on a small Solana chain in this page.
        </p>
        <button type="button" className="link" onClick={() => setIsLong(!isLong)}>
          {isLong ? "Show only the latest" : "Show all"}
        </button>
      </header>
      <ul>
        {listed.map((receipt, index) => (
          <Transaction
            key={receipt.id}
            saved={saved}
            receipt={receipt}
            isNewWeek={index > 0 && weeks[index] !== weeks[index - 1]}
          />
        ))}
      </ul>
    </section>
  );
}
