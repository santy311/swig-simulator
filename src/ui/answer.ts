import { useEffect, useState } from "react";
import { type Preview, useSimulator, whileIdle } from "../app/store.ts";

const TYPING_MS = 220;

/** Asks the program again whenever the question changes. Null until it has answered. */
export function useAnswer(ask: () => Promise<Preview | null>): Preview | null {
  const [answer, setAnswer] = useState<Preview | null>(null);
  const isBusy = useSimulator((state) => state.busy !== null);
  useEffect(() => {
    if (isBusy) return;
    let isCurrent = true;
    const timer = setTimeout(
      () =>
        whileIdle(async () => {
          if (!isCurrent) return;
          const next = await ask();
          if (isCurrent) setAnswer(next);
        }),
      TYPING_MS,
    );
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [ask, isBusy]);
  return answer;
}
