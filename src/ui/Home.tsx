import { useEffect, useMemo, useRef, ViewTransition } from "react";
import { APPS, type AppId, isFixed } from "../app/examples.ts";
import type { SavedRole } from "../app/saved.ts";
import {
  type OpenWallet,
  type RoleDraft,
  type SimulatorState,
  useSimulator,
} from "../app/store.ts";
import { hasWeeks, shownAt } from "../app/story.ts";
import { Apps } from "./Apps.tsx";
import { Builder } from "./Builder.tsx";
import { STACKED } from "./opening.ts";
import { NewAppPage, ReadyPage, RoleBanner } from "./Page.tsx";
import { Approval, RoleCard } from "./RoleCard.tsx";
import { Stage } from "./Stage.tsx";
import { TimeCard } from "./TimeCard.tsx";
import { Transactions } from "./Transactions.tsx";
import { Treasury } from "./Treasury.tsx";

interface RolePopupProps {
  readonly wallet: OpenWallet;
  /** Null while the open page is of an app without a role. */
  readonly role: SavedRole | null;
  readonly app: AppId | null;
  readonly drafts: readonly RoleDraft[];
}

/** The role of the open page: to approve it, to look at it, or to put it together. */
function RolePopup({ wallet, role, app, drafts }: RolePopupProps) {
  const draft =
    drafts.find((entry) =>
      role === null ? entry.roleId === null && entry.app === app : entry.roleId === role.id,
    ) ?? null;
  if (app === null || !isFixed(app)) return <Builder wallet={wallet} role={role} draft={draft} />;
  if (draft !== null) return <Approval wallet={wallet} draft={draft} app={app} />;
  return role === null ? null : <RoleCard wallet={wallet} role={role} app={app} />;
}

interface HomeProps {
  readonly wallet: OpenWallet;
  /** What is on screen. It follows the simulator, one whole change at a time. */
  readonly screen: SimulatorState;
}

/** The whole simulator: the swig and the apps on the left, and one app with time on the right. */
export function Home({ wallet, screen }: HomeProps) {
  const { moment } = screen;
  const { roles } = wallet.saved;
  const live = {
    drafts: useSimulator((state) => state.drafts),
    page: useSimulator((state) => state.page),
    isRoleOpen: useSimulator((state) => state.isRoleOpen),
    isSigning: useSimulator((state) => state.isSigning),
  };
  const shown = useMemo(() => shownAt(wallet, moment), [wallet, moment]);
  // The slider is there at once. What happens on the way takes the chain a moment, but whoever
  // wants to see another page, or a role, does not have to wait for that.
  const isBehind = wallet.view.slot < wallet.saved.start.slot + moment;
  const isThere = [...roles, ...APPS].some(({ id }) => String(id) === live.page);
  const page = isBehind && isThere ? live.page : screen.page;
  const isOpen = (isBehind ? live.isRoleOpen : screen.isRoleOpen) && page !== null;
  // Typing shows at once. An approved draft stays until the role it became is on screen, but one
  // that is gone without a signature was taken back.
  const drafts = isBehind && !live.isSigning ? live.drafts : [...live.drafts, ...screen.drafts];
  const role = roles.find((entry) => String(entry.id) === page) ?? null;
  const app = role === null ? (APPS.find((entry) => entry.id === page)?.id ?? null) : role.app;
  const hasTime = hasWeeks(wallet.saved);

  const right = useRef<HTMLDivElement>(null);
  const opened = useRef(page);
  useEffect(() => {
    // A reload opens a page too, but nobody asked to see it.
    if (page === opened.current) return;
    opened.current = page;
    if (page === null || !matchMedia(STACKED).matches) return;
    const isStill = matchMedia("(prefers-reduced-motion: reduce)").matches;
    right.current?.scrollIntoView({ behavior: isStill ? "auto" : "smooth" });
  }, [page]);

  const count = useRef(roles.length);
  useEffect(() => {
    if (roles.length === count.current) return;
    count.current = roles.length;
    // The button that let somebody in, or took them out, is gone. Whoever uses keys goes on here.
    const title = document.getElementById("stage-title") ?? right.current?.querySelector("h2");
    title?.focus({ preventScroll: true });
  }, [roles.length]);

  return (
    <main className="home">
      <Treasury shown={shown} />
      <Apps saved={wallet.saved} />
      <div className="right" ref={right}>
        <div className="content" data-timed={hasTime} aria-busy={isBehind} inert={isOpen}>
          <ViewTransition key={page ?? "ready"} default="none" enter="page" exit="page">
            <div className="page">
              {role !== null ? (
                <>
                  {app !== null && <RoleBanner app={app} role={role} drafts={drafts} />}
                  <Stage wallet={wallet} shown={shown} role={role} />
                </>
              ) : app !== null ? (
                <NewAppPage app={app} drafts={drafts} />
              ) : (
                <ReadyPage />
              )}
            </div>
          </ViewTransition>
          <div className="card below">
            {hasTime && <TimeCard shown={shown} />}
            <Transactions shown={shown} roleId={role?.id ?? null} />
          </div>
        </div>
        {isOpen && <RolePopup wallet={wallet} role={role} app={app} drafts={drafts} />}
      </div>
    </main>
  );
}
