import { Keypair, PublicKey } from "@solana/web3.js";
import { SLOTS_PER_UNIT } from "../chain/duration.ts";
import type { Action } from "../swig/actions.ts";
import { createKey } from "../swig/keys.ts";
import type { SubAccountRef, SubAccountView, Token, WalletView } from "../swig/wallet.ts";
import { decimalsOf, parseAmount, symbolOf } from "./format.ts";
import type { SavedRole, SavedWallet } from "./saved.ts";

export type TryKind =
  | "send"
  | "memo"
  | "startSession"
  | "stake"
  | "unstake"
  | "withdrawStake"
  | "drawFromVault"
  | "createSubAccount"
  | "sendFromSubAccount"
  | "withdrawFromSubAccount"
  | "toggleSubAccount"
  | "closeSubAccount"
  | "lock"
  | "releaseLock"
  | "removeRole"
  | "replaceKey"
  | "setRentClaimer"
  | "closeTokenAccount"
  | "closeWallet";

export const TRY_GROUPS: readonly {
  readonly title: string;
  readonly options: readonly { readonly kind: TryKind; readonly label: string }[];
}[] = [
  {
    title: "Spend",
    options: [
      { kind: "send", label: "Send" },
      { kind: "memo", label: "Call the Memo program" },
      { kind: "drawFromVault", label: "Draw from the vault" },
      { kind: "startSession", label: "Start a session" },
    ],
  },
  {
    title: "Stake",
    options: [
      { kind: "stake", label: "Stake" },
      { kind: "unstake", label: "Unstake" },
      { kind: "withdrawStake", label: "Withdraw stake" },
    ],
  },
  {
    title: "Sub-accounts",
    options: [
      { kind: "createSubAccount", label: "Open a sub-account" },
      { kind: "sendFromSubAccount", label: "Send from" },
      { kind: "withdrawFromSubAccount", label: "Move back from" },
      { kind: "toggleSubAccount", label: "Pause or resume" },
      { kind: "closeSubAccount", label: "Close" },
    ],
  },
  {
    title: "Money on hold",
    options: [
      { kind: "lock", label: "Hold" },
      { kind: "releaseLock", label: "Release the hold on" },
    ],
  },
  {
    title: "Your swig",
    options: [
      { kind: "removeRole", label: "Remove" },
      { kind: "replaceKey", label: "Replace the key of" },
      { kind: "setRentClaimer", label: "Give freed rent to" },
      { kind: "closeTokenAccount", label: "Close the account for" },
      { kind: "closeWallet", label: "Close your swig" },
    ],
  },
];

/** What the person has typed. One flat form, so switching the action keeps the amount and so on. */
export interface TryForm {
  readonly kind: TryKind;
  /** A mint, or null for SOL. */
  readonly asset: string | null;
  readonly amount: string;
  /** A contact's name or any address. */
  readonly recipient: string;
  readonly duration: bigint;
  readonly targetRoleId: number;
  readonly stakeIndex: number;
  readonly lockId: number;
  /** "2:0" is version 2, number 0. */
  readonly subAccount: string;
  readonly subAccountVersion: 1 | 2;
}

export const EMPTY_FORM: TryForm = {
  kind: "send",
  asset: null,
  amount: "0.5",
  recipient: "Bob",
  duration: SLOTS_PER_UNIT.hours,
  targetRoleId: 1,
  stakeIndex: 0,
  lockId: 0,
  subAccount: "",
  subAccountVersion: 2,
};

export type Composed =
  | { readonly kind: "ready"; readonly action: Action }
  /** Something still has to be filled in, or there is nothing to do this to. */
  | { readonly kind: "incomplete"; readonly hint: string };

/** Not every text that looks like an address is one: it also has to have the right length. */
export function isAddress(text: string): boolean {
  try {
    new PublicKey(text);
    return true;
  } catch {
    return false;
  }
}

export function resolveRecipient(
  saved: SavedWallet,
  view: WalletView,
  text: string,
): string | null {
  const wanted = text.trim();
  const contact = saved.contacts.find((entry) => entry.name.toLowerCase() === wanted.toLowerCase());
  if (contact !== undefined) return contact.address;
  const sub = view.subAccounts.find((entry) => subAccountKey(entry) === wanted);
  if (sub !== undefined) return sub.address;
  return isAddress(wanted) ? wanted : null;
}

export function subAccountKey(ref: SubAccountRef): string {
  return `${ref.version}:${ref.id}`;
}

/** The chosen sub-account, or the first one while nothing valid is chosen. */
export function chosenSubAccount(view: WalletView, form: TryForm): SubAccountView | null {
  const chosen = view.subAccounts.find((entry) => subAccountKey(entry) === form.subAccount);
  return chosen ?? view.subAccounts[0] ?? null;
}

/** What a role does next. One that signs with sessions first starts one by itself. */
export function nextForm({ id, form }: SavedRole, view: WalletView): TryForm {
  const session = view.roles.find((role) => role.id === id)?.session ?? null;
  const isOver = session !== null && (session.key === null || session.expiresAt < view.slot);
  return isOver ? { ...form, kind: "startSession" } : form;
}

