import { startTransition, useState, ViewTransition } from "react";
import { createSwig } from "../app/store.ts";
import { CONTROLS, type Control } from "../app/story.ts";
import { ControlTile } from "./Tile.tsx";

interface ConfirmProps {
  readonly control: Control;
  readonly onBack: () => void;
}

function Confirm({ control, onBack }: ConfirmProps) {
  const [isSigning, setSigning] = useState(false);
  return (
    <main className="step">
      {isSigning ? (
        <ControlTile id={control.id} isBig onSigned={() => createSwig(control.id)} />
      ) : (
        <ControlTile id={control.id} isBig />
      )}
      <h1>This is your first role</h1>
      <p className="soft">
        With {control.yours} you create the swig, your treasury on Solana, and you can do everything
        in it. Everyone after you gets only what you allow.
      </p>
      <div className="step-buttons">
        <button
          type="button"
          className="button primary"
          disabled={isSigning}
          onClick={() => setSigning(true)}
        >
          {isSigning ? "Signing…" : "Create my swig"}
        </button>
        <button type="button" className="button plain" disabled={isSigning} onClick={onBack}>
          Back
        </button>
      </div>
      <p className="small soft">Simulated: no real device or account is asked.</p>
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
        <h1>How do you want to control your swig?</h1>
        {note !== null && <p className="soft">{note}</p>}
        <ul className="options">
          {CONTROLS.map((control) => (
            <li key={control.id}>
              <button type="button" onClick={() => go(control)}>
                <ControlTile id={control.id} />
                <span>
                  <strong>{control.title}</strong>
                  <span className="soft">{control.example}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </main>
    </ViewTransition>
  );
}
