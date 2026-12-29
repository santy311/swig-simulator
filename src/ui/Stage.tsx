import { ArrowRight, X } from "lucide-react";
import type { ReactNode } from "react";
import { APPS } from "../app/examples.ts";
import { decimalsOf, formatAmount } from "../app/format.ts";
import { removeRole } from "../app/guide.ts";
import { formatIn, givenBy, isUnlimited, numberIn } from "../app/limits.ts";
import { OWNER } from "../app/names.ts";
import { describePeriod, describeRefill, headlineOf } from "../app/narration.ts";
import type { Receipt } from "../app/receipts.ts";
import { openApp, showRole } from "../app/roles.ts";
import type { SavedRole } from "../app/saved.ts";
import { describeRight } from "../app/sentences.ts";
import { type OpenWallet, useSimulator } from "../app/store.ts";
import { END, type Shown } from "../app/story.ts";
import { limitPictureOf, shortTime } from "../app/usage.ts";
import { Pieces } from "./Pieces.tsx";
import { appColor } from "./roleColor.ts";
import { useBusy } from "./settled.ts";
import { AppTile, RoleIcon } from "./Tile.tsx";
import { TryByHand, TryIt } from "./TryIt.tsx";

interface RefusedProps {
  readonly shown: Shown;
  readonly role: SavedRole;
  readonly receipt: Receipt;
}

/** What was wanted, outside of what it may do. */
function Refused({ shown, role, receipt }: RefusedProps) {
  const { action, slot } = receipt;
  const wanted = action === null ? null : givenBy(action);
  return (
    <p className="refused-piece" aria-hidden>
      <span className="piece-label">
        {shortTime(role, slot - shown.saved.start.slot) ?? "Refused"}
      </span>
      <span className="piece">
        <X size={18} />
        {wanted !== null && formatAmount(wanted.amount, decimalsOf(wanted.token))}
      </span>
    </p>
  );
}

interface LimitProps {
  readonly shown: Shown;
  readonly role: SavedRole;
  /** Null when the card is about nothing that the role tried. */
  readonly receipt: Receipt | null;
  /** What to do next, at the end of the last line. */
  readonly children: ReactNode;
}

/** What is left of a role's limit, and what did not fit. */
function Limit({ shown, role, receipt, children }: LimitProps) {
  const isPlaying = useSimulator((state) => state.isPlaying);
  const { saved, view, slot } = shown;
  const picture = limitPictureOf(shown, role);
  const refused = receipt?.outcome.kind === "refused" && (
    <Refused key={receipt.id} shown={shown} role={role} receipt={receipt} />
  );
  if (picture === null) {
    const onChain = view.roles.find((entry) => entry.id === role.id);
    // What makes the payments possible is not worth a place here. The role itself lists it.
    const rights = role.permissions.filter((permission) => permission.kind !== "programCurated");
    return (
      <div className="limit">
        <p className="limit-left">
          {onChain !== undefined && isUnlimited(onChain) ? (
            <strong data-long>No limit</strong>
          ) : (
            "What it may do"
          )}
        </p>
        <ul className="rights">
          {rights.map((permission) => {
            const right = describeRight(saved, permission);
            return <li key={right}>{right}</li>;
          })}
          {rights.length === 0 && <li>Nothing yet</li>}
        </ul>
        {refused}
        <div className="limit-note">{children}</div>
      </div>
    );
  }
  const { allowance } = picture;
  const left = numberIn(allowance, allowance.left);
  return (
    <div className="limit">
      <p className="limit-left">
        <strong data-long={left.length > 4}>{left}</strong>
        <span>
          of {formatIn(allowance, allowance.limit)}
          <br />
          left{describePeriod(allowance.window)}
        </span>
      </p>
      <Pieces
        picture={picture}
        paidId={receipt?.outcome.kind === "allowed" ? receipt.id : null}
        isLive={isPlaying}
      />
      {refused}
      <div className="limit-note">
        <p>{describeRefill(saved, allowance, slot)}</p>
        {children}
      </div>
    </div>
  );
}

/** Who to let in next, once the three months are over. */
function Next({ shown }: { readonly shown: Shown }) {
  const { saved, slot } = shown;
  const taken = new Set(saved.roles.map((role) => role.app));
  const next = APPS.find((app) => app.isFirst && !taken.has(app.id));
  if (slot - saved.start.slot < END || next === undefined) return null;
  return (
    <button type="button" className="button primary" onClick={() => openApp(next.id)}>
      Next: {next.name}
      <ArrowRight size={16} aria-hidden />
    </button>
  );
}

interface StageProps {
  readonly wallet: OpenWallet;
  readonly shown: Shown;
  readonly role: SavedRole;
}

/** The open role at the moment on screen: what it wants, what your swig says, and what is left. */
export function Stage({ wallet, shown, role }: StageProps) {
  const isPlaying = useSimulator((state) => state.isPlaying);
  const isBusy = useBusy();
  const { saved, slot } = shown;
  const { time, title, text, note, receipt } = headlineOf(shown, role);
  const isOwner = role.id === OWNER;
  const isPast = slot < wallet.view.slot;
  return (
    <section
      className="stage card"
      aria-labelledby="stage-title"
      style={appColor(role.app, role.id)}
    >
      <header>
        {role.app === null ? (
          <span className="tile">
            <RoleIcon app={null} control={saved.control} />
          </span>
        ) : (
          <AppTile id={role.app} roleId={role.id} />
        )}
        <div className="stage-words">
          <h2 id="stage-title" tabIndex={-1}>
            {time !== null && <small>{time}</small>}
            <span>{title}</span> <span data-answer={receipt?.outcome.kind}>{text}</span>
          </h2>
          {note !== null && <p>{note}</p>}
        </div>
        {/* Nobody can listen to every payment while it plays, but a no is worth it. */}
        <p className="visually-hidden" role="status">
          {(!isPlaying || receipt?.outcome.kind === "refused") &&
            `${time ?? ""} ${title} ${text} ${note ?? ""}`}
        </p>
        <div className="stage-buttons">
          <button type="button" className="button" onClick={showRole}>
            See role
          </button>
          {!isOwner && (
            <button
              type="button"
              className="button"
              disabled={isBusy}
              title={
                saved.beforePlay === null
                  ? undefined
                  : "The three months start over with this change."
              }
              onClick={() => removeRole(role.id)}
            >
              <span>
                Remove<span> {role.name}</span>
              </span>
            </button>
          )}
        </div>
      </header>
      {isOwner ? (
        <TryIt wallet={wallet} role={role} isPast={isPast} />
      ) : (
        <Limit shown={shown} role={role} receipt={receipt}>
          {role.every === null ? (
            <TryByHand wallet={wallet} role={role} receipt={receipt} isPast={isPast} />
          ) : (
            <Next shown={shown} />
          )}
        </Limit>
      )}
    </section>
  );
}
