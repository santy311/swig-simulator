import { useDroppable } from "@dnd-kit/core";
import type { FormEvent } from "react";
import { type AppId, isFixed } from "../app/examples.ts";
import { changeDraft, saveDraft, withNewcomer } from "../app/roles.ts";
import { type OpenWallet, type RoleDraft, useSimulator } from "../app/store.ts";
import { controlOf } from "../app/story.ts";
import { describeSlots } from "../chain/duration.ts";
import { HabitSentence } from "./Habit.tsx";
import { Popup } from "./Popup.tsx";
import { Rights } from "./Rights.tsx";
import { KeyChoice, Rules } from "./Rules.tsx";
import { Signer } from "./Signer.tsx";
import { AppTile } from "./Tile.tsx";

function setSigning(isSigning: boolean): void {
  useSimulator.setState({ isSigning });
}

interface RequestProps {
  readonly wallet: OpenWallet;
  readonly draft: RoleDraft;
}

/** Take it or leave it. */
function FixedRequest({ wallet, draft }: RequestProps) {
  const { key, permissions, sessionSlots } = draft;
  return (
    <Rights
      saved={wallet.saved}
      permissions={permissions.map(({ permission }) => permission)}
      keyKind={key.kind}
      session={sessionSlots === null ? "" : `, in sessions of up to ${describeSlots(sessionSlots)}`}
    />
  );
}

function OwnRequest({ wallet, draft }: RequestProps) {
  return (
    <>
      <h3>What it may do</h3>
      <Rules wallet={wallet} card={draft.id} rows={draft.permissions} onChain={null} slot={0n} />
      <h3>What it will try</h3>
      <HabitSentence
        wallet={wallet}
        habit={draft}
        onForm={(patch) => changeDraft(draft.id, { form: { ...draft.form, ...patch } })}
        onEvery={(every) => changeDraft(draft.id, { every })}
      />
      <KeyChoice draft={draft} />
    </>
  );
}

interface RoleRequestProps extends RequestProps {
  readonly app: AppId;
  readonly onClose: () => void;
}

/**
 * An app asks for a role, or for a change to the one it has. Only what your own app asks for can be
 * changed before saying yes.
 */
export function RoleRequest({ wallet, draft, app, onClose }: RoleRequestProps) {
  const isAsIs = isFixed(app);
  const { setNodeRef, isOver } = useDroppable({
    id: "page",
    data: { card: draft.id },
    disabled: isAsIs,
  });
  const isSigning = useSimulator((state) => state.isSigning);
  const isOwnerSigning = useSimulator((state) => state.managerId === 0);
  const asking = withNewcomer(wallet, draft);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSigning(true);
  };
  const approve = async () => {
    await saveDraft(draft.id);
    setSigning(false);
    // Still there when the chain refused it.
    if (useSimulator.getState().drafts.every(({ id }) => id !== draft.id)) onClose();
  };
  const close = () => {
    if (!isSigning) onClose();
  };
  const wish = draft.roleId === null ? "wants a role" : "wants a change";
  return (
    <Popup label={`${draft.name} ${wish}`} onClose={close} isWide={!isAsIs}>
      <form
        ref={setNodeRef}
        className="role-card"
        data-editable={!isAsIs}
        data-over={isOver}
        onSubmit={submit}
      >
        <header>
          <AppTile id={app} roleId={null} {...(isSigning ? { onSigned: approve } : {})} />
          <h2>
            {isAsIs ? (
              draft.name
            ) : (
              <input
                className="blank"
                aria-label="Name"
                value={draft.name}
                onChange={(event) => changeDraft(draft.id, { name: event.target.value })}
              />
            )}{" "}
            {wish}
          </h2>
        </header>
        <fieldset disabled={isSigning}>
          {isAsIs ? (
            <FixedRequest wallet={asking} draft={draft} />
          ) : (
            <OwnRequest wallet={asking} draft={draft} />
          )}
          {draft.refusal !== null && (
            <p className="refusal" role="alert">
              {draft.refusal}
            </p>
          )}
          <div className="step-buttons">
            <button
              type="submit"
              className="button primary"
              disabled={draft.permissions.length === 0}
            >
              {isSigning
                ? "Signing…"
                : isOwnerSigning
                  ? `Approve with ${controlOf(wallet.saved.control).yours}`
                  : "Approve"}
            </button>
            <button type="button" className="button plain" onClick={close}>
              Not now
            </button>
            <Signer wallet={wallet} />
          </div>
        </fieldset>
      </form>
    </Popup>
  );
}
