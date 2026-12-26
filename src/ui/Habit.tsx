import { CircleCheck, CircleX } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  type Composed,
  chosenSubAccount,
  compose,
  resolveRecipient,
  subAccountKey,
  TRY_GROUPS,
  type TryForm,
} from "../app/composer.ts";
import { formatAsset } from "../app/format.ts";
import { changeForm, changeHabit, skipAhead, slideTo, tryNow } from "../app/guide.ts";
import { tokenOf } from "../app/names.ts";
import { applyFixes } from "../app/roles.ts";
import type { Habit, SavedRole } from "../app/saved.ts";
import { type OpenWallet, type Preview, preview, useSimulator } from "../app/store.ts";
import { describeSlots } from "../chain/duration.ts";
import {
  AssetSelect,
  DurationField,
  RecipientField,
  RoleSelect,
  Select,
  SubAccountSelect,
  TextField,
} from "./Fields.tsx";

interface BlanksProps {
  readonly wallet: OpenWallet;
  readonly form: TryForm;
  readonly onChange: (patch: Partial<TryForm>) => void;
}

function AmountBlank({ form, onChange }: Omit<BlanksProps, "wallet">) {
  return (
    <TextField
      label="Amount"
      value={form.amount}
      placeholder="0.5"
      onChange={(amount) => onChange({ amount })}
    />
  );
}

function RecipientBlank({ wallet, form, onChange }: BlanksProps) {
  return (
    <RecipientField
      label="Recipient"
      wallet={wallet}
      value={resolveRecipient(wallet.saved, wallet.view, form.recipient)}
      onChange={(address) => onChange({ recipient: address ?? "" })}
      canBeAnyone={false}
    />
  );
}

function SubAccountBlank({ wallet, form, onChange }: BlanksProps) {
  const chosen = chosenSubAccount(wallet.view, form);
  if (chosen === null) return "a sub-account";
  return (
    <SubAccountSelect
      wallet={wallet}
      value={subAccountKey(chosen)}
      onChange={(subAccount) => onChange({ subAccount })}
    />
  );
}

/** The rest of the sentence, after its opening verb. */
function Blanks({ wallet, form, onChange }: BlanksProps) {
  const { saved, view } = wallet;
  switch (form.kind) {
    case "memo":
      return null;
    case "send":
      return (
        <>
          <AmountBlank form={form} onChange={onChange} />{" "}
          <AssetSelect
            wallet={wallet}
            hasSol
            value={form.asset}
            onChange={(asset) => onChange({ asset })}
          />{" "}
          to <RecipientBlank wallet={wallet} form={form} onChange={onChange} />
        </>
      );
    case "drawFromVault":
    case "stake":
      return (
        <>
          <AmountBlank form={form} onChange={onChange} /> SOL
        </>
      );
    case "startSession":
      return (
        <>
          for{" "}
          <DurationField
            label="Session length"
            value={form.duration}
            onChange={(duration) => onChange({ duration })}
          />
        </>
      );
    case "unstake":
    case "withdrawStake":
      return view.stakes.length === 0 ? null : (
        <>
          {form.kind === "withdrawStake" && (
            <>
              <AmountBlank form={form} onChange={onChange} /> SOL from{" "}
            </>
          )}
          <Select
            label="Stake"
            value={String(form.stakeIndex)}
            onChange={(next) => onChange({ stakeIndex: Number(next) })}
          >
            {view.stakes.map((stake) => (
              <option key={stake.index} value={stake.index}>
                stake {stake.index + 1} ({formatAsset(stake.lamports, null)})
              </option>
            ))}
          </Select>
        </>
      );
    case "createSubAccount":
      return (
        <Select
          label="Sub-account version"
          value={String(form.subAccountVersion)}
          onChange={(next) => onChange({ subAccountVersion: next === "1" ? 1 : 2 })}
        >
          <option value="2">(version 2)</option>
          <option value="1">(version 1)</option>
        </Select>
      );
    case "sendFromSubAccount":
      return (
        <>
          <SubAccountBlank wallet={wallet} form={form} onChange={onChange} />:{" "}
          <AmountBlank form={form} onChange={onChange} /> SOL to{" "}
          <RecipientBlank wallet={wallet} form={form} onChange={onChange} />
        </>
      );
    case "withdrawFromSubAccount":
      return (
        <>
          <SubAccountBlank wallet={wallet} form={form} onChange={onChange} />:{" "}
          <AmountBlank form={form} onChange={onChange} /> SOL
        </>
      );
    case "toggleSubAccount":
    case "closeSubAccount":
      return <SubAccountBlank wallet={wallet} form={form} onChange={onChange} />;
    case "lock":
      return (
        <>
          <AmountBlank form={form} onChange={onChange} />{" "}
          <AssetSelect
            wallet={wallet}
            hasSol
            value={form.asset}
            onChange={(asset) => onChange({ asset })}
          />{" "}
          for{" "}
          <DurationField
            label="Hold length"
            value={form.duration}
            onChange={(duration) => onChange({ duration })}
          />
        </>
      );
    case "releaseLock":
      return view.locks.length === 0 ? null : (
        <Select
          label="Hold"
          value={String(form.lockId)}
          onChange={(next) => onChange({ lockId: Number(next) })}
        >
          {view.locks.map((lock) => (
            <option key={lock.id} value={lock.id}>
              {formatAsset(lock.amount, lock.mint === null ? null : tokenOf(saved, lock.mint))}
            </option>
          ))}
        </Select>
      );
    case "removeRole":
    case "replaceKey":
      return (
        <RoleSelect
          label="Which role"
          wallet={wallet}
          value={form.targetRoleId}
          onChange={(targetRoleId) => onChange({ targetRoleId })}
        />
      );
    case "setRentClaimer":
      return <RecipientBlank wallet={wallet} form={form} onChange={onChange} />;
    case "closeWallet":
      return (
        <>
          and pay <RecipientBlank wallet={wallet} form={form} onChange={onChange} />
        </>
      );
    case "closeTokenAccount":
      return (
        <>
          <AssetSelect
            wallet={wallet}
            hasSol={false}
            value={form.asset ?? saved.tokens[0]?.mint ?? null}
            onChange={(asset) => onChange({ asset })}
          />{" "}
          and pay <RecipientBlank wallet={wallet} form={form} onChange={onChange} />
        </>
      );
  }
}

