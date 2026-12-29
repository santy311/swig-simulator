import { numberIn } from "../app/limits.ts";
import { OWNER } from "../app/names.ts";
import { describeRights } from "../app/narration.ts";
import { openRole } from "../app/roles.ts";
import type { SavedRole } from "../app/saved.ts";
import { useSimulator } from "../app/store.ts";
import { mainLimitOf, type Shown } from "../app/story.ts";
import { useOpening } from "./opening.ts";
import { GlidingAppTile, GlidingControlTile } from "./Tile.tsx";

interface MemberProps {
  readonly shown: Shown;
  readonly role: SavedRole;
}

/** One role of the swig: who it is, what they may do, and what is left of it. */
export function Member({ shown, role }: MemberProps) {
  const isOpen = useSimulator((state) => state.page === String(role.id));
  const opening = useOpening(isOpen, () => openRole(role.id));
  const { saved, slot } = shown;
  const { allowance } = mainLimitOf(shown, role, slot);
  return (
    <li>
      <button type="button" className="row" aria-current={isOpen ? "page" : undefined} {...opening}>
        {role.app === null ? (
          <GlidingControlTile id={saved.control} />
        ) : (
          <GlidingAppTile id={role.app} roleId={role.id} />
        )}
        <strong>{role.id === OWNER ? "You" : role.name}</strong>
        <span className="soft">{describeRights(shown, role)}</span>
        {allowance !== null && (
          <span className="row-end">
            <strong>{numberIn(allowance, allowance.left)}</strong> left
          </span>
        )}
      </button>
    </li>
  );
}
