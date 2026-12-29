import { Check, ChevronRight, ShoppingBag, Wallet, X } from "lucide-react";
import { startTransition, useState, ViewTransition } from "react";
import { createSwig } from "../app/store.ts";
import { CONTROLS, type Control } from "../app/story.ts";
import { takeFocus } from "./focus.ts";
import { appColor } from "./roleColor.ts";
import { GlidingControlTile } from "./Tile.tsx";

/** An app takes one payment after the other, until one would go over its limit. */
function Picture() {
  return (
    <div className="picture" style={appColor("shop", null)} aria-hidden>
      <span className="tile">
        <Wallet />
      </span>
      <span className="picture-payments">
        <Check />
        <Check />
        <Check />
        <X />
      </span>
      <span className="tile" data-colored>
        <ShoppingBag />
      </span>
    </div>
  );
}

interface ConfirmProps {
  readonly control: Control;
  readonly onBack: () => void;
}

function Confirm({ control, onBack }: ConfirmProps) {
  const [isSigning, setSigning] = useState(false);
  const { id, noun } = control;
  return (
    <main className="step">
      <GlidingControlTile
        id={id}
        isBig
        {...(isSigning ? { onSigned: () => createSwig(id) } : {})}
      />
      <h1 ref={takeFocus} tabIndex={-1}>
        Create your swig with your {noun}
      </h1>
      <p>Your {noun} becomes the first role in your swig. It may do everything.</p>
      <p>Every app you add gets a role too, with only what you allow.</p>
      <div className="step-buttons">
        <button
          type="button"
          className="button primary large"
          disabled={isSigning}
          onClick={() => setSigning(true)}
        >
          {isSigning ? "Signing…" : "Create my swig"}
        </button>
        <button type="button" className="button plain" disabled={isSigning} onClick={onBack}>
          Back
        </button>
      </div>
      <p className="small soft">Only a simulation: your real {noun} is not used.</p>
    </main>
  );
}

/** Nothing exists yet. The first question decides who owns what comes next. */
export function Welcome({ note }: { readonly note: string | null }) {
  const [chosen, setChosen] = useState<Control | null>(null);
  const go = (next: Control | null) => startTransition(() => setChosen(next));
  if (chosen !== null) {
    return (
      <ViewTransition key="confirm">
        <Confirm control={chosen} onBack={() => go(null)} />
      </ViewTransition>
    );
  }
  return (
    <ViewTransition key="choose">
      <main className="step">
        <Picture />
        <h1>A swig is a wallet that apps can use, but only up to limits you allow.</h1>
        {note !== null && <p className="soft">{note}</p>}
        <div className="question">
          <h2>How do you want to control yours?</h2>
          <p className="soft">Not sure? Take the passkey.</p>
        </div>
        <ul className="options">
          {CONTROLS.map((control) => (
            <li key={control.id}>
              <button type="button" onClick={() => go(control)}>
                <GlidingControlTile id={control.id} />
                <strong>{control.title}</strong>
                <span className="soft">{control.example}</span>
                <ChevronRight size={18} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      </main>
    </ViewTransition>
  );
}