const TRY_KINDS = TRY_GROUPS.flatMap((group) => group.options.map((option) => option.kind));

const EVERY = ["day", "week", "month"] as const;

interface HabitSentenceProps {
  readonly wallet: OpenWallet;
  readonly habit: Habit;
  readonly onForm: (patch: Partial<TryForm>) => void;
  readonly onEvery: (every: Habit["every"]) => void;
}

/** What a role tries, whether it may or not: any action, once or again and again. */
export function HabitSentence({ wallet, habit, onForm, onEvery }: HabitSentenceProps) {
  const { form, every } = habit;
  return (
    <p className="sentence">
      <Select
        label="What"
        value={form.kind}
        onChange={(next) => {
          const kind = TRY_KINDS.find((entry) => entry === next);
          if (kind !== undefined) onForm({ kind });
        }}
      >
        {TRY_GROUPS.map((group) => (
          <optgroup key={group.title} label={group.title}>
            {group.options.map((option) => (
              <option key={option.kind} value={option.kind}>
                {option.label}
              </option>
            ))}
          </optgroup>
        ))}
      </Select>{" "}
      <Blanks wallet={wallet} form={form} onChange={onForm} />{" "}
      <Select
        label="How often"
        value={every ?? "asked"}
        onChange={(next) => onEvery(EVERY.find((entry) => entry === next) ?? null)}
      >
        <option value="day">every day</option>
        <option value="week">every week</option>
        <option value="month">every month</option>
        <option value="asked">only when I try it</option>
      </Select>
    </p>
  );
}

const PREVIEW_DELAY_MS = 220;

/** Asks the program again whenever the sentence or the wallet changes. */
export function usePreview(wallet: OpenWallet, roleId: number, composed: Composed): Preview | null {
  const [answer, setAnswer] = useState<Preview | null>(null);
  const isBusy = useSimulator((state) => state.busy !== null);
  useEffect(() => {
    if (composed.kind === "incomplete" || isBusy) return;
    let isCurrent = true;
    const timer = setTimeout(async () => {
      const next = await preview(wallet, roleId, composed.action);
      if (isCurrent) setAnswer(next);
    }, PREVIEW_DELAY_MS);
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [wallet, roleId, composed, isBusy]);
  return composed.kind === "incomplete" ? null : answer;
}

interface VerdictProps {
  readonly role: SavedRole;
  readonly composed: Composed;
  readonly answer: Preview | null;
}

/** What would happen, in one line, before anything is sent. */
function Verdict({ role, composed, answer }: VerdictProps) {
  if (composed.kind === "incomplete") return <p className="verdict">{composed.hint}</p>;
  if (answer === null) return <p className="verdict">…</p>;
  if (answer.kind === "allowed") {
    return (
      <p className="verdict" data-kind="allowed">
        <CircleCheck size={16} aria-hidden /> Allowed now. {answer.note}
      </p>
    );
  }
  if (answer.kind === "blocked") return <p className="verdict">{answer.reason}</p>;
  const { reason, fixes, technical, wait } = answer.explanation;
  return (
    <p className="verdict" data-kind="refused" title={technical}>
      <CircleX size={16} aria-hidden /> Refused now. {reason}{" "}
      {fixes.length > 0 && (
        <button
          type="button"
          className="link"
          onClick={() => applyFixes(role.id, fixes, composed.action)}
        >
          Allow it
        </button>
      )}
      {wait !== null && (
        <button type="button" className="link" onClick={() => skipAhead(wait)}>
          Skip {describeSlots(wait)}
        </button>
      )}
    </p>
  );
}

interface TryItProps {
  readonly wallet: OpenWallet;
  readonly role: SavedRole;
  /** The slider went back. The chain cannot. */
  readonly isPast: boolean;
}

export function TryIt({ wallet, role, isPast }: TryItProps) {
  const isBusy = useSimulator((state) => state.busy !== null);
  const { saved, view } = wallet;
  const composed = useMemo(
    () => compose(saved, view, role.id, role.form),
    [saved, view, role.id, role.form],
  );
  const answer = usePreview(wallet, role.id, composed);
  return (
    <div className="try">
      <HabitSentence
        wallet={wallet}
        habit={role}
        onForm={(patch) => changeForm(role.id, patch)}
        onEvery={(every) => changeHabit(role.id, { every })}
      />
      {isPast ? (
        <p className="verdict">
          You are looking at an earlier week.{" "}
          <button
            type="button"
            className="link"
            onClick={() => slideTo(view.slot - saved.start.slot)}
          >
            Back to now
          </button>
        </p>
      ) : (
        <div className="try-line">
          <div aria-live="polite">
            <Verdict role={role} composed={composed} answer={answer} />
          </div>
          <button
            type="button"
            className="button"
            disabled={composed.kind === "incomplete" || isBusy}
            onClick={() => tryNow(role.id)}
          >
            Try it now
          </button>
        </div>
      )}
    </div>
  );
}
