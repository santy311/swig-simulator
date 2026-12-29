import { infoOf, keyInfoOf } from "../app/catalog.ts";
import { compose } from "../app/composer.ts";
import { type AppId, appOf } from "../app/examples.ts";
import { formatAsset } from "../app/format.ts";
import { describeLimit, formatIn, isUnlimited, toSpendLimit } from "../app/limits.ts";
import { approve, draftFrom, hideRole, SUB_ACCOUNT_LAMPORTS, withDraft } from "../app/roles.ts";
import type { SavedRole } from "../app/saved.ts";
import { capitalize, describeAction, describeRight, recipientOf } from "../app/sentences.ts";
import type { OpenWallet, RoleDraft } from "../app/store.ts";
import { mainLimitOf } from "../app/story.ts";
import { type LimitPicture, limitPictureOf } from "../app/usage.ts";
import { describeSlots } from "../chain/duration.ts";
import { SWIG_PROGRAM } from "../swig/addresses.ts";
import type { Permission } from "../swig/permissions.ts";
import { ApproveBar } from "./ApproveBar.tsx";
import { Pieces } from "./Pieces.tsx";
import { Popup } from "./Popup.tsx";
import { appColor } from "./roleColor.ts";
import { useSigning } from "./settled.ts";
import { AppTile } from "./Tile.tsx";

const TITLE_ID = "role-title";
export const SDK_URL = "https://github.com/anagrambuild/swig-protocol-sdk";

/** How many payments fit in a limit. */
function Payments({ picture, role }: { readonly picture: LimitPicture; readonly role: SavedRole }) {
  const { allowance, pieces } = picture;
  const [first] = pieces;
  const count = pieces.filter(({ amount }) => amount === first?.amount).length;
  if (first === undefined || count === 1) return null;
  const what = role.form.kind === "stake" ? "stakes" : "payments";
  const next = count === 2 ? "3rd" : `${count + 1}th`;
  return (
    <>
      <Pieces picture={picture} paidId={null} isLive={false} />
      <p className="soft">
        Enough for {count} {what} of {formatIn(allowance, first.amount)}. Your swig refuses the{" "}
        {next}.
      </p>
    </>
  );
}

interface LinesProps {
  readonly name: string;
  readonly children: readonly string[];
}

/** One name, and what goes with it. */
function Lines({ name, children }: LinesProps) {
  if (children.length === 0) return null;
  return (
    <div>
      <dt>{name}</dt>
      {children.map((line) => (
        <dd key={line}>{line}</dd>
      ))}
    </div>
  );
}

interface AppRoleProps {
  /** The swig with this role in it, and nothing used up. */
  readonly wallet: OpenWallet;
  readonly role: SavedRole;
  readonly app: AppId;
}

/** What it will do, also while there is nothing yet to take it from. */
function describeWish(wallet: OpenWallet, { id, form }: SavedRole): string | null {
  const composed = compose(wallet.saved, wallet.view, id, form);
  if (composed.kind === "ready") return capitalize(describeAction(wallet, id, composed.action));
  // It gets these once it is in.
  if (form.kind === "sendFromSubAccount") return `Take ${form.amount} SOL from the sub-account`;
  return form.kind === "drawFromVault" ? `Draw ${form.amount} SOL from the vault` : null;
}

/** All that an app may do, in a few lines. */
function AppRole({ wallet, role, app }: AppRoleProps) {
  const { saved, view } = wallet;
  const { id, every } = role;
  const { hasSubAccount } = appOf(app);
  const onChain = view.roles.find((entry) => entry.id === id);
  const session = onChain?.session ?? null;
  const untouched = { ...wallet, slot: saved.start.slot, receipts: [] };
  const { allowance } = mainLimitOf(untouched, role, untouched.slot);
  // It gets a sub-account once it is in. That is all it can ever spend.
  const most = hasSubAccount
    ? formatAsset(SUB_ACCOUNT_LAMPORTS, null)
    : allowance && describeLimit(allowance);
  const [number, ...rest] = most?.split(" ") ?? [];
  const picture = hasSubAccount ? null : limitPictureOf(untouched, role);
  const wish = describeWish(wallet, role);
  // What makes the payments possible is for developers. It never lets an app take more.
  const rights = role.permissions.filter((permission) => permission.kind !== "programCurated");
  // The examples name the limit that their payments count against first.
  const main = rights.find((permission) => toSpendLimit(permission) !== null);
  const spend = main === undefined ? null : toSpendLimit(main);
  const isStake = (permission: Permission) => toSpendLimit(permission)?.family === "stake";
  // The number above already says how much it may stake, or draw from another program.
  const others = rights.filter(
    (permission) =>
      permission !== main && !isStake(permission) && permission.kind !== "programScope",
  );
  return (
    <>
      {most !== null && (
        <div className="big-limit">
          <p>
            <strong>{number}</strong> {rest.join(" ")}, at most
          </p>
          {picture !== null && <Payments picture={picture} role={role} />}
          {hasSubAccount && <p className="soft">In a sub-account, apart from the rest</p>}
        </div>
      )}
      {onChain !== undefined && isUnlimited(onChain) && (
        <div className="big-limit">
          <p>
            <strong>No limit</strong>
          </p>
        </div>
      )}
      <dl className="role-lines">
        {every !== null && wish !== null && (
          <Lines name="It wants to">{[`${wish} every ${every}, without asking again`]}</Lines>
        )}
        <Lines name={main === undefined ? "It may" : "It may also"}>
          {others.map((permission) => describeRight(saved, permission))}
        </Lines>
        {session !== null && (
          <Lines name="One approval lasts">{[describeSlots(session.maxSlots)]}</Lines>
        )}
        {spend !== null && spend.family !== "stake" && !rights.some(isStake) && (
          <Lines name="The money goes to">
            {[spend.destination === null ? "Anyone it picks" : `Only ${recipientOf(saved, spend)}`]}
          </Lines>
        )}
        <Lines name="Your swig refuses">{["Everything else"]}</Lines>
        <Lines name="It ends">{["When you remove it, any time you like"]}</Lines>
      </dl>
    </>
  );
}

