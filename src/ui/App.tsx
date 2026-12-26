import { RotateCcw, X } from "lucide-react";
import { type ReactNode, useDeferredValue, useEffect, ViewTransition } from "react";
import { connect, dismissProblem, startOver, useSimulator } from "../app/store.ts";
import { canRunHere } from "../chain/tabAssets.ts";
import { Home } from "./Home.tsx";
import { ControlTile } from "./Tile.tsx";
import { Welcome } from "./Welcome.tsx";

function Message({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <main className="message" aria-live="polite">
      <h1>{title}</h1>
      {children}
    </main>
  );
}

/** Updates that come through a deferred value are the ones React animates between. */
function Screen() {
  const stage = useDeferredValue(useSimulator((state) => state.stage));
  switch (stage.kind) {
    case "connecting":
      return <Message title="Loading…">{null}</Message>;
    case "failed":
      return canRunHere() ? (
        <Message title="The simulator did not load">
          <button type="button" className="button" onClick={() => location.reload()}>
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
          <ControlTile id={stage.control} isBig />
          <h1>Creating your swig</h1>
        </main>
      );
    case "open":
      return (
        <ViewTransition default="none" enter="auto">
          <Home wallet={stage.wallet} />
        </ViewTransition>
      );
  }
}

export function App() {
  const stage = useSimulator((state) => state.stage);
  const problem = useSimulator((state) => state.problem);
  useEffect(() => {
    connect();
  }, []);
  return (
    <div className="app">
      <header className="top">
        <picture>
          <source srcSet="/swig-light.png" media="(prefers-color-scheme: dark)" />
          <img src="/swig-dark.png" alt="Swig simulator" height={20} />
        </picture>
        {stage.kind === "open" && (
          <button
            type="button"
            className="icon-button"
            aria-label="Start over"
            title="Start over"
            onClick={startOver}
          >
            <RotateCcw size={16} aria-hidden />
          </button>
        )}
      </header>
      {problem !== null && (
        <div className="problem" role="alert">
          <p>{problem}</p>
          <button
            type="button"
            className="icon-button"
            aria-label="Dismiss"
            onClick={dismissProblem}
          >
            <X size={15} aria-hidden />
          </button>
        </div>
      )}
      <Screen />
    </div>
  );
}
