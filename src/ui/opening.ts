import { type PointerEvent, useEffect, useRef } from "react";
import { useSimulator } from "../app/store.ts";

/** Below this width the page is under the swig, out of sight. Same width as in the styles. */
export const STACKED = "(max-width: 1200px)";

/** Long enough to cross a row on the way to another one. */
const REST_MS = 120;

/**
 * Opens a page as soon as the mouse rests on its row. A click, a tap or Enter opens it too, which is
 * the only way when the page is out of sight, or behind the popup of a role.
 */
export function useOpening(isOpen: boolean, open: () => void) {
  const timer = useRef(0);
  const cancel = () => {
    clearTimeout(timer.current);
    timer.current = 0;
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  const openNow = () => {
    cancel();
    if (!isOpen && !useSimulator.getState().isSigning) open();
  };
  const rest = ({ pointerType, buttons, movementX }: PointerEvent) => {
    // With a button down, something is being dragged across.
    if (pointerType === "touch" || buttons !== 0 || matchMedia(STACKED).matches) return;
    if (useSimulator.getState().isRoleOpen) return;
    // Moving right is on the way to the open page, which should still be there on arrival.
    if (timer.current !== 0 && movementX <= 0) return;
    cancel();
    timer.current = window.setTimeout(openNow, REST_MS);
  };
  return { onClick: openNow, onPointerMove: rest, onPointerLeave: cancel };
}
