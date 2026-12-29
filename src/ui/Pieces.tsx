import { Check } from "lucide-react";
import { numberIn } from "../app/limits.ts";
import type { LimitPicture } from "../app/usage.ts";

interface PiecesProps {
  readonly picture: LimitPicture;
  /** The payment that the screen is about. Null when there is none. */
  readonly paidId: number | null;
  /** Shows that payment leave. */
  readonly isLive: boolean;
}

/** A limit, cut into payments: solid is still there, pale with a check was used. */
export function Pieces({ picture, paidId, isLive }: PiecesProps) {
  const { allowance, pieces } = picture;
  const latest = pieces.findLastIndex((piece) => piece.isUsed);
  return (
    <ol className="pieces" aria-hidden>
      {[...pieces.entries()].map(([place, { amount, isUsed, label }]) => (
        <li key={place} style={{ flexGrow: Number(amount) }}>
          <span className="piece-label">{label}</span>
          <span
            className="piece"
            data-used={isUsed}
            data-latest={place === latest && paidId !== null}
          >
            {isUsed && <Check size={16} />}
            {numberIn(allowance, amount)}
            {place === latest && paidId !== null && isLive && (
              <span key={paidId} className="piece-leaving">
                {numberIn(allowance, amount)}
              </span>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}
