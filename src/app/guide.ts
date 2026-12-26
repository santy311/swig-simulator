import { readClock } from "../chain/connection.ts";
import { SLOTS_PER_MONTH } from "../chain/duration.ts";
import { type Action, ActionError } from "../swig/actions.ts";
import { refillsAt } from "../swig/permissions.ts";
import type { WalletView } from "../swig/wallet.ts";
import { type Composed, compose, nextForm, resolveRecipient, type TryForm } from "./composer.ts";
import type { Habit, SavedRole, SavedWallet } from "./saved.ts";
import {
  moveClock,
  openWallet,
  perform,
  show,
  showNow,
  skipTurn,
  useSimulator,
  whileBusy,
} from "./store.ts";
import { isHacked, nextMonthStart, type Turn, turnsAfter } from "./story.ts";

const { getState, setState } = useSimulator;

// What a role tries

export function changeHabit(roleId: number, patch: Partial<Habit>): void {
  const { saved, view } = openWallet();
  const roles = saved.roles.map((role) => (role.id === roleId ? { ...role, ...patch } : role));
  show({ ...saved, roles }, view);
}

export function changeForm(roleId: number, patch: Partial<TryForm>): void {
  const role = openWallet().saved.roles.find((entry) => entry.id === roleId);
  if (role !== undefined) changeHabit(roleId, { form: { ...role.form, ...patch } });
}

/** Tries it once, now. */
export function tryNow(roleId: number): Promise<void> {
  return whileBusy("Sending", async () => {
    const { saved, view } = openWallet();
    const role = saved.roles.find((entry) => entry.id === roleId);
    if (role === undefined) return;
    const composed = compose(saved, view, roleId, nextForm(role, view));
    if (composed.kind === "ready") await perform(roleId, composed.action);
    showNow();
  });
}

// The slider

/** Time also passes while nobody touches the app, so measure from the chain's own clock. */
async function moveTo(slot: bigint): Promise<void> {
  await moveClock(slot - (await readClock()).slot);
}

/**
 * Puts the slider back to its start: the start of the next month, or of the one after when a limit
 * that counts from its first payment is not full again by then.
 */
export async function startTimeline(): Promise<void> {
  const { slot } = await readClock();
  const start = nextMonthStart(slot);
  const refills = openWallet().view.roles.flatMap((role) =>
    role.permissions.map((granted) => refillsAt(granted, slot)),
  );
  // Windows of more than a month are not worth waiting for.
  const isLate = refills.some(
    (at) => at !== null && at > start && at <= slot + SLOTS_PER_MONTH + 1n,
  );
  await moveTo(isLate ? start + SLOTS_PER_MONTH : start);
  const { saved, view } = openWallet();
  show({ ...saved, start: { slot: view.slot, view } }, view);
  setState({ moment: 0n });
}

export function playAgain(): Promise<void> {
  return whileBusy("Starting again", startTimeline);
}

/** A thief does not stop at the usual amount. */
function theft(saved: SavedWallet, view: WalletView, { form }: SavedRole): Composed {
  const to = resolveRecipient(saved, view, form.recipient);
  if (to === null) return { kind: "incomplete", hint: "There is nowhere to send it." };
  const holding = view.tokens.find(({ token }) => token.mint === form.asset);
  const action: Action =
    holding === undefined
      ? { kind: "sendSol", amount: view.lamports - view.reserve, to }
      : { kind: "sendToken", token: holding.token, amount: holding.amount ?? 0n, to };
  return { kind: "ready", action };
}

/** False when the wallet was closed, which ends the story. */
async function takeTurn({ role, week }: Turn): Promise<boolean> {
  const { saved, view } = openWallet();
  const isTheft = isHacked(role, week);
  const composed = isTheft ? theft(saved, view, role) : compose(saved, view, role.id, role.form);
  if (composed.kind === "incomplete") {
    skipTurn(role.id, composed.hint);
    return true;
  }
  try {
    return !(await perform(role.id, composed.action, isTheft)).isClosed;
  } catch (error) {
    // It could not even be written as a transaction, for example without a session.
    if (!(error instanceof ActionError)) throw error;
    skipTurn(role.id, error.message);
    return true;
  }
}

/**
 * Moves the slider. Going back only shows an earlier moment. Going forward happens on the chain:
 * time moves, and everybody tries what they do on the way. The slider can move on meanwhile.
 */
export function slideTo(moment: bigint): Promise<void> {
  setState({ moment });
  return whileBusy("Simulating", async () => {
    for (;;) {
      const { saved, view } = openWallet();
      const until = saved.start.slot + getState().moment;
      const [next] = turnsAfter(saved, view.slot);
      if (next !== undefined && next.slot <= until) {
        await moveTo(next.slot);
        if (!(await takeTurn(next))) return;
      } else if (view.slot < until) {
        await moveTo(until);
      } else {
        return;
      }
    }
  });
}

/** Lets time pass until something may work again. */
export async function skipAhead(slots: bigint): Promise<void> {
  // Counted from now. The swig on screen may have been read a while ago.
  const { slot } = await readClock();
  return slideTo(slot - openWallet().saved.start.slot + slots);
}
