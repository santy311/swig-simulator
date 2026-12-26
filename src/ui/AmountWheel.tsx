import { ChevronsUpDown } from "lucide-react";
import { type CSSProperties, useId, useLayoutEffect, useRef } from "react";

const ROW = 44;

interface AmountWheelProps {
  readonly label: string;
  readonly amounts: readonly number[];
  readonly picked: number;
  readonly onPick: (amount: number) => void;
}

/** Amounts to scroll through. Whatever stops in the middle is picked. */
export function AmountWheel({ label, amounts, picked, onPick }: AmountWheelProps) {
  const name = useId();
  const wheel = useRef<HTMLFieldSetElement>(null);
  const first = useRef(amounts.indexOf(picked));
  useLayoutEffect(() => {
    wheel.current?.scrollTo({ top: first.current * ROW, behavior: "instant" });
  }, []);
  return (
    <div className="wheel" style={{ "--row": `${ROW}px` } as CSSProperties}>
      <fieldset
        ref={wheel}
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
              // Only scrolls there. Scrolling is what picks.
              onChange={() => wheel.current?.scrollTo({ top: index * ROW })}
            />
            {amount.toLocaleString("en-US")}
          </label>
        ))}
      </fieldset>
      <ChevronsUpDown size={16} aria-hidden />
    </div>
  );
}
