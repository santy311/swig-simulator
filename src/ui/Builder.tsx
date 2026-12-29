import {
  DndContext,
  type DragEndEvent,
  DragOverlay,
  type Modifier,
  MouseSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { ChevronDown, Plus } from "lucide-react";
import { type ReactNode, useCallback, useMemo, useRef, useState } from "react";
import { CATALOG, keyInfoOf, type PermissionGroup, type PermissionInfo } from "../app/catalog.ts";
import { compose } from "../app/composer.ts";
import { changeForm, changeHabit } from "../app/guide.ts";
import { OWNER } from "../app/names.ts";
import { askAgain, rehearse } from "../app/rehearsal.ts";
import {
  addPermission,
  applyFixes,
  approve,
  changeDraft,
  discardDraft,
  draftFrom,
  hideRole,
  withDraft,
} from "../app/roles.ts";
import type { SavedRole } from "../app/saved.ts";
import type { OpenWallet, Preview, RoleDraft } from "../app/store.ts";
import { ApproveBar } from "./ApproveBar.tsx";
import { useAnswer } from "./answer.ts";
import { TextField } from "./Fields.tsx";
import { Popup } from "./Popup.tsx";
import { Developers } from "./RoleCard.tsx";
import { KeyChoice, RULES_ID, Rules } from "./Rules.tsx";
import { appColor } from "./roleColor.ts";
import { useSigning, useTyped } from "./settled.ts";
import { AppTile, ControlTile } from "./Tile.tsx";
import { EverySelect, TrySentence } from "./TrySentence.tsx";
import { Verdict } from "./Verdict.tsx";

const TITLE_ID = "role-title";

/** Escape only puts a dragged permission back. */
const stay = () => undefined;

/** Where the mouse holds a dragged permission, from its corner. */
const GRIP = 18;

/** Keeps a dragged permission under the mouse, wherever in its row it was picked up. */
const underMouse: Modifier = ({ activatorEvent, draggingNodeRect, transform }) => {
  if (!(activatorEvent instanceof MouseEvent) || draggingNodeRect === null) return transform;
  const { left, top } = draggingNodeRect;
  return {
    ...transform,
    x: transform.x + activatorEvent.clientX - left - GRIP,
    y: transform.y + activatorEvent.clientY - top - GRIP,
  };
};
const GROUPS = [...new Set(CATALOG.map((info) => info.group))];

interface EntryProps {
  readonly info: PermissionInfo;
  readonly onAdd: () => void;
}

/** One permission of the program. Click it to add it, or drag it over. */
function Entry({ info, onAdd }: EntryProps) {
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: info.kind });
  return (
    <li>
      <button
        ref={setNodeRef}
        type="button"
        data-dragging={isDragging}
        onClick={onAdd}
        {...listeners}
      >
        <strong>{info.title}</strong>
        <span className="soft">{info.about}</span>
        <Plus size={18} aria-label="Add" />
      </button>
    </li>
  );
}

/** All of them, one group at a time. */
function Catalog({ onAdd }: { readonly onAdd: (info: PermissionInfo) => void }) {
  const [group, setGroup] = useState<PermissionGroup>("Tokens");
  return (
    <div className="catalog">
      <ul className="catalog-groups">
        {GROUPS.map((entry) => (
          <li key={entry}>
            <button type="button" aria-pressed={entry === group} onClick={() => setGroup(entry)}>
              {entry}
              <span className="soft">{CATALOG.filter((info) => info.group === entry).length}</span>
            </button>
          </li>
        ))}
      </ul>
      <ul className="catalog-entries">
        {CATALOG.filter((info) => info.group === group).map((info) => (
          <Entry key={info.kind} info={info} onAdd={() => onAdd(info)} />
        ))}
      </ul>
    </div>
  );
}

interface TryProps {
  readonly wallet: OpenWallet;
  /** The role as it would be, with what it tries. */
  readonly asked: RoleDraft;
  /** Null while it is only asking. */
  readonly role: SavedRole | null;
  /** Something about the role was changed, and waits for a yes. */
  readonly isChanged: boolean;
  readonly card: string;
}

/** What the app will do once it is in, and what your swig will say to that. Nobody approves this. */
function FirstTry({ wallet, asked, role, isChanged, card }: TryProps) {
  // Helping twice against the same refusal would add every permission twice.
  const [helped, setHelped] = useState<Preview | null>(null);
  const answer = useAnswer(
    useCallback(
      () => (role === null || isChanged ? rehearse(asked) : askAgain(role)),
      [asked, role, isChanged],
    ),
  );
  const { form, every } = asked;
  const then = withDraft(wallet, asked);
  const id = then.saved.roles.at(-1)?.id ?? OWNER;
  const composed = compose(then.saved, then.view, id, form);
  return (
    <section className="test" aria-label="Try it">
      <h3>What if it tries to</h3>
      <TrySentence
        wallet={then}
        form={form}
        onForm={(patch) =>
          role === null
            ? changeDraft(asked.id, { form: { ...form, ...patch } })
            : changeForm(role.id, patch)
        }
      >
        <span className="unbroken">
          <EverySelect
            every={every}
            onEvery={(next) =>
              role === null
                ? changeDraft(asked.id, { every: next })
                : changeHabit(role.id, { every: next })
            }
          />
          ?
        </span>
      </TrySentence>
      <Verdict answer={answer}>
        {answer?.kind === "refused" &&
          answer !== helped &&
          answer.explanation.fixes.length > 0 &&
          composed.kind === "ready" && (
            <button
              type="button"
              className="button"
              onClick={({ currentTarget }) => {
                // The button goes away. Whoever uses keys goes on at the answer.
                currentTarget.closest<HTMLElement>(".verdict")?.focus();
                setHelped(answer);
                applyFixes(card, answer.explanation.fixes, composed.action);
              }}
            >
              Allow it
            </button>
          )}
      </Verdict>
    </section>
  );
}

