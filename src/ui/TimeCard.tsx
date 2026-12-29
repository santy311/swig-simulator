import { Check, Minus, Pause, Play, RotateCcw, X } from "lucide-react";
import type { CSSProperties } from "react";
import { decimalsOf, formatAmount, formatAsset } from "../app/format.ts";
import { pause, play, slideTo } from "../app/guide.ts";
import { type Allowance, describeLimit } from "../app/limits.ts";
import { OWNER } from "../app/names.ts";
import { describeTime, times } from "../app/narration.ts";
import { openApp, openRole } from "../app/roles.ts";
import type { SavedRole } from "../app/saved.ts";
import { useSimulator } from "../app/store.ts";
import {
  dayOf,
  END,
  LAST_WEEK,
  mainLimitOf,
  momentOfStop,
  type Shown,
  stopOf,
  stopsPerWeek,
  WEEKS_PER_MONTH,
  weekOf,
} from "../app/story.ts";
import { regularsOf, type Usage, usageOf } from "../app/usage.ts";
import { SLOTS_PER_UNIT } from "../chain/duration.ts";
import { usePlaying } from "./playing.ts";
import { appColor } from "./roleColor.ts";
import { RoleIcon } from "./Tile.tsx";

const WEEKS = Array.from({ length: LAST_WEEK }, (_, index) => index + 1);
const MONTHS = [1, 2, 3] as const;

/** How many weeks one limit has to last. */
function weeksOf(allowance: Allowance | null): number {
  if (allowance === null) return 1;
  if (allowance.window === null) return LAST_WEEK;
  const weeks = Math.floor(Number(allowance.window) / Number(SLOTS_PER_UNIT.weeks));
  return Math.min(Math.max(weeks, 1), LAST_WEEK);
}

/** What one role did in one week: what it got, and a red cross when it was refused something. */
function Week({ usage }: { readonly usage: Usage }) {
  const { given, allowed, refused, skipped } = usage;
  return (
    <span className="week" data-used={allowed > 0}>
      {given !== null && (
        <span className="week-amount">
          <Check size={14} />
          <span>{formatAmount(given.amount, decimalsOf(given.token))}</span>
        </span>
      )}
      {given === null && allowed > 0 && <Check size={14} />}
      {refused > 0 && <X size={14} strokeWidth={3} className="refused" />}
      {skipped > 0 && allowed + refused === 0 && <Minus size={14} />}
    </span>
  );
}

/** Null until something was allowed. */
function describeTotal({ given, allowed }: Usage): string | null {
  if (given !== null) return formatAsset(given.amount, given.token);
  return allowed === 0 ? null : `Done ${times(allowed)}`;
}

/** "25 USDC refused", or how many times when that was not about money. */
function describeRefused({ denied, refused }: Usage): string {
  if (denied === null) return `Refused ${times(refused)}`;
  return `${formatAsset(denied.amount, denied.token)} refused`;
}

interface RoleWeeksProps {
  readonly shown: Shown;
  readonly role: SavedRole;
  /** The rest of the screen is about this one. */
  readonly isOpen: boolean;
}

/** Twelve weeks of one role. The weeks that share a limit are one box. */
function RoleWeeks({ shown, role, isOpen }: RoleWeeksProps) {
  const { id, app, name } = role;
  const { weeks, total } = usageOf(shown, id);
  const sum = describeTotal(total);
  const { allowance } = mainLimitOf(shown, role, shown.slot);
  const size = weeksOf(allowance);
  const starts = WEEKS.filter((week) => (week - 1) % size === 0);
  // An app that manages roles can take somebody out while time goes on. Then only its page is left.
  const isIn = shown.saved.roles.some((entry) => entry.id === id);
  const open = () => (isIn || app === null ? openRole(id) : openApp(app));
  return (
    <li style={appColor(app, id)}>
      <button type="button" className="time-role" aria-current={isOpen} onClick={open}>
        <RoleIcon app={app} control={shown.saved.control} />
        <span>
          <strong>{id === OWNER ? "You" : name}</strong>
          {allowance !== null && <small>{describeLimit(allowance)}</small>}
        </span>
      </button>
      <div className="weeks" data-every={role.every} aria-hidden>
        {starts.map((start) => (
          <span key={start} style={{ gridColumn: `span ${Math.min(size, LAST_WEEK - start + 1)}` }}>
            {weeks.slice(start - 1, start - 1 + size).map((usage, index) => (
              <Week key={start + index} usage={usage} />
            ))}
          </span>
        ))}
      </div>
      <p className="time-total">
        {sum === null ? <span className="soft">Nothing yet</span> : <strong>{sum}</strong>}
        {total.refused > 0 && (
          <span className="refused">
            <X size={12} strokeWidth={3} aria-hidden />
            {describeRefused(total)}
          </span>
        )}
      </p>
    </li>
  );
}