/** What the amount is of. Null is SOL: only what is sent or held can be a token. */
function assetOf({ tokens }: SavedWallet, { kind, asset }: TryForm): Token | null {
  if (kind !== "send" && kind !== "lock") return null;
  return tokens.find((token) => token.mint === asset) ?? null;
}

/** Null while what was typed is not an amount. */
export function typedAmount(saved: SavedWallet, form: TryForm): bigint | null {
  return parseAmount(form.amount, decimalsOf(assetOf(saved, form)));
}

const hint = (text: string): Composed => ({ kind: "incomplete", hint: text });
const ready = (action: Action): Composed => ({ kind: "ready", action });

/** Turns the form into an action. `sessionSecret` and new keys are made fresh each time. */
export function compose(
  saved: SavedWallet,
  view: WalletView,
  roleId: number,
  form: TryForm,
): Composed {
  const token = saved.tokens.find((entry) => entry.mint === form.asset) ?? null;
  const amount = typedAmount(saved, form);
  const recipient = resolveRecipient(saved, view, form.recipient);
  const sub = chosenSubAccount(view, form);
  const needAmount = hint(`Type an amount of ${symbolOf(assetOf(saved, form))}.`);
  const needRecipient = hint("Pick a recipient, or paste an address.");
  const needSubAccount = hint("There is no sub-account yet. Open one first.");
  const hasAmount = amount !== null && amount > 0n;
  const target = saved.roles.find((role) => role.id === form.targetRoleId);
  const isAlone = saved.roles.length === 1;
  const needRole = hint(isAlone ? "Nobody else is in your swig yet." : "That role is gone.");

  switch (form.kind) {
    case "send":
      if (!hasAmount) return needAmount;
      if (recipient === null) return needRecipient;
      return ready(
        token === null
          ? { kind: "sendSol", amount, to: recipient }
          : { kind: "sendToken", token, amount, to: recipient },
      );
    case "memo":
      return ready({ kind: "memo", text: "Hello from the Swig simulator" });
    case "drawFromVault":
      if (view.vault === null) return hint("There is no vault yet. Open one under your balance.");
      return hasAmount ? ready({ kind: "drawFromVault", amount }) : needAmount;
    case "startSession": {
      const role = view.roles.find((entry) => entry.id === roleId);
      if (role?.session == null) return hint("This role signs directly, without sessions.");
      const sessionSecret = Buffer.from(Keypair.generate().secretKey).toString("hex");
      return ready({ kind: "startSession", slots: form.duration, sessionSecret });
    }
    case "stake":
      return hasAmount ? ready({ kind: "stake", amount, index: saved.stakeCount }) : needAmount;
    case "unstake":
    case "withdrawStake": {
      const stake = view.stakes.find((entry) => entry.index === form.stakeIndex) ?? view.stakes[0];
      if (stake === undefined) return hint("Nothing is staked yet.");
      if (form.kind === "unstake") return ready({ kind: "unstake", index: stake.index });
      if (!hasAmount) return needAmount;
      return ready({ kind: "withdrawStake", index: stake.index, amount });
    }
    case "createSubAccount":
      return ready({ kind: "createSubAccount", version: form.subAccountVersion });
    case "sendFromSubAccount":
      if (sub === null) return needSubAccount;
      if (!hasAmount) return needAmount;
      if (recipient === null) return needRecipient;
      return ready({ kind: "sendFromSubAccount", from: sub, amount, to: recipient });
    case "withdrawFromSubAccount":
      if (sub === null) return needSubAccount;
      return hasAmount ? ready({ kind: "withdrawFromSubAccount", from: sub, amount }) : needAmount;
    case "toggleSubAccount":
      if (sub === null) return needSubAccount;
      return ready({ kind: "toggleSubAccount", target: sub, enabled: !sub.enabled });
    case "closeSubAccount":
      return sub === null ? needSubAccount : ready({ kind: "closeSubAccount", target: sub });
    case "lock":
      if (!hasAmount) return needAmount;
      return ready({ kind: "lock", token, amount, slots: form.duration });
    case "releaseLock": {
      const lock = view.locks.find((entry) => entry.id === form.lockId) ?? view.locks[0];
      if (lock === undefined) return hint("Nothing is on hold.");
      return ready({ kind: "releaseLock", lockId: lock.id });
    }
    case "removeRole":
      if (target === undefined) return needRole;
      return ready({ kind: "removeRole", roleId: target.id });
    case "replaceKey": {
      if (target === undefined) return needRole;
      // The program only takes a new key of the same type.
      const key = createKey(target.key.kind);
      if (key.kind === "program") return hint("Another program approves for it. There is no key.");
      return ready({ kind: "replaceKey", roleId: target.id, key });
    }
    case "setRentClaimer":
      return recipient === null ? needRecipient : ready({ kind: "setRentClaimer", to: recipient });
    case "closeTokenAccount": {
      const closing = token ?? saved.tokens[0];
      if (closing === undefined) return hint("Your swig has no token accounts.");
      if (recipient === null) return needRecipient;
      return ready({ kind: "closeTokenAccount", token: closing, to: recipient });
    }
    case "closeWallet":
      return recipient === null ? needRecipient : ready({ kind: "closeWallet", to: recipient });
  }
}
