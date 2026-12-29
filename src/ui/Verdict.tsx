import { CircleCheck, CircleX } from "lucide-react";
import type { ReactNode } from "react";
import type { Preview } from "../app/store.ts";

interface VerdictProps {
  /** Null while the program has not answered yet. */
  readonly answer: Preview | null;
  /** What helps against a refusal. */
  readonly children?: ReactNode;
}

function Answer({ answer, children }: VerdictProps) {
  if (answer === null) return <span className="soft">…</span>;
  switch (answer.kind) {
    case "blocked":
      return <span>{answer.reason}</span>;
    case "allowed":
      return (
        <>
          <strong>
            <CircleCheck size={18} aria-hidden /> Your swig will say yes.
          </strong>
          <span>{answer.note}</span>
        </>
      );
    case "refused":
      return (
        <>
          <strong className="refused" title={answer.explanation.technical}>
            <CircleX size={18} aria-hidden /> Your swig will say no.
          </strong>
          <span>{answer.explanation.reason}</span>
          <div className="try-buttons">{children}</div>
        </>
      );
  }
}

/** What your swig will say to something, before anybody does it. */
export function Verdict({ answer, children }: VerdictProps) {
  return (
    <div className="verdict" role="status" tabIndex={-1}>
      <Answer answer={answer}>{children}</Answer>
    </div>
  );
}
