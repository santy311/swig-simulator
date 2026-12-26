import { useState } from "react";
import { APPS, type AppExample } from "../app/examples.ts";
import { openApp } from "../app/roles.ts";
import type { SavedWallet } from "../app/saved.ts";
import { SITES } from "../app/sites.ts";
import { useSimulator } from "../app/store.ts";
import { useOpening } from "./opening.ts";
import { GlidingAppTile } from "./Tile.tsx";

function AppRow({ app }: { readonly app: AppExample }) {
  const isOpen = useSimulator((state) => state.page === app.id);
  const opening = useOpening(isOpen, () => openApp(app.id));
  return (
    <li>
      <button type="button" className="row" aria-current={isOpen ? "page" : undefined} {...opening}>
        <GlidingAppTile id={app.id} roleId={null} />
        <strong>{SITES[app.id].brand}</strong>
        <span className="soft">{app.about}</span>
      </button>
    </li>
  );
}

/** The examples can join once. Your own app can join as often as you like. */
export function Apps({ saved }: { readonly saved: SavedWallet }) {
  const [hasMore, setHasMore] = useState(false);
  const taken = new Set(saved.roles.map((role) => role.app));
  const free = APPS.filter((app) => app.id === "own" || !taken.has(app.id));
  const first = free.filter((app) => app.isFirst);
  return (
    <nav className="apps" aria-label="Apps that support Swig">
      <h2>Apps that support Swig</h2>
      <ul>
        {(hasMore ? free : first).map((app) => (
          <AppRow key={app.id} app={app} />
        ))}
      </ul>
      {first.length < free.length && (
        <button type="button" className="link small" onClick={() => setHasMore(!hasMore)}>
          {hasMore ? "Fewer apps" : "More apps"}
        </button>
      )}
    </nav>
  );
}