interface DevelopersProps {
  readonly wallet: OpenWallet;
  readonly role: SavedRole;
}

/** The same role in the program's own words, and where to go from here. */
export function Developers({ wallet, role }: DevelopersProps) {
  const session = wallet.view.roles.find((entry) => entry.id === role.id)?.session ?? null;
  // While it is put together, the same one can be in there twice.
  const rights = new Map(
    role.permissions.map((permission) => [
      describeRight(wallet.saved, permission),
      infoOf(permission.kind).onChain,
    ]),
  );
  return (
    <details className="developers">
      <summary>For developers</summary>
      <ul>
        {[...rights].map(([right, onChain]) => (
          <li key={right}>
            <code>{onChain}</code> {right}
          </li>
        ))}
        <li>
          Signs with {keyInfoOf(role.key.kind).title}
          {session !== null && `, once for up to ${describeSlots(session.maxSlots)}`}
        </li>
        <li>
          The Swig program on Solana checks every transaction:{" "}
          <code>{SWIG_PROGRAM.toBase58()}</code>
        </li>
        <li>
          <a className="link" href={SDK_URL} target="_blank" rel="noreferrer">
            Build it with the Swig SDK
          </a>
        </li>
      </ul>
    </details>
  );
}

interface ApprovalProps {
  readonly wallet: OpenWallet;
  readonly draft: RoleDraft;
  readonly app: AppId;
}

/** An app asks for its role, or for another one. Take it or leave it. */
export function Approval({ wallet, draft, app }: ApprovalProps) {
  const isSigning = useSigning(draft.id);
  const { roleId, name } = draft;
  const asked = withDraft(wallet, draft);
  const role = asked.saved.roles.at(-1);
  const current = wallet.saved.roles.find((entry) => entry.id === roleId);
  const { allowance } =
    current === undefined ? { allowance: null } : mainLimitOf(wallet, current, wallet.view.slot);
  if (role === undefined) return null;
  return (
    <Popup titleId={TITLE_ID} onClose={hideRole}>
      <header style={appColor(app, roleId)}>
        <AppTile
          id={app}
          roleId={roleId}
          {...(isSigning ? { onSigned: () => approve(draft.id) } : {})}
        />
        <h2 id={TITLE_ID}>
          {roleId === null ? `Add ${name} to your swig?` : `Let ${name} take another amount?`}
          <small>{appOf(app).about}</small>
        </h2>
      </header>
      <div style={appColor(app, roleId)}>
        <AppRole wallet={asked} role={role} app={app} />
      </div>
      {allowance !== null && <p className="soft">Until now it was {describeLimit(allowance)}.</p>}
      <ApproveBar wallet={wallet} draft={draft} />
      <Developers wallet={asked} role={role} />
    </Popup>
  );
}

interface RoleCardProps {
  readonly wallet: OpenWallet;
  readonly role: SavedRole;
  readonly app: AppId;
}

/** The role of an app that is in the swig, to look at. */
export function RoleCard({ wallet, role, app }: RoleCardProps) {
  const untouched = withDraft(wallet, draftFrom(wallet, role.id));
  return (
    <Popup titleId={TITLE_ID} onClose={hideRole}>
      <header style={appColor(app, role.id)}>
        <AppTile id={app} roleId={role.id} />
        <h2 id={TITLE_ID}>
          The role of {role.name}
          <small>{appOf(app).about}</small>
        </h2>
      </header>
      <div style={appColor(app, role.id)}>
        <AppRole wallet={untouched} role={role} app={app} />
      </div>
      <footer className="popup-buttons">
        <button type="button" className="button primary large" onClick={hideRole}>
          Done
        </button>
      </footer>
      <Developers wallet={wallet} role={role} />
    </Popup>
  );
}
