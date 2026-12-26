import { allowanceOf, formatIn } from "../app/limits.ts";
import type { SavedWallet } from "../app/saved.ts";
import { describeSlots } from "../chain/duration.ts";
import type { GrantedPermission } from "../swig/permissions.ts";

interface MeterProps {
  readonly saved: SavedWallet;
  readonly granted: GrantedPermission;
  readonly slot: bigint;
}

/** What is left of a limit and when it refills. An untouched limit shows nothing. */
export function Meter({ saved, granted, slot }: MeterProps) {
  const allowance = allowanceOf(saved, granted, slot);
  if (allowance === null || allowance.left >= allowance.limit) return null;
  const { limit, left, refill } = allowance;
  const share = Number(((limit - left) * 1000n) / limit) / 1000;
  return (
    <div className="meter">
      <div className="meter-track" aria-hidden>
        <div className="meter-fill" style={{ width: `${Math.min(100, share * 100)}%` }} />
      </div>
      <p className="meter-text">
        {formatIn(allowance, left)} left
        {refill !== null && `, refills in ${describeSlots(refill - slot)}`}
      </p>
    </div>
  );
}
