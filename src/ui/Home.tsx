import {
  DndContext,
  type DragEndEvent,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { useDeferredValue, useEffect, useMemo, useRef, useState, ViewTransition } from "react";
import { CATALOG, type PermissionInfo } from "../app/catalog.ts";
import { APPS } from "../app/examples.ts";
import { addPermission, openRole } from "../app/roles.ts";
import { SITES } from "../app/sites.ts";
import { type OpenWallet, useSimulator } from "../app/store.ts";
import { shownSlot, viewAt, viewBefore } from "../app/story.ts";
import { Apps } from "./Apps.tsx";
import { Browser, EmptyPage, NewAppPage, RolePage } from "./Browser.tsx";
import { FlyingMoney } from "./FlyingMoney.tsx";
import { useFlights } from "./flights.ts";
import { STACKED } from "./opening.ts";
import { swigColors } from "./roleColor.ts";
import { Timeline } from "./Timeline.tsx";
import { Transactions } from "./Transactions.tsx";
import { Treasury } from "./Treasury.tsx";

/** The whole simulator: the swig and the apps on the left, and one web page with time below it. */
export function Home({ wallet }: { readonly wallet: OpenWallet }) {
  const moment = useSimulator((state) => state.moment);
  const page = useDeferredValue(useSimulator((state) => state.page));
  const [dragged, setDragged] = useState<PermissionInfo | null>(null);
  // Permissions are also buttons: only a real drag, not a click, picks one up.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const { saved } = wallet;
  const slot = shownSlot(saved.start.slot, moment, wallet.view.slot);
  const visible = useMemo(
    () => saved.receipts.filter((receipt) => receipt.slot <= slot),
    [saved.receipts, slot],
  );
  const { flights, land, finish } = useFlights(visible, saved.start.slot);
  const view = useMemo(() => viewAt(wallet, slot), [wallet, slot]);
  // Nothing is told before it is seen: a try counts once its money has arrived.
  const waiting = flights.filter((flight) => !flight.hasLanded).map((flight) => flight.use);
  const landed = visible.filter((receipt) => !waiting.includes(receipt));
  const [first] = waiting.toSorted((left, right) => left.id - right.id);
  const shown = {
    slot,
    view: first === undefined ? view : viewBefore(wallet, first.id),
    flights,
    isPast: slot < wallet.view.slot,
  };

  const browser = useRef<HTMLElement>(null);
  const opened = useRef(page);
  useEffect(() => {
    // A reload opens a page too, but nobody asked to see it.
    if (page === opened.current) return;
    opened.current = page;
    if (page === null || !matchMedia(STACKED).matches) return;
    browser.current?.scrollIntoView({ behavior: "smooth" });
  }, [page]);

  const drop = ({ over }: DragEndEvent) => {
    setDragged(null);
    const card: unknown = over?.data.current?.card;
    if (dragged === null || typeof card !== "string") return;
    addPermission(card, dragged.kind);
    // On a request there is no role yet to open.
    if (saved.roles.some((entry) => String(entry.id) === card)) openRole(Number(card));
  };

  const role = saved.roles.find((entry) => String(entry.id) === page);
  const newApp = APPS.find((entry) => entry.id === page)?.id ?? null;
  const app = role?.app ?? newApp;
  // Time is about everyone in the swig, so it also goes on while the page is of another app.
  const hasTime = saved.roles.length > 1 || role !== undefined;
  const address = app !== null ? SITES[app].domain : role === undefined ? null : "Your swig";
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={({ active }) =>
        setDragged(CATALOG.find((info) => info.kind === active.id) ?? null)
      }
      onDragEnd={drop}
      onDragCancel={() => setDragged(null)}
    >
      <main className="home" data-dragging={dragged !== null} style={swigColors(saved.roles)}>
        <div className="side">
          <Treasury wallet={wallet} view={view} shown={shown} />
          <Apps saved={saved} />
        </div>
        <div className="stage">
          <Browser ref={browser} address={address}>
            <ViewTransition key={page ?? "empty"} default="none" enter="page" exit="page">
              {role !== undefined ? (
                <RolePage wallet={wallet} role={role} shown={shown} receipts={landed} />
              ) : newApp !== null ? (
                <NewAppPage wallet={wallet} app={newApp} />
              ) : (
                <EmptyPage />
              )}
            </ViewTransition>
          </Browser>
          {hasTime && <Timeline wallet={wallet} receipts={landed} slot={slot} />}
          {hasTime && <Transactions saved={saved} receipts={landed} />}
        </div>
        <FlyingMoney flights={flights} land={land} finish={finish} />
      </main>
      <DragOverlay dropAnimation={null}>
        {dragged !== null && <span className="chip lifted">{dragged.title}</span>}
      </DragOverlay>
    </DndContext>
  );
}
