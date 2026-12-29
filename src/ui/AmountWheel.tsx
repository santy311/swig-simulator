import { ChevronDown, ChevronUp } from "lucide-react";
import { type CSSProperties, useId, useLayoutEffect, useRef } from "react";

const ROW = 36;

interface AmountWheelProps {
  readonly label: string;
  /** The largest one first, so that up is more. */
  readonly amounts: readonly number[];
  readonly picked: number;
  readonly onPick: (amount: number) => void;
}

/** Amounts to scroll through. Whatever stops in the middle is picked. */
export function AmountWheel({ label, amounts, picked, onPick }: AmountWheelProps) {
  const name = useId();
  const wheel = useRef<HTMLDivElement>(null);
  const at = amounts.indexOf(picked);
  const first = useRef(at);
  useLayoutEffect(() => {
    wheel.current?.scrollTo({ top: first.current * ROW, behavior: "instant" });
  }, []);
  // Only scrolls there. Scrolling is what picks.
  const go = (index: number) => wheel.current?.scrollTo({ top: index * ROW });
  return (
    <div className="wheel" style={{ "--row": `${ROW}px` } as CSSProperties}>
      <div
        ref={wheel}
        role="radiogroup"
        aria-label={label}
        onScroll={({ currentTarget }) => {
          const amount = amounts[Math.round(currentTarget.scrollTop / ROW)];
          if (amount !== undefined && amount !== picked) onPick(amount);
        }}
      >
        {amounts.map((amount, index) => (
          <label key={amount}>
            <input
              type="radio"
              className="visually-hidden"
              name={name}
              checked={amount === picked}
              onChange={() => go(index)}
            />
            {amount.toLocaleString("en-US")}
          </label>
        ))}
      </div>
      {/* For a mouse without a wheel. The arrow keys move between the amounts by themselves. */}
      <button type="button" tabIndex={-1} aria-label="More" onClick={() => go(at - 1)}>
        <ChevronUp size={14} aria-hidden />
      </button>
      <button type="button" tabIndex={-1} aria-label="Less" onClick={() => go(at + 1)}>
        <ChevronDown size={14} aria-hidden />
      </button>
    </div>
  );
}
