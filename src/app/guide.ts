import { readChain, readClock, restoreChain } from "../chain/connection.ts";
import { SLOTS_PER_MONTH } from "../chain/duration.ts";
import { TooLargeError } from "../chain/transactions.ts";
import { type Action, ActionError } from "../swig/actions.ts";
import { refillsAt } from "../swig/permissions.ts";
import type { WalletView } from "../swig/wallet.ts";
import { type Composed, compose, nextForm, resolveRecipient, type TryForm } from "./composer.ts";
import type { Habit, SavedRole, SavedWallet } from "./saved.ts";
import {
  MOVING_TIME,
  moveClock,
  openWallet,
  perform,
  preview,
  readWallet,
  save,
  show,
  showNow,
  signerOf,
  skipTurn,
  useSimulator,
  whileBusy,
  whileIdle,
} from "./store.ts";
import { END, isHacked, nextStart, type Turn, turnsAfter } from "./story.ts";

const { getState, setState } = useSimulator;

// What a role tries

export function changeHabit(roleId: number, patch: Partial<Habit>): void {
  const { saved, view } = openWallet();
  const roles = saved.roles.map((role) => (role.id === roleId ? { ...role, ...patch } : role));
  show({ ...saved, roles }, view);
  // Not while a request is being tried out: that chain is not the real one.
  void whileIdle(async () => save());
}

export function changeForm(roleId: number, patch: Partial<TryForm>): void {
  const role = openWallet().saved.roles.find((entry) => entry.id === roleId);
  if (role !== undefined) changeHabit(roleId, { form: { ...role.form, ...patch } });
}

/** Tries it once, now. */
export function tryNow(roleId: number): Promise<void> {
  return whileBusy("Sending", async () => {
    const wallet = openWallet();
    const role = wallet.saved.roles.find((entry) => entry.id === roleId);
    if (role === undefined) return;
    const composed = compose(wallet.saved, wallet.view, roleId, nextForm(role, wallet.view));
    if (composed.kind !== "ready") return;
    const { action } = composed;
    // Who is in the swig stays the same for all three months.
    if (
      action.kind === "removeRole" &&
      (await preview(wallet, roleId, action)).kind === "allowed"
    ) {
      await takeOut(action.roleId, roleId);
      changeForm(roleId, { kind: "send" });
      return;
    }
    await perform(roleId, action);
    showNow();
  });
}

// The slider

/** Time also passes while nobody touches the app, so measure from the chain's own clock. */
async function moveTo(slot: bigint): Promise<void> {
  await moveClock(slot - (await readClock()).slot);
}

/**
 * Puts the slider back to its start: where all limits begin together, or the time after that when
 * one that counts from its first payment is not full again by then.
 */
async function startTimeline(): Promise<void> {
  const { slot } = await readClock();
  const start = nextStart(slot);
  const refills = openWallet().view.roles.flatMap((role) =>
    role.permissions.map((granted) => refillsAt(granted, slot)),
  );
  // Windows of more than a month are not worth waiting for.
  const isLate = refills.some(
    (at) => at !== null && at > start && at <= slot + SLOTS_PER_MONTH + 1n,
  );
  await moveTo(isLate ? nextStart(start) : start);
  const { saved, view } = openWallet();
  show({ ...saved, start: { slot: view.slot, view }, beforePlay: null }, view);
  setState({ moment: 0n, isPlaying: false });
}

/** Keeps everything as it is, to come back to. */
function rememberBeforePlay(): void {
  const { saved, view } = openWallet();
  if (saved.beforePlay !== null) return;
  const { roles, stakeCount, receipts } = saved;
  const lastReceiptId = receipts[0]?.id ?? 0;
  show({ ...saved, beforePlay: { chain: readChain(), roles, stakeCount, lastReceiptId } }, view);
}

/** Takes back everything since somebody first did something by themselves. False if nobody did. */
async function takeBack(): Promise<boolean> {
  const { saved, view } = openWallet();
  const { beforePlay } = saved;
  if (beforePlay === null) return false;
  const { chain, roles, stakeCount, lastReceiptId } = beforePlay;
  if (chain === null) {
    show({ ...saved, beforePlay: null }, view);
    return true;
  }
  restoreChain(chain);
  const earlier: SavedWallet = {
    ...saved,
    // What a role tries can change at any time, and is not part of what was played.
    roles: roles.map((role) => {
      const { form, every } = saved.roles.find((entry) => entry.id === role.id) ?? role;
      return { ...role, form, every };
    }),
    stakeCount,
    receipts: saved.receipts.filter((receipt) => receipt.id <= lastReceiptId),
    beforePlay: null,
  };
  const earlierView = await readWallet(earlier);
  if (earlierView === null) throw new Error("The swig could not go back in time.");
  show(earlier, earlierView);
  // Somebody whom another app took out on the way is back, and so is their page.
  const { page } = getState();
  const back = earlier.roles.find(
    (role) => role.app === page && saved.roles.every((entry) => entry.id !== role.id),
  );
  if (back !== undefined) setState({ page: String(back.id) });
  return true;
}

