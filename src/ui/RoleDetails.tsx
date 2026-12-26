import { useDroppable } from "@dnd-kit/core";
import { keyInfoOf } from "../app/catalog.ts";
import { discardDraft, removeRole, saveDraft, savedRows } from "../app/roles.ts";
import type { SavedRole } from "../app/saved.ts";
import { type OpenWallet, useSimulator } from "../app/store.ts";
import { TryIt } from "./Habit.tsx";
import { OWNER, type Shown } from "./Member.tsx";
import { Rules, sessionText } from "./Rules.tsx";
import { Signer } from "./Signer.tsx";

interface RoleDetailsProps {
  readonly wallet: OpenWallet;
  readonly role: SavedRole;
  readonly shown: Shown;
}

/** What you or your own app may do and try. All of it can be changed. */
export function RoleDetails({ wallet, role, shown }: RoleDetailsProps) {
  const card = String(role.id);
  const isBusy = useSimulator((state) => state.busy !== null);
  const draft = useSimulator((state) => state.drafts.find((entry) => entry.roleId === role.id));
  const { setNodeRef, isOver } = useDroppable({ id: "page", data: { card } });
  // Changes start from what the chain has now, wherever the slider is.
  const { view, slot } =
    draft === undefined ? shown : { view: wallet.view, slot: wallet.view.slot };
  const onChain = view.roles.find((entry) => entry.id === role.id) ?? null;
  const rows = draft?.permissions ?? (onChain === null ? [] : savedRows(onChain));
  const isOwner = role.id === OWNER;
  return (
    <section
      ref={setNodeRef}
      className="role-card"
      data-editable
      data-over={isOver}
      aria-label="Its role"
    >
      <h3>{isOwner ? "What you may do" : "What it may do"}</h3>
      <Rules wallet={wallet} card={card} rows={rows} onChain={onChain} slot={slot} />
      {draft === undefined ? (
        <>
          <h3>{isOwner ? "What you try" : "What it tries"}</h3>
          <TryIt wallet={wallet} role={role} isPast={shown.isPast} />
          <p className="soft small">
            Signs with {keyInfoOf(role.key.kind).title}
            {onChain === null ? "" : sessionText(onChain, slot)}.{" "}
            {!isOwner && (
              <button
                type="button"
                className="link"
                disabled={isBusy}
                onClick={() => removeRole(role.id)}
              >
                Remove {role.name}
              </button>
            )}
          </p>
        </>
      ) : (
        <>
          {draft.refusal !== null && (
            <p className="refusal" role="alert">
              {draft.refusal}
            </p>
          )}
          <div className="step-buttons">
            <button
              type="button"
              className="button primary"
              title="Saving starts its limits from zero"
              disabled={isBusy || draft.permissions.length === 0}
              onClick={() => saveDraft(draft.id)}
            >
              Save
            </button>
            <button type="button" className="button plain" onClick={() => discardDraft(draft.id)}>
              Discard
            </button>
            <Signer wallet={wallet} />
          </div>
        </>
      )}
    </section>
  );
}
