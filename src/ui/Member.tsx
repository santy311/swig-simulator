import { useDroppable } from "@dnd-kit/core";
import { type CSSProperties, useMemo } from "react";
import { isFixed } from "../app/examples.ts";
import { decimalsOf } from "../app/format.ts";
import { formatIn, spendOf } from "../app/limits.ts";
import { openRole } from "../app/roles.ts";
import type { SavedRole } from "../app/saved.ts";
import { describePermission } from "../app/sentences.ts";
import { type OpenWallet, useSimulator } from "../app/store.ts";
import { controlOf, mainLimitOf } from "../app/story.ts";
import { describePace } from "../chain/duration.ts";
import type { WalletView } from "../swig/wallet.ts";
import { useCounted } from "./counted.ts";
import type { Flight } from "./flights.ts";
import { useOpening } from "./opening.ts";
import { roleColor } from "./roleColor.ts";
import { ControlTile, GlidingAppTile } from "./Tile.tsx";

export const OWNER = 0;
const MOST_MARKS = 20;

/** The swig on screen: at the slider's moment, and only as far as the money has landed. */
export interface Shown {
  readonly slot: bigint;
  readonly view: WalletView;
  readonly flights: readonly Flight[];
  readonly isPast: boolean;
}

interface LimitBarProps {
  readonly roleId: number;
  /** Shares of the limit, from 0 to 1. */
  readonly used: number;
  readonly each: number | null;
  /** A try that is bouncing off the limit right now. */
  readonly refused: { readonly id: number; readonly share: number } | null;
}

/** The limit is a wall. Marks show how many tries fit, so you can see trouble coming. */
function LimitBar({ roleId, used, each, refused }: LimitBarProps) {
  const hasMarks = each !== null && each < 1 && each * MOST_MARKS >= 1;
  return (
    <span
      className="bar"
      data-bar={roleId}
      data-hit={refused !== null}
      style={{ "--used": used, "--each": hasMarks ? each : 2 } as CSSProperties}
      aria-hidden
    >
      <i />
      {refused !== null && (
        <b key={refused.id} style={{ "--share": Math.min(1, refused.share) } as CSSProperties} />
      )}
    </span>
  );
}

function shareOf(amount: bigint, limit: bigint): number {
  return limit === 0n ? 1 : Number((amount * 10_000n) / limit) / 10_000;
}

function describeRole({ saved }: OpenWallet, view: WalletView, roleId: number): string {
  const permissions = view.roles.find((role) => role.id === roleId)?.permissions ?? [];
  const isEverything = permissions.some(({ permission }) => permission.kind === "all");
  if (roleId === OWNER && isEverything) {
    return `Can do everything, with ${controlOf(saved.control).yours}`;
  }
  const [first, ...others] = permissions.map(({ permission }) =>
    describePermission(saved, permission),
  );
  if (first === undefined) return "Not in the swig yet";
  return others.length === 0 ? first : `${first}, and ${others.length} more`;
}

interface MemberProps {
  readonly wallet: OpenWallet;
  readonly role: SavedRole;
  readonly shown: Shown;
}

/** One line about a role, which opens its page. */
export function Member({ wallet, role, shown }: MemberProps) {
  const isOpen = useSimulator((state) => state.page === String(role.id));
  const opening = useOpening(isOpen, () => openRole(role.id));
  const { setNodeRef, isOver } = useDroppable({
    id: `member ${role.id}`,
    data: { card: String(role.id) },
    disabled: isFixed(role.app),
  });
  const { saved } = wallet;
  const { slot, view, flights } = shown;
  const { allowance, each } = useMemo(
    () => mainLimitOf({ saved, view }, role, slot),
    [saved, view, role, slot],
  );
  const unit = allowance?.unit ?? null;
  const left = useCounted(allowance?.left ?? 0n, unit === null ? 0 : decimalsOf(unit.token));
  const bounced = flights.find(
    ({ use, hasLanded }) =>
      hasLanded && use.roleId === role.id && use.outcome.kind === "refused" && each !== null,
  )?.use;
  const wanted = bounced?.action == null ? null : spendOf(bounced.action);
  return (
    <li
      ref={setNodeRef}
      className="member"
      style={roleColor(role.id)}
      data-editable={!isFixed(role.app)}
      data-over={isOver}
    >
      <button
        type="button"
        className="row"
        data-member={role.id}
        aria-current={isOpen ? "page" : undefined}
        {...opening}
      >
        {role.app === null ? (
          <ControlTile id={saved.control} />
        ) : (
          <GlidingAppTile id={role.app} roleId={role.id} />
        )}
        <span className="row-line">
          <strong>{role.id === OWNER ? "You" : role.name}</strong>
          {allowance !== null && (
            <span className="soft">
              {formatIn(allowance, allowance.limit)}
              {allowance.window === null ? "" : ` ${describePace(allowance.window)}`}
            </span>
          )}
        </span>
        {allowance === null ? (
          <span className="soft">{describeRole(wallet, view, role.id)}</span>
        ) : (
          <span className="row-line">
            <LimitBar
              roleId={role.id}
              used={shareOf(allowance.limit - allowance.left, allowance.limit)}
              each={each === null ? null : shareOf(each, allowance.limit)}
              refused={
                bounced === undefined || wanted === null
                  ? null
                  : { id: bounced.id, share: shareOf(wanted.amount, allowance.limit) }
              }
            />
            <span>{formatIn(allowance, left)} left</span>
          </span>
        )}
      </button>
    </li>
  );
}
