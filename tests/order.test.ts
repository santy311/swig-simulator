import { PublicKey } from "@solana/web3.js";
import { beforeEach, describe, expect, it } from "vitest";
import { tryNow } from "../src/app/guide.ts";
import { rehearse } from "../src/app/rehearsal.ts";
import { askToJoin, saveDraft } from "../src/app/roles.ts";
import {
  createSwig,
  type RoleDraft,
  readWallet,
  useSimulator,
  whileIdle,
} from "../src/app/store.ts";
import { LAST_WEEK, weekOf } from "../src/app/story.ts";
import { connection, readChain } from "../src/chain/connection.ts";
import {
  canGoBack,
  emptyRequest,
  letIn,
  slideToWeek,
  useFakeStorage,
  wallet,
} from "./simulator.ts";

useFakeStorage();

/** What the program has, whatever the screen says. */
const onChain = () => readWallet(wallet().saved);

async function ownRequest(): Promise<RoleDraft> {
  const { id } = await askToJoin("own");
  const draft = useSimulator.getState().drafts.find((entry) => entry.id === id);
  if (draft === undefined) throw new Error("Nobody asks.");
  return draft;
}

// Questions and changes use the same chain. A surfpool cannot take a question back.
describe.runIf(canGoBack)("one thing at a time", () => {
  beforeEach(() => createSwig("passkey"));

  it("stops where it is for something that is tried by hand", async () => {
    await letIn("shop");
    const running = slideToWeek(LAST_WEEK);
    await tryNow(1);
    await running;
    expect(weekOf(useSimulator.getState().moment)).toBeLessThan(LAST_WEEK);
  });

  it("changes nothing on the chain when a change is refused", async () => {
    await letIn("shop");
    await slideToWeek(3);
    const before = [readChain(), await onChain()];
    await saveDraft(await emptyRequest());
    expect([readChain(), await onChain()]).toEqual(before);
  });

  it("answers a question before the change that follows it", async () => {
    const draft = await ownRequest();
    const question = whileIdle(async () => void (await rehearse(draft)));
    await letIn("shop");
    await question;
    expect((await onChain())?.roles).toHaveLength(2);
  });

  it("asks no question during a change", async () => {
    const draft = await ownRequest();
    let isAsked = false;
    const change = saveDraft((await askToJoin("shop")).id);
    const question = whileIdle(async () => {
      isAsked = true;
      await rehearse(draft);
    });
    await Promise.all([change, question]);
    expect(isAsked).toBe(false);
  });

  it("asks one question after the other", async () => {
    const steps: string[] = [];
    const ask = (name: string) =>
      whileIdle(async () => {
        steps.push(`${name} starts`);
        await onChain();
        steps.push(`${name} ends`);
      });
    await Promise.all([ask("first"), ask("second")]);
    expect(steps).toEqual(["first starts", "first ends", "second starts", "second ends"]);
  });

  it("leaves nobody behind who was only asked about", async () => {
    const draft = await ownRequest();
    await rehearse(draft);
    expect(await connection.getAccountInfo(new PublicKey(draft.address ?? ""))).toBeNull();
  });
});
