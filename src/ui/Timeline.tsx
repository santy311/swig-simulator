import { Pause, Play, RotateCcw, X } from "lucide-react";
import { type CSSProperties, useEffect, useState } from "react";
import { playAgain, slideTo } from "../app/guide.ts";
import { narrate } from "../app/narration.ts";
import type { Receipt } from "../app/receipts.ts";
import type { SavedRole } from "../app/saved.ts";
import { type OpenWallet, useSimulator } from "../app/store.ts";
import {
  END,
  isRefill,
  LAST_WEEK,
  momentOfWeek,
  type Scene,
  scenesAfter,
  triesPerWeek,
  WEEKS_PER_MONTH,
  weekOf,
  weekOfReceipt,
  weeksOf,
} from "../app/story.ts";
import { roleColor } from "./roleColor.ts";
import { RoleIcon } from "./Tile.tsx";

const MONTHS = [1, 2, 3];

/** Time to see the money arrive, and to read the last line before the next week starts. */
const NEXT_TURN_MS = 900;
const NEXT_WEEK_MS = 1_700;

function holdOf(scene: Scene, next: Scene): number {
  const isSameWeek =
    scene.kind === "turn" && next.kind === "turn" && weekOf(scene.moment) === weekOf(next.moment);
  return isSameWeek ? NEXT_TURN_MS : NEXT_WEEK_MS;
}

/** Plays the scenes that are left, one after another, until it is stopped. */
function usePlaying(wallet: OpenWallet) {
  const [isPlaying, setPlaying] = useState(false);
  useEffect(() => {
    if (!isPlaying) return;
    let timer = 0;
    let isStopped = false;
    const play = async ([scene, ...rest]: readonly Scene[]) => {
      if (scene !== undefined) await slideTo(scene.moment);
      if (isStopped) return;
      const [next] = rest;
      if (scene === undefined || next === undefined || useSimulator.getState().problem !== null) {
        setPlaying(false);
        return;
      }
      timer = window.setTimeout(() => play(rest), holdOf(scene, next));
    };
    // The script is fixed when it starts: it only depends on who was let in, not on what happens.
    const { stage, moment } = useSimulator.getState();
    if (stage.kind === "open") play(scenesAfter(stage.wallet, moment));
    return () => {
      isStopped = true;
      clearTimeout(timer);
    };
  }, [isPlaying]);
  // Somebody who joins, leaves or stops trying changes the script. Joining also needs the chain.
  const cast = wallet.saved.roles.map((role) => `${role.id} ${role.every}`).join();
  const isSigning = useSimulator((state) => state.isSigning);
  useEffect(() => setPlaying(false), [cast, isSigning]);
  return { isPlaying, setPlaying };
}

interface HistoryRowProps {
  readonly wallet: OpenWallet;
  readonly role: SavedRole;
  readonly receipts: readonly Receipt[];
}

/** One role's three months, with a bar for each try. A filled one went through, a cross did not. */
function HistoryRow({ wallet, role, receipts }: HistoryRowProps) {
  const { saved } = wallet;
  const own = receipts.filter((receipt) => receipt.roleId === role.id);
  return (
    <div className="history-row" style={roleColor(role.id)}>
      <span title={role.name}>
        <RoleIcon app={role.app} control={saved.control} />
      </span>
      <ol className="weeks" data-every={role.every} aria-label={role.name}>
        {weeksOf(role).map((week) => {
          const tried = own.filter((use) => weekOfReceipt(saved, use) === week).toReversed();
          // What was tried by hand came after it.
          const kinds = Array.from(
            { length: triesPerWeek(role) },
            (_, index) => tried[index]?.outcome.kind ?? "later",
          );
          return (
            <li key={week}>
              {kinds.map((kind, index) =>
                kind === "refused" && kinds.length === 1 ? (
                  <X key="refused" size={13} strokeWidth={3} aria-hidden />
                ) : (
                  <i key={index} data-kind={kind} />
                ),
              )}
              <span className="visually-hidden">
                Week {week}: {kinds.join(", ").replaceAll("later", "not yet")}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

interface TimelineProps {
  readonly wallet: OpenWallet;
  /** What the screen has already shown, newest first. */
  readonly receipts: readonly Receipt[];
  readonly slot: bigint;
}

export function Timeline({ wallet, receipts, slot }: TimelineProps) {
  const moment = useSimulator((state) => state.moment);
  const { isPlaying, setPlaying } = usePlaying(wallet);
  const { title, lines } = narrate(wallet, receipts, slot);
  const regulars = wallet.saved.roles.filter((role) => weeksOf(role).length > 0);
  const isOver = moment >= END;
  const week = weekOf(moment);
  const month = Math.floor(Math.max(0, week - 1) / WEEKS_PER_MONTH) + 1;
  const isQuiet = week > 0 && !isOver && !isRefill(moment) && lines.length === 0;
  // Somebody who tries every day can be both allowed and refused in one week.
  const mostLines = regulars.length + regulars.filter((role) => role.every === "day").length;
  const isAnyonesWeek = regulars.some((role) => weeksOf(role).includes(week));

  const toggle = async () => {
    if (isOver) await playAgain();
    setPlaying(!isPlaying);
  };
  const { label, Icon } = isPlaying
    ? { label: "Pause", Icon: Pause }
    : isOver
      ? { label: "Play again", Icon: RotateCcw }
      : { label: "Play", Icon: Play };
  return (
    <section
      className="timeline"
      aria-label="Three months"
      style={{ "--lines": mostLines, "--at": week / LAST_WEEK } as CSSProperties}
    >
      <div className="now">
        <button type="button" className="play" aria-label={label} title={label} onClick={toggle}>
          <Icon size={18} fill={isOver ? "none" : "currentColor"} aria-hidden />
        </button>
        <div aria-live="polite">
          <h2 key={title}>{title}</h2>
          {week === 0 && lines.length === 0 && (
            <p className="soft">
              {regulars.length === 0
                ? "Nobody does anything by themselves yet. Open somebody in your swig to change that."
                : "Press play, or move the slider, to see three months go by."}
            </p>
          )}
          {isQuiet && !isAnyonesWeek && <p className="soft">Nothing happens this week.</p>}
          {isRefill(moment) && lines.length === 0 && (
            <p className="soft">No limit is full again yet.</p>
          )}
          <ul>
            {lines.map((line) => (
              <li key={line.id} style={roleColor(line.roleId)}>
                {line.text}
                {line.refusal !== null && (
                  <>
                    {" "}
                    <strong>Refused</strong>
                    {line.refusal}
                  </>
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="history">
        <div className="months" aria-hidden>
          {MONTHS.map((number) => (
            <span key={number} data-now={number === month}>
              Month {number}
            </span>
          ))}
        </div>
        {regulars.map((role) => (
          <HistoryRow key={role.id} wallet={wallet} role={role} receipts={receipts} />
        ))}
        <div className="slide">
          <input
            type="range"
            min={0}
            max={LAST_WEEK}
            value={week}
            aria-label="Week"
            aria-valuetext={week === 0 ? "Start" : `Week ${week}, month ${month}`}
            onChange={(event) => {
              setPlaying(false);
              slideTo(momentOfWeek(wallet.saved, Number(event.target.value)));
            }}
          />
          <i className="slide-line" />
          <i className="slide-thumb" />
        </div>
      </div>
    </section>
  );
}
