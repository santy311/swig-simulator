import { useCallback, useMemo } from "react";
import { compose, nextForm } from "../app/composer.ts";
import { changeForm, skipAhead, slideTo, tryNow } from "../app/guide.ts";
import type { Receipt } from "../app/receipts.ts";
import { applyFixes, showRole } from "../app/roles.ts";
import type { SavedRole } from "../app/saved.ts";
import { capitalize, describeAction } from "../app/sentences.ts";
import { type OpenWallet, preview } from "../app/store.ts";
import { describeSlots } from "../chain/duration.ts";
import { useAnswer } from "./answer.ts";
import { isTyped, keepFocus } from "./focus.ts";
import { useBusy, useTyped } from "./settled.ts";
import { TrySentence } from "./TrySentence.tsx";
import { Verdict } from "./Verdict.tsx";

/** The slider went back. The chain cannot, so nothing new can be tried there. */
function BackToNow({ wallet }: { readonly wallet: OpenWallet }) {
  const { saved, view } = wallet;
  return (
    <button type="button" className="button" onClick={() => slideTo(view.slot - saved.start.slot)}>
      Back to now
    </button>
  );
}

interface TryByHandProps {
  readonly wallet: OpenWallet;
  readonly role: SavedRole;
  /** The latest thing it tried, when that is what the screen is about. */
  readonly receipt: Receipt | null;
  readonly isPast: boolean;
}

/** For a role that does nothing by itself: one button for what it does next. */
export function TryByHand({ wallet, role, receipt, isPast }: TryByHandProps) {
  const isBusy = useBusy();
  if (isPast) return <BackToNow wallet={wallet} />;
  const { saved, view } = wallet;
  const composed = compose(saved, view, role.id, nextForm(role, view));
  if (composed.kind === "incomplete") return <span className="soft">{composed.hint}</span>;
  const wait = receipt?.outcome.kind === "refused" ? receipt.outcome.explanation.wait : null;
  return (
    <span className="try-buttons">
      {wait !== null && (
        <button type="button" className="button" disabled={isBusy} onClick={() => skipAhead(wait)}>
          Skip {describeSlots(wait)}
        </button>
      )}
      <button
        type="button"
        className="button primary"
        disabled={isBusy}
        onClick={() => tryNow(role.id)}
      >
        {capitalize(describeAction(wallet, role.id, composed.action))}
      </button>
    </span>
  );
}

interface TryItProps {
  readonly wallet: OpenWallet;
  readonly role: SavedRole;
  readonly isPast: boolean;
}

/** For you: anything that a swig can do, and what it will say to that. */
export function TryIt({ wallet, role, isPast }: TryItProps) {
  const isBusy = useBusy();
  const { form } = useTyped(role) ?? role;
  const { saved, view } = wallet;
  const composed = useMemo(() => compose(saved, view, role.id, form), [saved, view, role.id, form]);
  const ask = useCallback(
    async () => (composed.kind === "ready" ? preview(wallet, role.id, composed.action) : null),
    [wallet, role.id, composed],
  );
  const answer = useAnswer(ask);
  const fix = async () => {
    if (answer?.kind !== "refused" || composed.kind !== "ready") return;
    await applyFixes(String(role.id), answer.explanation.fixes, composed.action);
    showRole();
  };
  const wait = answer?.kind === "refused" ? answer.explanation.wait : null;
  return (
    <div className="try">
      <h3>Try anything</h3>
      <TrySentence wallet={wallet} form={form} onForm={(patch) => changeForm(role.id, patch)} />
      {isPast ? (
        <BackToNow wallet={wallet} />
      ) : (
        <div className="try-now">
          <button
            type="button"
            className="button primary"
            disabled={composed.kind === "incomplete" || isBusy}
            onMouseDown={keepFocus}
            onClick={({ currentTarget }) => {
              if (isTyped(currentTarget.closest(".try"))) tryNow(role.id);
            }}
          >
            Do it
          </button>
          <Verdict
            answer={composed.kind === "ready" ? answer : { kind: "blocked", reason: composed.hint }}
          >
            {answer?.kind === "refused" && answer.explanation.fixes.length > 0 && (
              <button type="button" className="button" onClick={fix}>
                Allow it
              </button>
            )}
            {wait !== null && (
              <button type="button" className="button" onClick={() => skipAhead(wait)}>
                Skip {describeSlots(wait)}
              </button>
            )}
          </Verdict>
        </div>
      )}
    </div>
  );
}
