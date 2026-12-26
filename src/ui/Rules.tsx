import { CircleHelp, X } from "lucide-react";
import { useState } from "react";
import { infoOf, KEYS } from "../app/catalog.ts";
import { changeDraft, changeKind, changePermissions } from "../app/roles.ts";
import type { DraftPermission, OpenWallet, RoleDraft } from "../app/store.ts";
import { describeSlots, SLOTS_PER_UNIT } from "../chain/duration.ts";
import { createKey } from "../swig/keys.ts";
import type { GrantedPermission } from "../swig/permissions.ts";
import type { RoleView } from "../swig/wallet.ts";
import { DurationField, Select, TextField } from "./Fields.tsx";
import { Meter } from "./Meter.tsx";
import { PermissionPicker } from "./PermissionPicker.tsx";
import { PermissionSentence } from "./PermissionSentence.tsx";

interface RuleProps {
  readonly wallet: OpenWallet;
  readonly card: string;
  readonly row: DraftPermission;
  /** Null while the row differs from what is on chain. */
  readonly granted: GrantedPermission | null;
  readonly slot: bigint;
}

function Rule({ wallet, card, row, granted, slot }: RuleProps) {
  const [isExplained, setIsExplained] = useState(false);
  const info = infoOf(row.permission.kind);
  return (
    <li className="rule">
      <div className="rule-line">
        <p className="sentence">
          <PermissionSentence
            wallet={wallet}
            permission={row.permission}
            onChange={(permission) =>
              changePermissions(card, (rows) =>
                rows.map((entry) => (entry.id === row.id ? { ...entry, permission } : entry)),
              )
            }
            onSwitch={(kind) => changeKind(card, row.id, kind)}
          />
        </p>
        <button
          type="button"
          className="icon-button"
          aria-label={`About ${info.title}`}
          aria-expanded={isExplained}
          onClick={() => setIsExplained(!isExplained)}
        >
          <CircleHelp size={15} aria-hidden />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label={`Remove ${info.title}`}
          onClick={() =>
            changePermissions(card, (rows) => rows.filter((entry) => entry.id !== row.id))
          }
        >
          <X size={15} aria-hidden />
        </button>
      </div>
      {granted !== null && <Meter saved={wallet.saved} granted={granted} slot={slot} />}
      {isExplained && (
        <p className="about">
          {info.about} <code>{info.onChain}</code>
        </p>
      )}
    </li>
  );
}

interface RulesProps {
  readonly wallet: OpenWallet;
  /** A role id, or the draft id of a role that is only asking. */
  readonly card: string;
  readonly rows: readonly DraftPermission[];
  /** The role on chain, to show what is left of each limit. Null while it is only asking. */
  readonly onChain: RoleView | null;
  readonly slot: bigint;
}

/** What a role may do: one sentence for each permission, and any of the 27 to add. */
export function Rules({ wallet, card, rows, onChain, slot }: RulesProps) {
  return (
    <>
      <ul className="rules">
        {rows.map((row) => {
          const granted = onChain?.permissions[Number(row.id)] ?? null;
          return (
            <Rule
              key={row.id}
              wallet={wallet}
              card={card}
              row={row}
              granted={granted?.permission === row.permission ? granted : null}
              slot={slot}
            />
          );
        })}
      </ul>
      <PermissionPicker card={card} startsOpen={rows.length === 0} />
    </>
  );
}

export function sessionText(role: RoleView, slot: bigint): string {
  if (role.session === null) return "";
  const { key, expiresAt } = role.session;
  if (key === null) return ", no session yet";
  return expiresAt >= slot
    ? `, session ends in ${describeSlots(expiresAt - slot + 1n)}`
    : ", session ended";
}

/** How a new role will sign. It cannot be changed once the role is on chain. */
export function KeyChoice({ draft }: { readonly draft: RoleDraft }) {
  const { key, sessionSlots } = draft;
  return (
    <p className="sentence soft">
      Signs with{" "}
      <Select
        label="Key type"
        value={key.kind}
        onChange={(next) => {
          const picked = KEYS.find((entry) => entry.kind === next);
          if (picked !== undefined) changeDraft(draft.id, { key: createKey(picked.kind) });
        }}
      >
        {KEYS.map((entry) => (
          <option key={entry.kind} value={entry.kind}>
            {entry.title}
          </option>
        ))}
      </Select>
      {key.kind === "program" && (
        <>
          {" "}
          starting with{" "}
          <TextField
            label="Prefix"
            value={key.prefix}
            isInvalid={key.prefix === ""}
            onChange={(prefix) => changeDraft(draft.id, { key: { ...key, prefix } })}
          />
        </>
      )}{" "}
      <Select
        label="Sessions"
        value={sessionSlots === null ? "always" : "session"}
        onChange={(next) =>
          changeDraft(draft.id, {
            sessionSlots: next === "session" ? SLOTS_PER_UNIT.days : null,
          })
        }
      >
        <option value="always">every time</option>
        <option value="session">once per session</option>
      </Select>
      {sessionSlots !== null && (
        <>
          {" "}
          of up to{" "}
          <DurationField
            label="Longest session"
            value={sessionSlots}
            onChange={(next) => changeDraft(draft.id, { sessionSlots: next })}
          />
        </>
      )}
    </p>
  );
}
