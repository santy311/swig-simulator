import type { CSSProperties } from "react";
import type { AppId } from "../app/examples.ts";

/** Which hue of the styles an app has. */
const APP_HUES: Record<Exclude<AppId, "own">, number> = {
  grow: 2,
  arcade: 6,
  agent: 0,
  shop: 1,
  phone: 4,
  staker: 5,
  desk: 3,
  trader: 1,
  keeper: 3,
  accountant: 0,
  admin: 6,
  recovery: 4,
};
/** For apps of your own: none of the colors of the apps that are always in the list. */
const OWN_HUES = [4, 3, 5];

function hueOf(app: AppId | null, roleId: number | null): string {
  if (app === null) return "other";
  if (app !== "own") return String(APP_HUES[app]);
  // Every app of your own gets its color once it is in.
  return String((roleId === null ? null : OWN_HUES[roleId % OWN_HUES.length]) ?? "other");
}

/** An app has one color everywhere: on its page, in the swig and in the three months. */
export function appColor(app: AppId | null, roleId: number | null): CSSProperties {
  const hue = hueOf(app, roleId);
  return { "--role": `var(--hue-${hue})`, "--on-role": `var(--on-hue-${hue})` } as CSSProperties;
}
