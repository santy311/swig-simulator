import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { type Spend, spendOf } from "../app/limits.ts";
import type { Receipt } from "../app/receipts.ts";

export interface Flight {
  readonly use: Receipt;
  readonly spend: Spend;
  /** It reached the limit. Allowed money stays there, refused money turns around. */
  readonly hasLanded: boolean;
}

export interface Flights {
  readonly flights: readonly Flight[];
  readonly land: (id: number) => void;
  readonly finish: (id: number) => void;
}

function isStill(): boolean {
  return document.hidden || matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Sends money flying for every try that comes into view. Going back in time moves nothing. */
export function useFlights(visible: readonly Receipt[], startSlot: bigint): Flights {
  const [flights, setFlights] = useState<readonly Flight[]>([]);
  const known = useRef<ReadonlySet<number> | null>(null);
  useLayoutEffect(() => {
    const before = known.current;
    known.current = new Set(visible.map((use) => use.id));
    // What already happened when the page opened is history, not news.
    if (before === null || isStill()) return;
    // After a big jump, only the last try of each role flies.
    const started = new Map<number, Flight>();
    for (const use of visible) {
      const spend = use.action === null ? null : spendOf(use.action);
      if (spend === null || before.has(use.id) || started.has(use.roleId)) continue;
      if (use.slot >= startSlot) started.set(use.roleId, { use, spend, hasLanded: false });
    }
    setFlights((current) => {
      const kept = current.filter(({ use }) => visible.includes(use));
      return started.size === 0 && kept.length === current.length
        ? current
        : [...kept, ...started.values()];
    });
  }, [visible, startSlot]);
  const land = useCallback((id: number) => {
    setFlights((current) =>
      current.map((flight) => (flight.use.id === id ? { ...flight, hasLanded: true } : flight)),
    );
  }, []);
  const finish = useCallback((id: number) => {
    setFlights((current) => current.filter((flight) => flight.use.id !== id));
  }, []);
  return { flights, land, finish };
}
