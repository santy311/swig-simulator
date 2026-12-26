import { Lock } from "lucide-react";
import { type ReactNode, type Ref, useState } from "react";
import type { TryForm } from "../app/composer.ts";
import { type AppId, FIRST_INVESTMENT, INVESTMENTS, isFixed } from "../app/examples.ts";
import { decimalsOf, formatAsset } from "../app/format.ts";
import { type Total, times, totalOf } from "../app/narration.ts";
import type { Receipt } from "../app/receipts.ts";
import { askToJoin, pickInvestment } from "../app/roles.ts";
import type { SavedRole } from "../app/saved.ts";
import { SITES } from "../app/sites.ts";
import { type OpenWallet, useSimulator } from "../app/store.ts";
import type { ControlId } from "../app/story.ts";
import { AmountWheel } from "./AmountWheel.tsx";
import { AppArt } from "./AppArt.tsx";
import { useCounted } from "./counted.ts";
import { DoIt, FixedRole } from "./FixedRole.tsx";
import type { Shown } from "./Member.tsx";
import { RoleDetails } from "./RoleDetails.tsx";
import { RoleRequest } from "./RoleRequest.tsx";
import { appColor } from "./roleColor.ts";
import { RoleIcon } from "./Tile.tsx";

interface BrowserProps {
  readonly ref: Ref<HTMLElement>;
  /** Null while no page is open. */
  readonly address: string | null;
  readonly children: ReactNode;
}

/** A browser window, for the page of whoever was picked on the left. */
export function Browser({ ref, address, children }: BrowserProps) {
  return (
    <section ref={ref} className="browser" aria-label={address ?? "No page is open"}>
      <div className="browser-bar">
        <i />
        <i />
        <i />
        <p>
          {address !== null && <Lock size={11} aria-hidden />} {address}
        </p>
      </div>
      {children}
    </section>
  );
}

export function EmptyPage() {
  return (
    <div className="empty-page">
      <h2>Who else may use it?</h2>
      <p className="soft">Point at an app.</p>
    </div>
  );
}

interface AppPageProps {
  readonly app: AppId;
  readonly name: string;
  /** Null while it has no role. */
  readonly roleId: number | null;
  /** The role of your own app, to change it right on the page. */
  readonly card: ReactNode;
  /** Null while nothing is open over the page. */
  readonly popup: ReactNode;
  readonly children: ReactNode;
}

function AppPage({ app, name, roleId, card, popup, children }: AppPageProps) {
  const { headline, pitch } = SITES[app];
  return (
    <div className="view" style={appColor(app, roleId)}>
      <article className="site" data-app={app} inert={popup !== null}>
        <header>
          <span className="site-brand">
            <RoleIcon app={app} control="solana" />
            {name}
          </span>
          {roleId !== null && <span className="site-status">Connected</span>}
        </header>
        <div className="site-main">
          <h2>{headline}</h2>
          <p className="soft">{pitch}</p>
          {children}
          {card !== null && <AppArt id={app} />}
        </div>
        {card ?? <AppArt id={app} />}
      </article>
      {popup}
    </div>
  );
}

interface InvestmentProps {
  /** Null while Grow has no role. */
  readonly roleId: number | null;
  /** Undefined until an amount was picked. */
  readonly form: TryForm | undefined;
}

/** How much Grow invests. Its role is made to fit. */
function Investment({ roleId, form }: InvestmentProps) {
  return (
    <div className="investment">
      <AmountWheel
        label="USDC every month"
        amounts={INVESTMENTS}
        picked={Number(form?.amount ?? FIRST_INVESTMENT)}
        onPick={(dollars) => pickInvestment(roleId, dollars)}
      />
      USDC every month
    </div>
  );
}

/** The page of an app without a role. Its button asks for one. */
export function NewAppPage({ wallet, app }: { readonly wallet: OpenWallet; readonly app: AppId }) {
  const [isAsking, setAsking] = useState(false);
  const draft = useSimulator((state) =>
    state.drafts.find((entry) => entry.roleId === null && entry.app === app),
  );
  const ask = async () => {
    await askToJoin(app);
    setAsking(true);
  };
  return (
    <AppPage
      app={app}
      name={SITES[app].brand}
      roleId={null}
      card={null}
      popup={
        isAsking && draft !== undefined ? (
          <RoleRequest wallet={wallet} draft={draft} app={app} onClose={() => setAsking(false)} />
        ) : null
      }
    >
      {app === "grow" && <Investment roleId={null} form={draft?.form} />}
      <div className="step-buttons">
        <button type="button" className="button primary" onClick={ask}>
          Add role
        </button>
      </div>
    </AppPage>
  );
}

function SoFar({ roleId, total }: { readonly roleId: number; readonly total: Total }) {
  const { taken, allowed, refused } = total;
  const token = taken?.token ?? null;
  const counted = useCounted(taken?.amount ?? 0n, decimalsOf(token));
  const done = taken === null ? (allowed === 0 ? "Nothing" : times(allowed)) : null;
  return (
    <p className="so-far">
      <strong data-till={roleId}>{done ?? formatAsset(counted, token)}</strong>{" "}
      <span className="soft">so far{refused > 0 && `, refused ${times(refused)}`}</span>
    </p>
  );
}

function OwnerPage({ control, children }: { control: ControlId; children: ReactNode }) {
  return (
    <article className="site" style={appColor(null, 0)}>
      <header>
        <span className="site-brand">
          <RoleIcon app={null} control={control} />
          You
        </span>
      </header>
      <div className="site-main">
        <h2>You are in charge</h2>
        <p className="soft">Everybody else only gets what you allow.</p>
        <span className="tile art-tile" data-colored>
          <RoleIcon app={null} control={control} />
        </span>
      </div>
      {children}
    </article>
  );
}

interface RolePageProps {
  readonly wallet: OpenWallet;
  readonly role: SavedRole;
  readonly shown: Shown;
  /** What the screen has already shown, newest first. */
  readonly receipts: readonly Receipt[];
}

export function RolePage({ wallet, role, shown, receipts }: RolePageProps) {
  const [popup, setPopup] = useState<"role" | "change" | null>(null);
  const change = useSimulator((state) => state.drafts.find((entry) => entry.roleId === role.id));
  const { saved } = wallet;
  const { app } = role;
  const details = <RoleDetails wallet={wallet} role={role} shown={shown} />;
  if (app === null) return <OwnerPage control={saved.control}>{details}</OwnerPage>;
  // Money that is still on its way to this page does not count yet.
  const arrived = receipts.filter((receipt) => !shown.flights.some(({ use }) => use === receipt));
  const soFar = <SoFar roleId={role.id} total={totalOf(saved, role, arrived)} />;
  if (!isFixed(app)) {
    return (
      <AppPage app={app} name={role.name} roleId={role.id} card={details} popup={null}>
        {soFar}
      </AppPage>
    );
  }
  const close = () => setPopup(null);
  return (
    <AppPage
      app={app}
      name={SITES[app].brand}
      roleId={role.id}
      card={null}
      popup={
        popup === "role" ? (
          <FixedRole wallet={wallet} role={role} app={app} shown={shown} onClose={close} />
        ) : popup === "change" && change !== undefined ? (
          <RoleRequest wallet={wallet} draft={change} app={app} onClose={close} />
        ) : null
      }
    >
      {app === "grow" && <Investment roleId={role.id} form={(change ?? role).form} />}
      {soFar}
      <DoIt
        wallet={wallet}
        role={role}
        isPast={shown.isPast}
        change={change}
        onChange={() => setPopup("change")}
        onLook={() => setPopup("role")}
      />
    </AppPage>
  );
}
