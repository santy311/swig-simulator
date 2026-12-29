import { OWNER, roleName } from "../app/names.ts";
import { hideRole } from "../app/roles.ts";
import { type OpenWallet, type RoleDraft, signerOf, useSimulator } from "../app/store.ts";
import { controlOf } from "../app/story.ts";
import { isTyped, keepFocus } from "./focus.ts";
import { Signer } from "./Signer.tsx";
import { useSigning } from "./settled.ts";

interface ApproveBarProps {
  readonly wallet: OpenWallet;
  readonly draft: RoleDraft;
}

/** The last word is yours. Signing draws a ring around the app, and then it goes to the chain. */
export function ApproveBar({ wallet, draft }: ApproveBarProps) {
  const isSigning = useSigning(draft.id);
  const managerId = signerOf(
    wallet,
    useSimulator((state) => state.managerId),
  );
  const { saved } = wallet;
  const approval =
    managerId === OWNER
      ? `Approve with your ${controlOf(saved.control).noun}`
      : `Approve as ${roleName(saved, managerId)}`;
  return (
    <>
      {draft.refusal !== null && (
        <p className="refused" role="alert">
          {draft.refusal}
        </p>
      )}
      <footer className="popup-buttons">
        <button
          type="button"
          className="button primary large"
          disabled={isSigning}
          onMouseDown={keepFocus}
          onClick={({ currentTarget }) => {
            if (isTyped(currentTarget.closest(".popup")))
              useSimulator.setState({ isSigning: true });
          }}
        >
          {isSigning ? "Signing…" : approval}
        </button>
        <button
          type="button"
          className="button plain large"
          disabled={isSigning}
          onClick={hideRole}
        >
          Not now
        </button>
        <Signer wallet={wallet} />
      </footer>
      {saved.beforePlay !== null && (
        <p className="small soft">The three months start over with this change.</p>
      )}
    </>
  );
}
