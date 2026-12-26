import { describePace, describeSlots, describeWindow } from "../chain/duration.ts";
import type { Action } from "../swig/actions.ts";
import type { Permission } from "../swig/permissions.ts";
import type { Token } from "../swig/wallet.ts";
import { infoOf } from "./catalog.ts";
import { appOf } from "./examples.ts";
import type { Attempted } from "./explain.ts";
import { formatAsset, shorten } from "./format.ts";
import { type SpendLimit, spendOf, toSpendLimit } from "./limits.ts";
import { addressName, roleName, subAccountName, tokenAccountOwner, tokenOf } from "./names.ts";
import type { SavedRole, SavedWallet } from "./saved.ts";

/** Money a role sends to its own address: it takes it. */
export function isTake(role: SavedRole | undefined, action: Action): boolean {
  const isSend = action.kind === "sendSol" || action.kind === "sendToken";
  return isSend && role?.address === action.to;
}

/** Reads after "wants to": "send 0.5 SOL to Bob". */
export function describeAction(
  { saved, view }: Pick<Attempted, "saved" | "view">,
  roleId: number,
  action: Action,
): string {
  const who = (address: string) => addressName(saved, view, address);
  const role = saved.roles.find((entry) => entry.id === roleId);
  const spend = spendOf(action);
  if (role?.app != null && spend !== null && isTake(role, action)) {
    return `${appOf(role.app).takes} ${formatAsset(spend.amount, spend.token)}`;
  }
  switch (action.kind) {
    case "sendSol":
      return `send ${formatAsset(action.amount, null)} to ${who(action.to)}`;
    case "sendToken":
      return `send ${formatAsset(action.amount, action.token)} to ${who(action.to)}`;
    case "memo":
      return "call the Memo program";
    case "stake":
      return `stake ${formatAsset(action.amount, null)}`;
    case "unstake":
      return `unstake stake ${action.index + 1}`;
    case "withdrawStake":
      return `withdraw ${formatAsset(action.amount, null)} from stake ${action.index + 1}`;
    case "drawFromVault":
      return `draw ${formatAsset(action.amount, null)} from the vault`;
    case "startSession":
      return `start a session for ${describeSlots(action.slots)}`;
    case "addRole":
      return "add a role";
    case "updateRole":
      return `change what ${roleName(saved, action.roleId)} may do`;
    case "removeRole":
      return `remove ${roleName(saved, action.roleId)}`;
    case "replaceKey":
      return `give ${roleName(saved, action.roleId)} a new key`;
    case "createSubAccount":
      return `open a sub-account (version ${action.version})`;
    case "sendFromSubAccount":
      if (action.to === role?.address) {
        return `take ${formatAsset(action.amount, null)} from ${subAccountName(action.from)}`;
      }
      return `send ${formatAsset(action.amount, null)} from ${subAccountName(action.from)} to ${who(action.to)}`;
    case "withdrawFromSubAccount":
      return `move ${formatAsset(action.amount, null)} from ${subAccountName(action.from)} back to the wallet`;
    case "toggleSubAccount":
      return `${action.enabled ? "resume" : "pause"} ${subAccountName(action.target)}`;
    case "closeSubAccount":
      return `close ${subAccountName(action.target)}`;
    case "lock":
      return `hold ${formatAsset(action.amount, action.token)} for ${describeSlots(action.slots)}`;
    case "releaseLock":
      return `release hold ${action.lockId}`;
    case "setRentClaimer":
      return `send freed rent to ${who(action.to)} from now on`;
    case "closeTokenAccount":
      return `close the ${action.token.symbol} account`;
    case "closeWallet":
      return "close the wallet";
  }
}

/** "send 0.5 SOL" becomes "Send 0.5 SOL", for a button. */
export function capitalize(sentence: string): string {
  return sentence.replace(/^\w/, (letter) => letter.toUpperCase());
}

/** "send 0.5 SOL" becomes "sends 0.5 SOL". Every verb above follows the rule. */
export function thirdPerson(sentence: string): string {
  return sentence.replace(/^\w+/, "$&s");
}

function tokenOfLimit(saved: SavedWallet, limit: SpendLimit): Token | null {
  return limit.family === "token" ? tokenOf(saved, limit.mint) : null;
}

/** Null for a limit that may pay anyone. */
function recipientOf(saved: SavedWallet, limit: SpendLimit): string | null {
  if (limit.family === "stake" || limit.destination === null) return null;
  const token = tokenOfLimit(saved, limit);
  const contact =
    token === null
      ? saved.contacts.find((entry) => entry.address === limit.destination)
      : tokenAccountOwner(saved.contacts, token, limit.destination);
  return contact?.name ?? shorten(limit.destination);
}

/** "2 SOL a day to Bob": a permission in a few words, for receipts and hints. */
export function describePermission(saved: SavedWallet, permission: Permission): string {
  const limit = toSpendLimit(permission);
  if (limit !== null) {
    const amount = formatAsset(limit.amount, tokenOfLimit(saved, limit));
    const per = limit.window === null ? "in total" : `every ${describeWindow(limit.window)}`;
    if (limit.family === "stake") return `${amount} of staking ${per}`;
    const recipient = recipientOf(saved, limit);
    return recipient === null ? `${amount} ${per}` : `${amount} ${per} to ${recipient}`;
  }
  return infoOf(permission.kind).title;
}

/** "Spend up to 100 USDC a month": exactly what a permission of an example lets it do. */
export function describeRight(saved: SavedWallet, permission: Permission): string {
  const limit = toSpendLimit(permission);
  if (limit !== null) {
    const amount = formatAsset(limit.amount, tokenOfLimit(saved, limit));
    const most = `up to ${amount} ${limit.window === null ? "in total" : describePace(limit.window)}`;
    if (limit.family === "stake") return `Stake ${most}`;
    const recipient = recipientOf(saved, limit);
    return recipient === null ? `Spend ${most}` : `Send ${most}, only to ${recipient}`;
  }
  switch (permission.kind) {
    case "programCurated":
      return "Call the System, Token and Stake programs";
    case "programScope": {
      // The examples only ask for this about the vault.
      if (permission.limit.kind !== "recurring") return "Draw from the vault";
      const { amount, window } = permission.limit;
      return `Draw up to ${formatAsset(amount, null)} ${describePace(window)} from the vault`;
    }
    case "manageLocks":
      return `Put money on hold for up to ${describeSlots(permission.maxSlots)}`;
    case "subAccountV2Create":
      return "Open its own sub-accounts";
    case "subAccountV2All":
      return `Do anything with sub-account ${permission.subAccountId}`;
    case "allButManageAuthority":
      return "Do anything, except manage roles";
    case "manageAuthority":
      return "Add, change and remove roles";
    case "replaceAuthority":
      return permission.roleId === 0
        ? "Replace your key"
        : `Replace the key of ${roleName(saved, permission.roleId)}`;
    default:
      return infoOf(permission.kind).title;
  }
}
