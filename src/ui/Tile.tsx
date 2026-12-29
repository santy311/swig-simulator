import {
  Blocks,
  Bot,
  Calculator,
  ChartCandlestick,
  CodeXml,
  CreditCard,
  FingerprintPattern,
  Gamepad2,
  Gem,
  KeyRound,
  type LucideIcon,
  ShoppingBag,
  Smartphone,
  Sprout,
  TrendingUp,
  UserCog,
  UserRound,
  Vault,
  Wallet,
} from "lucide-react";
import { ViewTransition } from "react";
import type { AppId } from "../app/examples.ts";
import type { ControlId } from "../app/story.ts";
import { appColor } from "./roleColor.ts";

const CONTROL_ICONS: Record<ControlId, LucideIcon> = {
  passkey: FingerprintPattern,
  social: UserRound,
  ethereum: Gem,
  solana: Wallet,
  program: Blocks,
};

const APP_ICONS: Record<AppId, LucideIcon> = {
  grow: TrendingUp,
  arcade: Gamepad2,
  own: CodeXml,
  agent: Bot,
  shop: ShoppingBag,
  phone: Smartphone,
  staker: Sprout,
  desk: CreditCard,
  trader: ChartCandlestick,
  keeper: Vault,
  accountant: Calculator,
  admin: UserCog,
  recovery: KeyRound,
};

interface ControlTileProps {
  readonly id: ControlId;
  readonly isBig?: boolean;
  /** Draws a ring around it, once. */
  readonly onSigned?: () => void;
}

/** The owner's key. */
export function ControlTile({ id, isBig = false, onSigned }: ControlTileProps) {
  const Icon = CONTROL_ICONS[id];
  return (
    <span className="tile" data-big={isBig}>
      <Icon aria-hidden />
      {onSigned !== undefined && <Ring onDrawn={onSigned} />}
    </span>
  );
}

/** Glides from one screen to the next. There can only be one of them on each. */
export function GlidingControlTile(props: ControlTileProps) {
  return (
    <ViewTransition name={`control-${props.id}`} default="none" share="auto">
      <ControlTile {...props} />
    </ViewTransition>
  );
}

function Ring({ onDrawn }: { readonly onDrawn: () => void }) {
  return (
    <svg className="ring" viewBox="0 0 100 100" aria-hidden onAnimationEnd={onDrawn}>
      <rect x="2" y="2" width="96" height="96" rx="30" pathLength="1" />
    </svg>
  );
}

interface RoleIconProps {
  /** Null for the owner. */
  readonly app: AppId | null;
  readonly control: ControlId;
}

export function RoleIcon({ app, control }: RoleIconProps) {
  const Icon = app === null ? CONTROL_ICONS[control] : APP_ICONS[app];
  return <Icon aria-hidden />;
}

interface AppTileProps {
  readonly id: AppId;
  /** Null while it is only asking. */
  readonly roleId: number | null;
  readonly onSigned?: () => void;
}

export function AppTile({ id, roleId, onSigned }: AppTileProps) {
  const Icon = APP_ICONS[id];
  return (
    <span className="tile" data-colored style={appColor(id, roleId)}>
      <Icon aria-hidden />
      {onSigned !== undefined && <Ring onDrawn={onSigned} />}
    </span>
  );
}

/** Glides from the list of apps into the swig. Your own app stays in the list, so it cannot. */
export function GlidingAppTile({ id, roleId }: Omit<AppTileProps, "onSigned">) {
  const tile = <AppTile id={id} roleId={roleId} />;
  if (id === "own") return tile;
  return (
    <ViewTransition name={`app-${id}`} default="none" share="auto">
      {tile}
    </ViewTransition>
  );
}
