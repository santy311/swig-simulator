import type { ReactNode } from "react";
import {
  chosenSubAccount,
  resolveRecipient,
  subAccountKey,
  TRY_GROUPS,
  type TryForm,
  typedAmount,
} from "../app/composer.ts";
import { formatAsset } from "../app/format.ts";
import { tokenOf } from "../app/names.ts";
import type { Habit } from "../app/saved.ts";
import type { OpenWallet } from "../app/store.ts";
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

function AmountBlank({ wallet, form, onChange }: BlanksProps) {
  return (
    <TextField
      label="Amount"
      value={form.amount}
      placeholder="0.5"
      isInvalid={form.amount !== "" && typedAmount(wallet.saved, form) === null}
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
          <AmountBlank wallet={wallet} form={form} onChange={onChange} />{" "}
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
          <AmountBlank wallet={wallet} form={form} onChange={onChange} /> SOL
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
              <AmountBlank wallet={wallet} form={form} onChange={onChange} /> SOL from{" "}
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
          <AmountBlank wallet={wallet} form={form} onChange={onChange} /> SOL to{" "}
          <RecipientBlank wallet={wallet} form={form} onChange={onChange} />
        </>
      );
    case "withdrawFromSubAccount":
      return (
        <>
          <SubAccountBlank wallet={wallet} form={form} onChange={onChange} />:{" "}
          <AmountBlank wallet={wallet} form={form} onChange={onChange} /> SOL
        </>
      );
    case "toggleSubAccount":
    case "closeSubAccount":
      return <SubAccountBlank wallet={wallet} form={form} onChange={onChange} />;
    case "lock":
      return (
        <>
          <AmountBlank wallet={wallet} form={form} onChange={onChange} />{" "}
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

interface TrySentenceProps {
  readonly wallet: OpenWallet;
  readonly form: TryForm;
  readonly onForm: (patch: Partial<TryForm>) => void;
  /** "every week", for somebody who does it by themselves. */
  readonly children?: ReactNode;
}

/** What somebody tries, whether they may or not: any action there is. */
export function TrySentence({ wallet, form, onForm, children }: TrySentenceProps) {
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
      <Blanks wallet={wallet} form={form} onChange={onForm} /> {children}
    </p>
  );
}

interface EverySelectProps {
  readonly every: Habit["every"];
  readonly onEvery: (every: Habit["every"]) => void;
}

export function EverySelect({ every, onEvery }: EverySelectProps) {
  return (
    <Select
      label="How often"
      value={every ?? "asked"}
      onChange={(next) => onEvery(EVERY.find((entry) => entry === next) ?? null)}
    >
      <option value="day">every day</option>
      <option value="week">every week</option>
      <option value="month">every month</option>
      <option value="asked">only when I press the button</option>
    </Select>
  );
}
