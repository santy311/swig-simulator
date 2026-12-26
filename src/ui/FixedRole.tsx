import { CircleX } from "lucide-react";
import { useMemo } from "react";
import { compose, nextForm } from "../app/composer.ts";
import type { AppId } from "../app/examples.ts";
import { skipAhead, slideTo, tryNow } from "../app/guide.ts";
import { shortRefusal } from "../app/narration.ts";
import { removeRole } from "../app/roles.ts";
import type { SavedRole } from "../app/saved.ts";
import { capitalize, describeAction } from "../app/sentences.ts";
import { type OpenWallet, type RoleDraft, useSimulator } from "../app/store.ts";
import { describeSlots } from "../chain/duration.ts";
import { usePreview } from "./Habit.tsx";
import type { Shown } from "./Member.tsx";
import { Popup } from "./Popup.tsx";
import { Rights } from "./Rights.tsx";
import { sessionText } from "./Rules.tsx";
import { AppTile } from "./Tile.tsx";

interface DoItProps {
  readonly wallet: OpenWallet;
  readonly role: SavedRole;
  /** The slider went back. The chain cannot. */
  readonly isPast: boolean;
  /** Another amount was picked, but not approved yet. */
  readonly change: RoleDraft | undefined;
  readonly onChange: () => void;
  readonly onLook: () => void;
}

/** The one thing an example does, as a button on its page. Says why when the program refuses it. */
export function DoIt({ wallet, role, isPast, change, onChange, onLook }: DoItProps) {
  const isBusy = useSimulator((state) => state.busy !== null);
  const { saved, view } = wallet;
  const composed = useMemo(
    () => compose(saved, view, role.id, nextForm(role, view)),
    [saved, view, role],
  );
  const answer = usePreview(wallet, role.id, composed);
  const refused = answer?.kind === "refused" ? answer.explanation : null;
  const wait = refused?.wait ?? null;
  return (
    <>
      <div className="step-buttons">
        {change !== undefined ? (
          <button
            type="button"
            className="button primary"
            disabled={isBusy || isPast}
            onClick={onChange}
          >
            Change role
          </button>
        ) : (
          <button
            type="button"
            className="button primary"
            disabled={composed.kind === "incomplete" || isBusy || isPast}
            onClick={() => tryNow(role.id)}
          >
            {composed.kind === "ready"
              ? capitalize(describeAction(wallet, role.id, composed.action))
              : "Try it"}
          </button>
        )}
        <button type="button" className="button" onClick={onLook}>
          See role
        </button>
      </div>
      <p className="verdict" aria-live="polite">
        {isPast ? (
          <button
            type="button"
            className="link"
            onClick={() => slideTo(view.slot - saved.start.slot)}
          >
            Back to now
          </button>
        ) : change !== undefined ? null : composed.kind === "incomplete" ? (
          composed.hint
        ) : (
          refused !== null && (
            <span data-kind="refused" title={refused.reason}>
              <CircleX size={16} aria-hidden /> Refused now{shortRefusal(refused)}{" "}
              {wait !== null && (
                <button type="button" className="link" onClick={() => skipAhead(wait)}>
                  Skip {describeSlots(wait)}
                </button>
              )}
            </span>
          )
        )}
      </p>
    </>
  );
}

interface FixedRoleProps {
  readonly wallet: OpenWallet;
  readonly role: SavedRole;
  readonly app: AppId;
  readonly shown: Shown;
  readonly onClose: () => void;
}

/** The role of an example, to look at or to take away. */
export function FixedRole({ wallet, role, app, shown, onClose }: FixedRoleProps) {
  const isBusy = useSimulator((state) => state.busy !== null);
  const { view, slot } = shown;
  const onChain = view.roles.find((entry) => entry.id === role.id) ?? null;
  const title = `${role.name}'s role`;
  return (
    <Popup label={title} onClose={onClose}>
      <div className="role-card">
        <header>
          <AppTile id={app} roleId={role.id} />
          <h2>{title}</h2>
        </header>
        <Rights
          saved={wallet.saved}
          permissions={onChain?.permissions.map(({ permission }) => permission) ?? []}
          keyKind={role.key.kind}
          session={onChain === null ? "" : sessionText(onChain, slot)}
        />
        <div className="step-buttons">
          <button type="button" className="button" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="button plain"
            disabled={isBusy}
            onClick={() => removeRole(role.id)}
          >
            Remove role
          </button>
        </div>
      </div>
    </Popup>
  );
}
