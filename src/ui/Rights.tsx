import { Check, X } from "lucide-react";
import { keyInfoOf } from "../app/catalog.ts";
import type { SavedWallet } from "../app/saved.ts";
import { describeRight } from "../app/sentences.ts";
import type { KeyKind } from "../swig/keys.ts";
import type { Permission } from "../swig/permissions.ts";

interface RightsProps {
  readonly saved: SavedWallet;
  readonly permissions: readonly Permission[];
  readonly keyKind: KeyKind;
  /** About its sessions, after the key it signs with. */
  readonly session: string;
}

/** All there is to know about a role that cannot be changed. */
export function Rights({ saved, permissions, keyKind, session }: RightsProps) {
  return (
    <>
      <ul className="rights" aria-label="What it may do">
        {permissions.map((permission) => (
          <li key={permission.kind}>
            <Check size={16} aria-hidden />
            {describeRight(saved, permission)}
          </li>
        ))}
        <li className="soft">
          <X size={16} aria-hidden />
          Nothing else
        </li>
      </ul>
      <p className="soft small">
        Signs with {keyInfoOf(keyKind).title}
        {session}
      </p>
    </>
  );
}
