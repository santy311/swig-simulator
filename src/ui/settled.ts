import { useState } from "react";
import type { SavedRole } from "../app/saved.ts";
import { MOVING_TIME, type SimulatorState, useSimulator } from "../app/store.ts";

/** While time moves, every step is worth seeing. Any other change is only shown once it is done. */
function isSettled({ busy, isMidTurn }: SimulatorState): boolean {
  return busy === null || (busy === MOVING_TIME && !isMidTurn);
}

/** From the signature until the popup is gone, also when the request went through already. */
export function useSigning(id: string | null): boolean {
  return useSimulator(
    ({ isSigning, drafts }) =>
      isSigning || (id !== null && drafts.every((draft) => draft.id !== id)),
  );
}

/** Whether buttons have to wait. Moving time stops for anything else that somebody wants. */
export function useBusy(): boolean {
  return useSimulator(({ busy }) => busy !== null && busy !== MOVING_TIME);
}

/** A role with what was typed last. The rest of the screen can be a moment behind. */
export function useTyped(role: SavedRole | null): SavedRole | null {
  const typed = useSimulator(({ stage }) =>
    stage.kind === "open" && role !== null
      ? stage.wallet.saved.roles.find((entry) => entry.id === role.id)
      : undefined,
  );
  return typed ?? role;
}

/** The simulator without half-done changes: letting an app in takes several transactions. */
export function useSettled(): SimulatorState {
  const state = useSimulator();
  const [settled, setSettled] = useState(state);
  if (isSettled(state) && state !== settled) {
    setSettled(state);
    return state;
  }
  return settled;
}
