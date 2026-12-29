import { CircleHelp, X } from "lucide-react";
import { useState } from "react";
import { infoOf, KEYS } from "../app/catalog.ts";
import { changeDraft, changeKind, changePermissions } from "../app/roles.ts";
import type { DraftPermission, OpenWallet, RoleDraft } from "../app/store.ts";
import { SLOTS_PER_UNIT } from "../chain/duration.ts";
import { createKey } from "../swig/keys.ts";
import { DurationField, Select, TextField } from "./Fields.tsx";
import { PermissionSentence } from "./PermissionSentence.tsx";

/** The id of the title of the rules. */
export const RULES_ID = "rules-title";

interface RuleProps {
  readonly wallet: OpenWallet;
  readonly card: string;
  readonly row: DraftPermission;
}

function Rule({ wallet, card, row }: RuleProps) {
  const [isExplained, setIsExplained] = useState(false);
  const info = infoOf(row.permission.kind);
  return (
    <li>
      <fieldset className="sentence" aria-label={info.title}>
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
        {row.permission.kind === "programCurated" && <span className="soft"> to pay</span>}
      </fieldset>
      <button
        type="button"
        className="icon-button"
        aria-label={`About ${info.title}`}
        aria-expanded={isExplained}
        onClick={() => setIsExplained(!isExplained)}
      >
        <CircleHelp size={16} aria-hidden />
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label={`Remove ${info.title}`}
        onClick={() => {
          // The button goes away with its rule. Whoever uses keys goes on above the rest.
          document.getElementById(RULES_ID)?.focus({ preventScroll: true });
          changePermissions(card, (rows) => rows.filter((entry) => entry.id !== row.id));
        }}
      >
        <X size={16} aria-hidden />
      </button>
      {isExplained && (
        <p className="small soft">
          {info.about} {info.detail} <code>{info.onChain}</code>
        </p>
      )}
    </li>
  );
}

interface RulesProps {
  readonly wallet: OpenWallet;
  /** A role id, or the id of a draft. */
  readonly card: string;
  readonly rows: readonly DraftPermission[];
}

/** What a role may do: one sentence for each permission. */
export function Rules({ wallet, card, rows }: RulesProps) {
  if (rows.length === 0) {
    return <p className="sentence soft">Nothing yet</p>;
  }
  return (
    <ul className="rules">
      {rows.map((row) => (
        <Rule key={row.id} wallet={wallet} card={card} row={row} />
      ))}
    </ul>
  );
}

/** How a new role will sign. It cannot be changed once the role is on chain. */
export function KeyChoice({ draft }: { readonly draft: RoleDraft }) {
  const { key, sessionSlots } = draft;
  return (
    <p className="sentence">
      With{" "}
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
        <option value="always">for every transaction</option>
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