export function playAgain(): Promise<void> {
  return whileBusy("Starting again", async () => {
    await takeBack();
    await startTimeline();
  });
}

export async function play(): Promise<void> {
  const { saved, view } = openWallet();
  // The slider can be ahead of the chain. It goes on from what has happened.
  if (getState().moment > view.slot - saved.start.slot) showNow();
  if (getState().moment >= END) {
    await playAgain();
    if (getState().problem !== null) return;
  }
  setState({ isPlaying: true, problem: null });
}

export function pause(): void {
  setState({ isPlaying: false });
}

/**
 * Changes who may use the swig, or what is in it. That stays the same for all three months, or the
 * sums would not add up: what was played is taken back first, and the three months start over. When
 * the change does not happen, everything is as it was.
 */
export async function startOverWith(change: () => Promise<boolean>): Promise<void> {
  const before = openWallet();
  const chain = readChain();
  const { moment, page } = getState();
  const wasPlayed = await takeBack();
  const roles = openWallet().saved.roles.length;
  let isDone = false;
  try {
    isDone = await change();
  } finally {
    if (!isDone) {
      restoreChain(chain);
      show(before.saved, before.view);
      setState({ moment, page });
    }
  }
  if (!isDone) return;
  // Somebody new gets three whole months too.
  if (wasPlayed || openWallet().saved.roles.length > roles) await startTimeline();
  else {
    // Money comes without a transaction. Going back to this moment has to find it too.
    const { saved, view } = openWallet();
    const [latest, ...earlier] = saved.receipts;
    show(
      latest !== undefined && latest.slot >= saved.start.slot
        ? { ...saved, receipts: [{ ...latest, view }, ...earlier] }
        : { ...saved, start: { ...saved.start, view } },
      view,
    );
    showNow();
  }
}

/** Whoever signs with sessions starts one first, unless there is one already. */
async function startSession(role: SavedRole): Promise<void> {
  const { saved, view } = openWallet();
  const first = nextForm(role, view);
  if (first === role.form) return;
  const session = compose(saved, view, role.id, first);
  if (session.kind === "ready") await perform(role.id, session.action);
}

function takeOut(roleId: number, signer: number): Promise<void> {
  return startOverWith(async () => {
    const { roles } = openWallet().saved;
    const address = roles.find((role) => role.id === roleId)?.address;
    // A session was taken back together with what was played.
    const manager = roles.find((role) => role.id === signer);
    if (manager !== undefined) await startSession(manager);
    const { outcome } = await perform(signer, { kind: "removeRole", roleId });
    if (outcome.kind === "refused") throw new Error(outcome.explanation.reason);
    const { saved, view } = openWallet();
    const contacts = saved.contacts.filter((contact) => contact.address !== address);
    show({ ...saved, contacts }, view);
    return true;
  });
}

export function removeRole(roleId: number): Promise<void> {
  return whileBusy("Removing", () => takeOut(roleId, signerOf(openWallet(), getState().managerId)));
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
  if (action.amount <= 0n) return { kind: "incomplete", hint: "There is nothing left to steal." };
  return { kind: "ready", action };
}

/** False when the wallet was closed, which ends the story. */
async function takeTurn({ role, week }: Turn): Promise<boolean> {
  // One that only starts sessions does that by itself.
  if (role.form.kind !== "startSession") await startSession(role);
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
    if (!(error instanceof ActionError || error instanceof TooLargeError)) throw error;
    skipTurn(role.id, error.message);
    return true;
  }
}

/**
 * Moves the slider. Going back only shows an earlier moment. Going forward happens on the chain:
 * time moves, and everybody tries what they do on the way. The slider can move on meanwhile.
 */
export async function slideTo(moment: bigint): Promise<void> {
  setState({ moment });
  if (getState().busy !== null) return;
  await whileBusy(MOVING_TIME, async () => {
    for (;;) {
      const { saved, view } = openWallet();
      const until = saved.start.slot + getState().moment;
      const [next] = turnsAfter(saved, view.slot);
      if (next !== undefined && next.slot <= until) {
        rememberBeforePlay();
        setState({ isMidTurn: true });
        try {
          await moveTo(next.slot);
          if (!(await takeTurn(next))) return;
        } finally {
          setState({ isMidTurn: false });
        }
      } else if (view.slot < until) {
        await moveTo(until);
      } else {
        return;
      }
    }
  });
  // Something went wrong on the way: the slider goes back to where time stopped.
  if (getState().problem !== null) showNow();
}

/** Lets time pass until something may work again. */
export async function skipAhead(slots: bigint): Promise<void> {
  // Counted from now. The swig on screen may have been read a while ago.
  const { slot } = await readClock();
  await slideTo(slot - openWallet().saved.start.slot + slots);
}
