import type { CSSProperties } from "react";
import type { AppId } from "../app/examples.ts";
import type { SavedRole } from "../app/saved.ts";

/** Which `--hue` an app has. Hue 7 is too close to the red of a refusal. */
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
const OWN_HUES = 6;

function hueOf(app: AppId | null, roleId: number | null): string {
  if (app === null) return "var(--hue-0)";
  if (app !== "own") return `var(--hue-${APP_HUES[app]})`;
  // Every app of your own gets its color once it is in.
  return roleId === null ? "var(--hue-other)" : `var(--hue-${((roleId - 1) % OWN_HUES) + 1})`;
}

/** An app has one color everywhere: on its page, in the swig and in the history. */
export function appColor(app: AppId | null, roleId: number | null): CSSProperties {
  return { "--role": hueOf(app, roleId) } as CSSProperties;
}

/** Lets everything inside an element find a role's color by its id. */
export function swigColors(roles: readonly SavedRole[]): CSSProperties {
  return Object.fromEntries(
    roles.map((role) => [`--role-${role.id}`, hueOf(role.app, role.id)]),
  ) as CSSProperties;
}

/** Gray for a role that is gone. */
export function roleColor(roleId: number): CSSProperties {
  return { "--role": `var(--role-${roleId}, var(--hue-other))` } as CSSProperties;
}
