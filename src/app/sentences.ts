import { describePace, describeSlots, describeWindow } from "../chain/duration.ts";
import type { Action } from "../swig/actions.ts";
import type { Permission } from "../swig/permissions.ts";
import type { SubAccountRef, Token, WalletView } from "../swig/wallet.ts";
import { infoOf } from "./catalog.ts";
import { appOf } from "./examples.ts";
import type { Attempted } from "./explain.ts";
import { formatAsset, shorten } from "./format.ts";
import { type SpendLimit, spendOf, toSpendLimit } from "./limits.ts";
import {
  addressName,
  roleName,
  subAccountName,
  tokenAccountOwner,
  tokenOf,
  whom,
} from "./names.ts";
import type { SavedRole, SavedWallet } from "./saved.ts";

/** Its number only matters when there is more than one. */
function subAccountIn(view: WalletView, sub: SubAccountRef): string {
  return view.subAccounts.length > 1 ? subAccountName(sub) : "the sub-account";
}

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
      return `change what ${whom(saved, action.roleId)} may do`;
    case "removeRole":
      return `remove ${whom(saved, action.roleId)}`;
    case "replaceKey":
      return `give ${whom(saved, action.roleId)} a new key`;
    case "createSubAccount":
      return `open a sub-account (version ${action.version})`;
    case "sendFromSubAccount":
      if (action.to === role?.address) {
        return `take ${formatAsset(action.amount, null)} from ${subAccountIn(view, action.from)}`;
      }
      return `send ${formatAsset(action.amount, null)} from ${subAccountIn(view, action.from)} to ${who(action.to)}`;
    case "withdrawFromSubAccount":
      return `move ${formatAsset(action.amount, null)} from ${subAccountIn(view, action.from)} back to your swig`;
    case "toggleSubAccount":
      return `${action.enabled ? "resume" : "pause"} ${subAccountIn(view, action.target)}`;
    case "closeSubAccount":
      return `close ${subAccountIn(view, action.target)}`;
    case "lock":
      return `hold ${formatAsset(action.amount, action.token)} for ${describeSlots(action.slots)}`;
    case "releaseLock": {
      const lock = view.locks.find((entry) => entry.id === action.lockId);
      if (lock === undefined) return "release a hold";
      const token = lock.mint === null ? null : tokenOf(saved, lock.mint);
      return `release the hold on ${formatAsset(lock.amount, token)}`;
    }
    case "setRentClaimer":
      return `send freed rent to ${who(action.to)}`;
    case "closeTokenAccount":
      return `close the ${action.token.symbol} account`;
    case "closeWallet":
      return "close your swig";
  }
}

/** "send 0.5 SOL" becomes "Send 0.5 SOL", for a button. */
export function capitalize(sentence: string): string {
  return sentence.replace(/^\w/, (letter) => letter.toUpperCase());
}

function tokenOfLimit(saved: SavedWallet, limit: SpendLimit): Token | null {
  return limit.family === "token" ? tokenOf(saved, limit.mint) : null;
}

/** Null for a limit that may pay anyone. */
export function recipientOf(saved: SavedWallet, limit: SpendLimit): string | null {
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
      return "Call the basic programs";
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
