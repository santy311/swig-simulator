import { Lock } from "lucide-react";
import type { ReactNode } from "react";
import type { TryForm } from "../app/composer.ts";
import { type AppId, appOf, FIRST_INVESTMENT, INVESTMENTS } from "../app/examples.ts";
import { askToJoin, openApp, pickInvestment, showRole } from "../app/roles.ts";
import type { SavedRole } from "../app/saved.ts";
import { SITES } from "../app/sites.ts";
import type { RoleDraft } from "../app/store.ts";
import { AmountWheel } from "./AmountWheel.tsx";
import { AppArt } from "./AppArt.tsx";
import { takeFocus } from "./focus.ts";
import { SDK_URL } from "./RoleCard.tsx";
import { appColor } from "./roleColor.ts";

/** What is on the right before any app was picked. */
export function ReadyPage() {
  return (
    <section className="ready">
      <h2 ref={takeFocus} tabIndex={-1}>
        Your swig is ready
      </h2>
      <p>
        It holds digital dollars, called USDC, and only you can use them. Now let an app use some.
      </p>
      <button type="button" className="button primary large" onClick={() => openApp("shop")}>
        See Shop’s page
      </button>
    </section>
  );
}

/** What a page says once its app is in, when that is not the same as before. */
const PITCHES_ONCE_IN: Partial<Record<AppId, string>> = {
  grow: "Scroll to change the amount.",
  own: "It can do what you picked, and nothing else.",
};

interface SiteProps {
  readonly app: AppId;
  /** Null while it has no role. */
  readonly roleId: number | null;
  readonly headline: string;
  readonly children: ReactNode;
}

/** An app's own web page: all of it at first, and only its top once the app is in the swig. */
function Site({ app, roleId, headline, children }: SiteProps) {
  const { domain, pitch } = SITES[app];
  const pitchOnceIn = PITCHES_ONCE_IN[app] ?? pitch;
  return (
    <article
      className="site"
      data-app={app}
      data-banner={roleId !== null}
      aria-label={domain}
      style={appColor(app, roleId)}
    >
      <p className="site-bar">
        <i />
        <i />
        <i />
        <span>
          <Lock size={12} aria-hidden /> {domain}
        </span>
      </p>
      <div className="site-page">
        <div className="site-words">
          <h2 tabIndex={-1}>{headline}</h2>
          <p>{roleId === null ? pitch : pitchOnceIn}</p>
        </div>
        <div className="site-actions">{children}</div>
        <AppArt id={app} />
      </div>
    </article>
  );
}

interface InvestmentProps {
  /** Null while Grow has no role. */
  readonly roleId: number | null;
  /** Undefined until an amount was picked. */
  readonly form: TryForm | undefined;
  /** It is another amount than the one in its role, and has to be approved. */
  readonly isNew: boolean;
}

/** How much Grow invests. Its role is made to fit. */
function Investment({ roleId, form, isNew }: InvestmentProps) {
  const picked = Number(form?.amount ?? FIRST_INVESTMENT);
  return (
    <div className="investment">
      <AmountWheel
        label="USDC every month"
        amounts={INVESTMENTS}
        picked={picked}
        onPick={(dollars) => pickInvestment(roleId, dollars)}
      />
      {isNew ? (
        <button type="button" className="button primary" onClick={showRole}>
          Change to {picked.toLocaleString("en-US")}
        </button>
      ) : (
        <span>USDC every month</span>
      )}
    </div>
  );
}

interface NewAppPageProps {
  readonly app: AppId;
  readonly drafts: readonly RoleDraft[];
}

/** The page of an app without a role. Its button asks for one. */
export function NewAppPage({ app, drafts }: NewAppPageProps) {
  const draft = drafts.find((entry) => entry.roleId === null && entry.app === app);
  const ask = async () => {
    await askToJoin(app);
    showRole();
  };
  return (
    <Site app={app} roleId={null} headline={SITES[app].headline}>
      {app === "grow" && <Investment roleId={null} form={draft?.form} isNew={false} />}
      <button type="button" className="button primary large" onClick={ask}>
        <i className="swig-head" aria-hidden />
        {app === "own" ? "Add my own app" : `Add ${appOf(app).name} to my swig`}
      </button>
      <p className="small soft">
        {app === "own" ? (
          <>
            You decide what it may do.{" "}
            <a className="link" href={SDK_URL} target="_blank" rel="noreferrer">
              See the Swig SDK
            </a>
          </>
        ) : (
          "You see what it may do before you say yes."
        )}
      </p>
    </Site>
  );
}

interface RoleBannerProps {
  readonly app: AppId;
  readonly role: SavedRole;
  readonly drafts: readonly RoleDraft[];
}

export function RoleBanner({ app, role, drafts }: RoleBannerProps) {
  const change = drafts.find((entry) => entry.roleId === role.id);
  const { form } = change ?? role;
  return (
    <Site app={app} roleId={role.id} headline={app === "own" ? role.name : SITES[app].headline}>
      {app === "grow" && <Investment roleId={role.id} form={form} isNew={change !== undefined} />}
    </Site>
  );
}
