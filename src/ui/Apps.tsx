import { ChevronDown, ChevronUp } from "lucide-react";
import { useState } from "react";
import { APPS, type AppExample } from "../app/examples.ts";
import { openApp } from "../app/roles.ts";
import type { SavedWallet } from "../app/saved.ts";
import { useSimulator } from "../app/store.ts";
import { controlOf } from "../app/story.ts";
import { useOpening } from "./opening.ts";
import { GlidingAppTile } from "./Tile.tsx";

function AppRow({ app }: { readonly app: AppExample }) {
  const isOpen = useSimulator((state) => state.page === app.id);
  const opening = useOpening(isOpen, () => openApp(app.id));
  return (
    <li>
      <button type="button" className="row" aria-current={isOpen ? "page" : undefined} {...opening}>
        <GlidingAppTile id={app.id} roleId={null} />
        <strong>{app.id === "own" ? "Your own app" : app.name}</strong>
        <span className="soft">{app.about}</span>
      </button>
    </li>
  );
}

/** The examples can join once. Your own app can join as often as you like. */
export function Apps({ saved }: { readonly saved: SavedWallet }) {
  const [hasMore, setHasMore] = useState(false);
  const taken = new Set(saved.roles.map((role) => role.app));
  // Swig cannot put a new key in the place of a program.
  const hasKey = controlOf(saved.control).keyKind !== "program";
  const free = APPS.filter(
    ({ id }) => id === "own" || (!taken.has(id) && (hasKey || id !== "recovery")),
  );
  const first = free.filter((app) => app.isFirst);
  const Chevron = hasMore ? ChevronUp : ChevronDown;
  return (
    <nav className="apps" aria-label="Apps you can add">
      <h2>Apps you can add</h2>
      <ul className="rows">
        {(hasMore ? free : first).map((app) => (
          <AppRow key={app.id} app={app} />
        ))}
      </ul>
      {first.length < free.length && (
        <button type="button" className="more" onClick={() => setHasMore(!hasMore)}>
          <Chevron size={16} aria-hidden />
          {hasMore ? "Fewer apps" : "More apps"}
        </button>
      )}
    </nav>
  );
}
