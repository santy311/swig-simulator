import { X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { STACKED } from "./opening.ts";

interface PopupProps {
  /** The id of its title. */
  readonly titleId: string;
  readonly onClose: () => void;
  /** Room for sentences to change. */
  readonly isWide?: boolean;
  readonly children: ReactNode;
}

/** A window of your swig, over the page of an app. The page under it has to be `inert`. */
export function Popup({ titleId, onClose, isWide = false, children }: PopupProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  // Read before the page becomes inert, which takes the focus away from its button.
  const [opener] = useState(() => document.activeElement);
  useEffect(() => {
    dialog.current?.focus({ preventScroll: true });
    return () => {
      // Its button may be gone, because of what was approved. Then the card says what is new.
      const next = opener?.isConnected ? opener : document.getElementById("stage-title");
      if (next instanceof HTMLElement) next.focus({ preventScroll: true });
    };
  }, [opener]);
  useEffect(() => {
    // On a narrow screen it covers everything else too, so nothing else can be used there.
    const stacked = matchMedia(STACKED);
    const others = document.querySelectorAll<HTMLElement>(".top, .home > :not(.right)");
    const update = () => {
      for (const other of others) other.inert = stacked.matches;
    };
    update();
    stacked.addEventListener("change", update);
    return () => {
      stacked.removeEventListener("change", update);
      for (const other of others) other.inert = false;
    };
  }, []);
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", press);
    return () => document.removeEventListener("keydown", press);
  }, [onClose]);
  return (
    <div className="popup-layer">
      <button
        type="button"
        className="backdrop"
        tabIndex={-1}
        aria-label="Close"
        onClick={onClose}
      />
      <dialog
        ref={dialog}
        open
        className="popup"
        data-wide={isWide}
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
          <X size={18} aria-hidden />
        </button>
        {children}
      </dialog>
    </div>
  );
}