interface PlayButtonProps {
  readonly isMain: boolean;
  readonly isStart: boolean;
  readonly isOver: boolean;
  /** Nobody comes by themselves any more. */
  readonly isIdle: boolean;
}

function PlayButton({ isMain, isStart, isOver, isIdle }: PlayButtonProps) {
  const isPlaying = useSimulator((state) => state.isPlaying);
  const Icon = isPlaying ? Pause : isOver ? RotateCcw : Play;
  const next = isStart ? "Play 3 months" : isOver ? "Play again" : "Play";
  return (
    <button
      type="button"
      className={isMain && !isPlaying ? "button primary play" : "button play"}
      disabled={isIdle && !isPlaying}
      onClick={isPlaying ? pause : play}
    >
      <Icon size={16} aria-hidden />
      {isPlaying ? "Pause" : next}
    </button>
  );
}

/** Where a stop is on the line: above its own week or day, or at one of the ends. */
function placeOf(stop: number, count: number, isBetweenWeeks: boolean): number {
  if (stop === 0 || stop === count || isBetweenWeeks) return stop / count;
  return (stop - 0.5) / count;
}

/** Three months: play them, or go to any week, and see what everybody took. */
export function TimeCard({ shown }: { readonly shown: Shown }) {
  usePlaying();
  const moment = useSimulator((state) => state.moment);
  const page = useSimulator((state) => state.page);
  const isPlaying = useSimulator((state) => state.isPlaying);
  const { saved, slot } = shown;
  const count = LAST_WEEK * stopsPerWeek(saved);
  const stop = stopOf(saved, moment);
  const now = weekOf(moment);
  const regulars = regularsOf(shown);
  const isRoleOpen = regulars.some((role) => role.every !== null && String(role.id) === page);
  // After the end, the card of the open role says what is next.
  const isOver = slot - saved.start.slot >= END;
  // Empty rows say nothing.
  const hasBegun = isPlaying || moment > 0n || saved.beforePlay !== null;
  return (
    <section
      className="time"
      aria-label="Three months"
      style={
        {
          "--at": placeOf(stop, count, dayOf(moment) === null),
          "--count": count,
        } as CSSProperties
      }
    >
      <PlayButton
        isMain={isRoleOpen && !isOver}
        isStart={moment === 0n}
        isOver={isOver}
        isIdle={saved.roles.every((role) => role.every === null)}
      />
      <div className="months" aria-hidden>
        {MONTHS.map((month) => (
          <span key={month} data-now={Math.ceil(now / WEEKS_PER_MONTH) === month}>
            Month {month}
          </span>
        ))}
      </div>
      <div className="line" aria-hidden>
        <i />
      </div>
      <p className="time-week soft" aria-hidden>
        Week
      </p>
      <div className="week-numbers" aria-hidden>
        {WEEKS.map((week) => (
          <span key={week} data-now={week === now}>
            {week}
          </span>
        ))}
      </div>
      {hasBegun && (
        <>
          <p className="time-taken soft">Total</p>
          <ul>
            {regulars.map((role) => (
              <RoleWeeks
                key={role.id}
                shown={shown}
                role={role}
                isOpen={String(role.id) === page}
              />
            ))}
          </ul>
        </>
      )}
      <input
        type="range"
        aria-label="Time"
        aria-valuetext={describeTime(saved, moment)}
        min={0}
        max={count}
        value={stop}
        onChange={(event) => {
          pause();
          slideTo(momentOfStop(saved, Number(event.target.value)));
        }}
      />
    </section>
  );
}
