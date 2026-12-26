import { useDraggable } from "@dnd-kit/core";
import { Plus } from "lucide-react";
import { useState } from "react";
import { CATALOG, infoOf, type PermissionInfo } from "../app/catalog.ts";
import { addPermission } from "../app/roles.ts";
import type { PermissionKind } from "../swig/permissions.ts";

const GROUPS = [...new Set(CATALOG.map((info) => info.group))];

interface ChipProps {
  readonly info: PermissionInfo;
  readonly onAdd: () => void;
  readonly onLook: () => void;
}

function Chip({ info, onAdd, onLook }: ChipProps) {
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: info.kind });
  return (
    <button
      ref={setNodeRef}
      type="button"
      className="chip"
      data-dragging={isDragging}
      onClick={onAdd}
      onPointerEnter={onLook}
      onFocus={onLook}
      {...listeners}
    >
      {info.title}
    </button>
  );
}

interface PermissionPickerProps {
  readonly card: string;
  /** For a role that has nothing yet. */
  readonly startsOpen: boolean;
}

/** Every permission the program has. Click one to add it, or drag it onto a role you can change. */
export function PermissionPicker({ card, startsOpen }: PermissionPickerProps) {
  const [isOpen, setIsOpen] = useState(startsOpen);
  const [looked, setLooked] = useState<PermissionKind | null>(null);
  return (
    <div className="picker">
      <button
        type="button"
        className="add"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
      >
        <Plus size={16} aria-hidden /> Add a permission
      </button>
      {isOpen && (
        <>
          <dl>
            {GROUPS.map((group) => (
              <div key={group}>
                <dt>{group}</dt>
                <dd>
                  {CATALOG.filter((info) => info.group === group).map((info) => (
                    <Chip
                      key={info.kind}
                      info={info}
                      onLook={() => setLooked(info.kind)}
                      onAdd={() => {
                        setIsOpen(false);
                        addPermission(card, info.kind);
                      }}
                    />
                  ))}
                </dd>
              </div>
            ))}
          </dl>
          <p className="soft small picker-about">
            {looked === null ? "Click one to add it, or drag it." : infoOf(looked).about}
          </p>
        </>
      )}
    </div>
  );
}
