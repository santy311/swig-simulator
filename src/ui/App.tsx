import { RotateCcw, X } from "lucide-react";
import {
  type ReactNode,
  useDeferredValue,
  useEffect,
  useRef,
  useState,
  ViewTransition,
} from "react";
import { STORAGE_KEY } from "../app/saved.ts";
import { connect, dismissProblem, startOver, useSimulator } from "../app/store.ts";
import { canRunHere } from "../chain/tabAssets.ts";
import { Home } from "./Home.tsx";
import { SDK_URL } from "./RoleCard.tsx";
import { useSettled } from "./settled.ts";
import { GlidingControlTile } from "./Tile.tsx";
import { Welcome } from "./Welcome.tsx";

function Message({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <main className="step" aria-live="polite">
      <h1>{title}</h1>
      {children}
    </main>
  );
}

/** What another tab saved replaces what this one has, at the latest when it is loaded again. */
function warnAboutOtherTab({ key }: StorageEvent): void {
  if (key !== STORAGE_KEY) return;
  const problem = "This swig was changed in another tab. Reload to go on with it.";
  useSimulator.setState({ problem });
}

/** Updates that come through a deferred value are the ones React animates between. */
function Screen() {
  const screen = useDeferredValue(useSettled());
  const { stage } = screen;
  switch (stage.kind) {
    case "connecting":
      return <Message title="Loading…">{null}</Message>;
    case "failed":
      return canRunHere() ? (
        <Message title="The simulator did not load">
          <button type="button" className="button primary" onClick={() => location.reload()}>
            Try again
          </button>
        </Message>
      ) : (
        <Message title="This browser cannot run the simulator">
          <p>Open it in Chrome or Firefox on a computer.</p>
        </Message>
      );
    case "choosing":
      return <Welcome note={stage.note} />;
    case "creating":
      return (
        <main className="step" aria-live="polite">
          <GlidingControlTile id={stage.control} isBig />
          <h1>Creating your swig</h1>
        </main>
      );
    case "open":
      return (
        <ViewTransition default="none" enter="auto">
          <Home wallet={stage.wallet} screen={screen} />
        </ViewTransition>
      );
  }
}

export function App() {
  const isOpen = useSimulator((state) => state.stage.kind === "open");
  const problem = useSimulator((state) => state.problem);
  const [isLeaving, setIsLeaving] = useState(false);
  useEffect(() => {
    connect();
    addEventListener("storage", warnAboutOtherTab);
    return () => removeEventListener("storage", warnAboutOtherTab);
  }, []);
  const opener = useRef<HTMLButtonElement>(null);
  const leave = () => {
    setIsLeaving(false);
    startOver();
  };
  const stay = () => {
    setIsLeaving(false);
    opener.current?.focus();
  };
  return (
    <div className="app">
      <header className="top">
        <picture>
          <source srcSet="/swig-light.png" media="(prefers-color-scheme: dark)" />
          <img src="/swig-dark.png" alt="Swig" height={24} />
        </picture>
        <p className="soft">
          Simulation with play money<span> and the real Swig program</span>
        </p>
        <a className="link" href={SDK_URL} target="_blank" rel="noreferrer">
          Swig SDK
        </a>
        {isOpen && (
          <button
            ref={opener}
            type="button"
            className="button plain"
            onClick={() => setIsLeaving(true)}
          >
            <RotateCcw size={15} aria-hidden />
            <span>Start over</span>
          </button>
        )}
      </header>
      {isOpen && isLeaving && (
        <div className="notice" role="alert">
          <p>This swig and its roles will be gone.</p>
          <button type="button" className="button primary" onClick={leave}>
            Start over
          </button>
          <button type="button" className="button" onClick={stay}>
            Keep it
          </button>
        </div>
      )}
      {problem !== null && (
        <div className="notice problem" role="alert">
          <p>{problem}</p>
          <button
            type="button"
            className="icon-button"
            aria-label="Dismiss"
            onClick={dismissProblem}
          >
            <X size={16} aria-hidden />
          </button>
        </div>
      )}
      <Screen />
    </div>
  );
}
