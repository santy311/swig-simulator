import { useLayoutEffect, useRef } from "react";
import { formatAsset } from "../app/format.ts";
import type { Flight, Flights } from "./flights.ts";
import { roleColor } from "./roleColor.ts";

const THERE_MS = 620;
const BACK_MS = 560;
const ON_MS = 480;
const ABSORB_MS = 180;
const STEPS = 14;

interface Point {
  readonly x: number;
  readonly y: number;
}

function place({ x, y }: Point, scale: number, opacity: number): Keyframe {
  return { transform: `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${scale})`, opacity };
}

function curve(from: Point, bend: Point, to: Point): Point[] {
  return Array.from({ length: STEPS + 1 }, (_, step) => {
    const t = step / STEPS;
    const mix = (start: number, middle: number, end: number) =>
      (1 - t) ** 2 * start + 2 * (1 - t) * t * middle + t ** 2 * end;
    return { x: mix(from.x, bend.x, to.x), y: mix(from.y, bend.y, to.y) };
  });
}

interface CoinProps {
  readonly flight: Flight;
  readonly land: Flights["land"];
  readonly finish: Flights["finish"];
}

/**
 * One try: from the balance to the app's limit, and straight back if it does not fit. What fits goes
 * on to the app's page when that is open.
 */
function Coin({ flight, land, finish }: CoinProps) {
  const coin = useRef<HTMLSpanElement>(null);
  const { use, spend, hasLanded } = flight;
  const { id, roleId } = use;
  const isRefused = use.outcome.kind === "refused";

  useLayoutEffect(() => {
    const element = coin.current;
    const home = element?.closest(".home");
    const money = home?.querySelector("[data-money]")?.getBoundingClientRect();
    const row = home?.querySelector(`[data-member="${roleId}"]`);
    // Without a limit the money goes to whoever took it.
    const bar = row?.querySelector("[data-bar]") ?? row?.querySelector(".tile");
    const fill = bar?.querySelector("i")?.getBoundingClientRect();
    const till = home?.querySelector(`[data-till="${roleId}"]`)?.getBoundingClientRect();
    if (!element || !home || !money || !bar) {
      finish(id);
      return;
    }
    const origin = home.getBoundingClientRect();
    const wall = bar.getBoundingClientRect();
    const from = { x: money.right - origin.left, y: money.top + money.height / 2 - origin.top };
    const to = {
      x: (isRefused || fill === undefined ? wall.right : fill.right + 8) - origin.left,
      y: wall.top + wall.height / 2 - origin.top,
    };
    // Leaves sideways and arrives from above.
    const path = curve(from, { x: Math.max(from.x, to.x) + 60, y: (from.y + to.y) / 2 }, to);
    let isGone = false;
    // A cancelled animation rejects. By then `isGone` says there is nothing left to do.
    const play = (frames: Keyframe[], duration: number, easing: string) =>
      element.animate(frames, { duration, easing, fill: "both" }).finished.catch(() => null);
    const fly = async () => {
      const there = path.map((point, step) => place(point, step === 0 ? 0.6 : 1, step && 1));
      await play(there, THERE_MS, "cubic-bezier(0.45, 0, 0.6, 1)");
      if (isGone) return;
      land(id);
      if (isRefused) {
        const back = path.toReversed();
        const frames = back.map((point, step) => place(point, 1, step === STEPS ? 0 : 1));
        await play(frames, BACK_MS, "cubic-bezier(0.1, 0.7, 0.3, 1)");
      } else {
        let end = to;
        if (till !== undefined) {
          end = {
            x: till.left + till.width / 2 - origin.left,
            y: till.top + till.height / 2 - origin.top,
          };
          const over = { x: (to.x + end.x) / 2, y: Math.min(to.y, end.y) - 40 };
          const on = curve(to, over, end).map((point) => place(point, 1, 1));
          await play(on, ON_MS, "cubic-bezier(0.4, 0, 0.3, 1)");
          if (isGone) return;
        }
        await play([place(end, 1, 1), place(end, 0.4, 0)], ABSORB_MS, "ease-in");
      }
      if (!isGone) finish(id);
    };
    fly();
    return () => {
      isGone = true;
      for (const animation of element.getAnimations()) animation.cancel();
    };
  }, [id, roleId, isRefused, land, finish]);

  return (
    <span
      ref={coin}
      className="coin"
      data-refused={isRefused && hasLanded}
      style={roleColor(roleId)}
    >
      {formatAsset(spend.amount, spend.token)}
    </span>
  );
}

export function FlyingMoney({ flights, land, finish }: Flights) {
  return (
    <div className="flying" aria-hidden>
      {flights.map((flight) => (
        <Coin key={flight.use.id} flight={flight} land={land} finish={finish} />
      ))}
    </div>
  );
}
