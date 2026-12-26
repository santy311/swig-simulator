import { type ReactNode, useEffect, useRef, useState } from "react";

interface PopupProps {
  readonly label: string;
  readonly onClose: () => void;
  /** Room to edit a role in. */
  readonly isWide?: boolean;
  readonly children: ReactNode;
}

/** A window of your swig, over the page of an app. The page under it has to be `inert`. */
export function Popup({ label, onClose, isWide = false, children }: PopupProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  // Read before the page becomes inert, which takes the focus away from its button.
  const [opener] = useState(() => document.activeElement);
  useEffect(() => {
    dialog.current?.focus({ preventScroll: true });
    return () => {
      if (opener instanceof HTMLElement) opener.focus({ preventScroll: true });
    };
  }, [opener]);
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", press);
    return () => document.removeEventListener("keydown", press);
  }, [onClose]);
  return (
    <div className="popup-layer">
      <button type="button" className="backdrop" aria-label="Close" onClick={onClose} />
      <dialog
        ref={dialog}
        open
        className="popup"
        data-wide={isWide}
        aria-label={label}
        tabIndex={-1}
      >
        {children}
      </dialog>
    </div>
  );
}
