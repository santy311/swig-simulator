import { useEffect } from "react";
import { pause, slideTo } from "../app/guide.ts";
import { type OpenWallet, useSimulator } from "../app/store.ts";
import { newsOf, type Scene, scenesAfter, shownAt, weekOf } from "../app/story.ts";

/** Somebody else's turn, while the page of a role with turns of its own is open. */
const ELSEWHERE_MS = 200;
/** The same in the first two weeks, when it is new that others come too. */
const FIRST_ELSEWHERE_MS = 450;
const FIRST_REFUSAL_MS = 4_000;
const THEFT_MS = 3_500;

/** Payments that come every day get faster: the first week is to read, the last ones repeat it. */
function dailyHold(kind: "allowed" | "refused" | "refill", week: number): number {
  switch (kind) {
    case "allowed":
      return week === 1 ? 1_100 : week === 2 ? 700 : week <= 4 ? 450 : 300;
    case "refused":
      return week <= 4 ? 1_300 : 900;
    case "refill":
      return week === 2 ? 1_800 : week <= 4 ? 800 : 600;
  }
}

const WEEKLY_HOLD = { allowed: 1_100, refused: 1_500, refill: 1_600 } as const;

/** How long a scene stays on screen before the next one. */
function holdOf(wallet: OpenWallet, scene: Scene, page: string | null): number {
  const { saved } = wallet;
  const open = saved.roles.find((role) => String(role.id) === page && role.every !== null);
  const week = weekOf(scene.moment);
  if (open !== undefined && !scene.roleIds.includes(open.id)) {
    return week <= 2 ? FIRST_ELSEWHERE_MS : ELSEWHERE_MS;
  }
  const isDaily =
    open === undefined
      ? saved.roles.some((role) => role.every === "day" && scene.roleIds.includes(role.id))
      : open.every === "day";
  const hold = (kind: "allowed" | "refused" | "refill") =>
    isDaily ? dailyHold(kind, week) : WEEKLY_HOLD[kind];
  if (scene.kind !== "turn") return hold("refill");

  const news = newsOf(shownAt(wallet, scene.moment));
  if (news?.isTheft) return THEFT_MS;
  if (news?.outcome.kind !== "refused") return hold("allowed");
  const isFirst = !saved.receipts.some(
    ({ id, roleId, outcome }) =>
      id < news.id && roleId === news.roleId && outcome.kind === "refused",
  );
  return isFirst ? FIRST_REFUSAL_MS : hold("refused");
}

/** Goes from one scene to the next, and stays at each for as long as it takes to read. */
export function usePlaying(): void {
  const isPlaying = useSimulator((state) => state.isPlaying);
  const isIdle = useSimulator((state) => state.busy === null);
  const moment = useSimulator((state) => state.moment);
  const stage = useSimulator((state) => state.stage);
  useEffect(() => {
    if (!isPlaying || !isIdle || stage.kind !== "open") return;
    const { page, problem } = useSimulator.getState();
    const scenes = scenesAfter(stage.wallet, -1n);
    const next = scenes.find((scene) => scene.moment > moment);
    if (next === undefined || problem !== null) {
      pause();
      return;
    }
    const current = scenes.findLast((scene) => scene.moment <= moment);
    const hold = current === undefined ? 0 : holdOf(stage.wallet, current, page);
    const timer = setTimeout(() => slideTo(next.moment), hold);
    return () => clearTimeout(timer);
  }, [isPlaying, isIdle, moment, stage]);
}