interface TitleProps {
  readonly role: SavedRole | null;
  readonly asked: RoleDraft;
}

function Title({ role, asked }: TitleProps) {
  if (role?.id === OWNER) return "Your role";
  if (role !== null) return `The role of ${role.name}`;
  return (
    <>
      Add{" "}
      <TextField
        label="Name of your app"
        value={asked.name}
        onChange={(name) => changeDraft(asked.id, { name })}
      />{" "}
      to your swig?
    </>
  );
}

interface BuilderProps {
  readonly wallet: OpenWallet;
  /** Null while it is only asking. */
  readonly role: SavedRole | null;
  /** Null until something about the role was changed. */
  readonly draft: RoleDraft | null;
}

/** Your own app: put any role together, and see right away what it can do. */
export function Builder({ wallet, role: shownRole, draft }: BuilderProps) {
  const role = useTyped(shownRole);
  const isSigning = useSigning(draft?.id ?? null);
  const [dragged, setDragged] = useState<PermissionInfo | null>(null);
  const [isPicking, setIsPicking] = useState(false);
  const picker = useRef<HTMLButtonElement>(null);
  // Permissions are also buttons: only a real drag, not a click, picks one up.
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 6 } }));
  const asked = useMemo(() => {
    if (role === null) return draft;
    // What a role tries can change any time. Only what it may do has to be approved.
    return { ...(draft ?? draftFrom(wallet, role.id)), form: role.form, every: role.every };
  }, [wallet, role, draft]);
  if (asked === null) return null;

  const { app, roleId } = asked;
  const card = draft?.id ?? String(roleId);
  const add = (info: PermissionInfo) => {
    addPermission(card, info.kind);
    // The list goes away. Whoever uses keys goes on at its button, right after the new rule.
    picker.current?.focus({ preventScroll: true });
    setIsPicking(false);
  };
  const drop = ({ over }: DragEndEvent) => {
    setDragged(null);
    if (over !== null && dragged !== null) add(dragged);
  };
  const signed = draft !== null && isSigning ? { onSigned: () => approve(draft.id) } : {};
  const then = withDraft(wallet, asked);
  const asRole = then.saved.roles.at(-1);
  const decision =
    draft === null ? (
      <footer className="popup-buttons">
        <button type="button" className="button primary large" onClick={hideRole}>
          Done
        </button>
      </footer>
    ) : (
      <>
        <ApproveBar wallet={wallet} draft={draft} />
        {role !== null && (
          <button type="button" className="link" onClick={() => discardDraft(draft.id)}>
            Undo the changes
          </button>
        )}
      </>
    );
  return (
    <Popup titleId={TITLE_ID} onClose={dragged === null ? hideRole : stay} isWide>
      <header style={appColor(app, roleId)}>
        {app === null ? (
          <ControlTile id={wallet.saved.control} {...signed} />
        ) : (
          <AppTile id={app} roleId={roleId} {...signed} />
        )}
        <h2 id={TITLE_ID}>
          <span>
            <Title role={role} asked={asked} />
          </span>
          <small>
            {role === null && "Put its role together. "}
            Underlined words can be changed.
          </small>
        </h2>
      </header>
      <DndContext
        sensors={sensors}
        collisionDetection={pointerWithin}
        onDragStart={({ active }) =>
          setDragged(CATALOG.find((info) => info.kind === active.id) ?? null)
        }
        onDragEnd={drop}
        onDragCancel={() => setDragged(null)}
      >
        <div className="builder">
          <section>
            <h3 id={RULES_ID} tabIndex={-1}>
              What {app === null ? "you" : "it"} may do
            </h3>
            <DropArea isDragging={dragged !== null}>
              <Rules wallet={then} card={card} rows={asked.permissions} />
            </DropArea>
            <div className="picker">
              <button
                ref={picker}
                type="button"
                className="button"
                aria-expanded={isPicking}
                onClick={() => setIsPicking(!isPicking)}
              >
                <ChevronDown size={16} aria-hidden />
                {isPicking ? "Close the list" : `Add one of the ${CATALOG.length} permissions`}
              </button>
              {isPicking && <span className="small soft">Click one, or drag it up.</span>}
            </div>
            {isPicking && <Catalog onAdd={add} />}
          </section>
          {app !== null && !isPicking && (
            <section>
              <h3>How it signs</h3>
              {role === null ? (
                <KeyChoice draft={asked} />
              ) : (
                <p className="sentence">
                  With {keyInfoOf(role.key.kind).title}. That stays as it is.
                </p>
              )}
            </section>
          )}
        </div>
        <DragOverlay dropAnimation={null} modifiers={[underMouse]}>
          {dragged !== null && <span className="chip">{dragged.title}</span>}
        </DragOverlay>
      </DndContext>
      {/* One thing at a time: nothing is tested or approved while the list is open. */}
      {app !== null && !isPicking && (
        <FirstTry
          wallet={wallet}
          asked={asked}
          role={role}
          isChanged={draft !== null}
          card={card}
        />
      )}
      {!isPicking && decision}
      {!isPicking && asRole !== undefined && <Developers wallet={then} role={asRole} />}
    </Popup>
  );
}

interface DropAreaProps {
  readonly isDragging: boolean;
  readonly children: ReactNode;
}

function DropArea({ isDragging, children }: DropAreaProps) {
  const { setNodeRef, isOver } = useDroppable({ id: "rules" });
  return (
    <div ref={setNodeRef} className="drop-area" data-open={isDragging} data-over={isOver}>
      {children}
    </div>
  );
}
