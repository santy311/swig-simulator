import { useEffect, useRef, useState } from "react";

const COUNT_MS = 500;
const STEPS = 40n;

/** Counts to a new amount instead of jumping there, in whole coins so the decimals do not flicker. */
export function useCounted(amount: bigint, decimals: number): bigint {
  const [shown, setShown] = useState(0n);
  const latest = useRef(0n);
  useEffect(() => {
    const from = latest.current;
    const isStill = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const started = performance.now();
    let frame = 0;
    const step = () => {
      const passed = isStill ? 1 : Math.min(1, (performance.now() - started) / COUNT_MS);
      const eased = Math.round((1 - (1 - passed) ** 3) * Number(STEPS));
      latest.current = from + ((amount - from) * BigInt(eased)) / STEPS;
      setShown(latest.current);
      if (passed < 1) frame = requestAnimationFrame(step);
    };
    step();
    return () => cancelAnimationFrame(frame);
  }, [amount]);
  const coin = 10n ** BigInt(decimals);
  return shown === amount ? amount : (shown / coin) * coin;
}
