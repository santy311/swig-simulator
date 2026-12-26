import { type ReactNode, useEffect, useState } from "react";
import { subAccountKey } from "../app/composer.ts";
import { formatAmount, parseAmount, shorten } from "../app/format.ts";
import { subAccountName } from "../app/names.ts";
import type { OpenWallet } from "../app/store.ts";
import { type DurationUnit, SLOTS_PER_UNIT, toDuration } from "../chain/duration.ts";

/** Blanks grow with their text so a sentence keeps reading like one. */
function widthOf(text: string, minimum = 1): { width: string } {
  return { width: `calc(${Math.max(minimum, text.length)}ch + 8px)` };
}

interface AmountFieldProps {
  readonly label: string;
  readonly value: bigint;
  readonly decimals: number;
  readonly onChange: (value: bigint) => void;
}

/** Keeps what was typed, and only reports amounts that make sense. */
export function AmountField({ label, value, decimals, onChange }: AmountFieldProps) {
  const [text, setText] = useState(() => formatAmount(value, decimals));
  useEffect(() => {
    // Follow changes from outside, such as switching the asset, but not the person's own typing.
    setText((current) =>
      parseAmount(current, decimals) === value ? current : formatAmount(value, decimals),
    );
  }, [value, decimals]);
  const isValid = parseAmount(text, decimals) !== null;
  return (
    <input
      className="blank"
      aria-label={label}
      aria-invalid={!isValid}
      inputMode="decimal"
      autoComplete="off"
      style={widthOf(text)}
      value={text}
      onChange={(event) => {
        const next = event.target.value;
        setText(next);
        const amount = parseAmount(next, decimals);
        if (amount !== null) onChange(amount);
      }}
      onBlur={() => {
        if (!isValid) setText(formatAmount(value, decimals));
      }}
    />
  );
}

interface TextFieldProps {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly isInvalid?: boolean;
  readonly placeholder?: string;
}

export function TextField({ label, value, onChange, isInvalid, placeholder }: TextFieldProps) {
  return (
    <input
      className="blank"
      aria-label={label}
      aria-invalid={isInvalid ?? false}
      autoComplete="off"
      spellCheck={false}
      placeholder={placeholder}
      style={widthOf(value === "" ? (placeholder ?? "") : value, 2)}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

interface NumberFieldProps {
  readonly label: string;
  readonly value: number;
  readonly minimum: number;
  readonly maximum: number;
  readonly onChange: (value: number) => void;
}

export function NumberField({ label, value, minimum, maximum, onChange }: NumberFieldProps) {
  const [text, setText] = useState(String(value));
  useEffect(() => {
    setText((current) => (Number(current) === value ? current : String(value)));
  }, [value]);
  const parsed = /^\d+$/.test(text) ? Number(text) : null;
  const isValid = parsed !== null && parsed >= minimum && parsed <= maximum;
  return (
    <input
      className="blank"
      aria-label={label}
      aria-invalid={!isValid}
      inputMode="numeric"
      autoComplete="off"
      style={widthOf(text)}
      value={text}
      onChange={(event) => {
        const next = event.target.value;
        setText(next);
        const number = Number(next);
        if (/^\d+$/.test(next) && number >= minimum && number <= maximum) onChange(number);
      }}
      onBlur={() => {
        if (!isValid) setText(String(value));
      }}
    />
  );
}

interface SelectProps {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly children: ReactNode;
}

export function Select({ label, value, onChange, children }: SelectProps) {
  return (
    <select
      className="blank"
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {children}
    </select>
  );
}

const UNITS: readonly DurationUnit[] = ["minutes", "hours", "days", "weeks", "months", "slots"];

interface DurationFieldProps {
  readonly label: string;
  readonly value: bigint;
  readonly onChange: (slots: bigint) => void;
}

export function DurationField({ label, value, onChange }: DurationFieldProps) {
  const [unit, setUnit] = useState<DurationUnit>(() => toDuration(value).unit);
  // A length set elsewhere may not be a whole number of this unit.
  const shown = value % SLOTS_PER_UNIT[unit] === 0n ? unit : toDuration(value).unit;
  const count = Number(value / SLOTS_PER_UNIT[shown]);
  return (
    <span className="pair">
      <NumberField
        label={`${label}, number`}
        value={count}
        minimum={1}
        maximum={1_000_000}
        onChange={(next) => onChange(BigInt(next) * SLOTS_PER_UNIT[shown])}
      />
      <Select
        label={`${label}, unit`}
        value={shown}
        onChange={(next) => {
          const picked = UNITS.find((entry) => entry === next);
          if (picked === undefined) return;
          setUnit(picked);
          onChange(BigInt(count) * SLOTS_PER_UNIT[picked]);
        }}
      >
        {UNITS.map((entry) => (
          <option key={entry} value={entry}>
            {count === 1 ? entry.slice(0, -1) : entry}
          </option>
        ))}
      </Select>
    </span>
  );
}

const SOL_OPTION = "SOL";

interface AssetSelectProps {
  readonly wallet: OpenWallet;
  readonly value: string | null;
  readonly onChange: (mint: string | null) => void;
  /** Some permissions only cover tokens. */
  readonly hasSol: boolean;
}

export function AssetSelect({ wallet, value, onChange, hasSol }: AssetSelectProps) {
  return (
    <Select
      label="Asset"
      value={value ?? SOL_OPTION}
      onChange={(next) => onChange(next === SOL_OPTION ? null : next)}
    >
      {hasSol && <option value={SOL_OPTION}>SOL</option>}
      {wallet.saved.tokens.map((token) => (
        <option key={token.mint} value={token.mint}>
          {token.symbol}
        </option>
      ))}
    </Select>
  );
}

interface RoleSelectProps {
  readonly label: string;
  readonly wallet: OpenWallet;
  readonly value: number;
  readonly onChange: (roleId: number) => void;
}

export function RoleSelect({ label, wallet, value, onChange }: RoleSelectProps) {
  const isKnown = wallet.saved.roles.some((role) => role.id === value);
  return (
    <Select label={label} value={String(value)} onChange={(next) => onChange(Number(next))}>
      {!isKnown && <option value={value}>Role {value}</option>}
      {wallet.saved.roles.map((role) => (
        <option key={role.id} value={role.id}>
          {role.name}
        </option>
      ))}
    </Select>
  );
}

const ANYONE = "anyone";
const PASTE = "paste";
const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

interface RecipientFieldProps {
  readonly label: string;
  readonly wallet: OpenWallet;
  /** Null means anyone. */
  readonly value: string | null;
  readonly onChange: (address: string | null) => void;
  readonly canBeAnyone: boolean;
}

/** Pick someone, or paste an address. */
export function RecipientField({
  label,
  wallet,
  value,
  onChange,
  canBeAnyone,
}: RecipientFieldProps) {
  const [pasted, setPasted] = useState<string | null>(null);
  const { saved, view } = wallet;
  const known = [
    ...saved.contacts,
    ...view.subAccounts.map((sub) => ({ name: subAccountName(sub), address: sub.address })),
  ];
  const isKnown = value === null || known.some((entry) => entry.address === value);
  if (pasted !== null) {
    return (
      <TextField
        label={`${label}, address`}
        value={pasted}
        placeholder="Paste an address"
        isInvalid={pasted !== "" && !ADDRESS.test(pasted.trim())}
        onChange={(next) => {
          const address = next.trim();
          if (!ADDRESS.test(address)) {
            setPasted(next);
            return;
          }
          setPasted(null);
          onChange(address);
        }}
      />
    );
  }
  return (
    <Select
      label={label}
      value={value ?? ANYONE}
      onChange={(next) => {
        if (next === PASTE) setPasted("");
        else onChange(next === ANYONE ? null : next);
      }}
    >
      {canBeAnyone && <option value={ANYONE}>anyone</option>}
      {known.map((entry) => (
        <option key={entry.address} value={entry.address}>
          {entry.name}
        </option>
      ))}
      {!isKnown && value !== null && <option value={value}>{shorten(value)}</option>}
      <option value={PASTE}>Paste an address…</option>
    </Select>
  );
}

interface SubAccountSelectProps {
  readonly wallet: OpenWallet;
  readonly value: string;
  readonly onChange: (key: string) => void;
}

export function SubAccountSelect({ wallet, value, onChange }: SubAccountSelectProps) {
  return (
    <Select label="Sub-account" value={value} onChange={onChange}>
      {wallet.view.subAccounts.map((sub) => (
        <option key={subAccountKey(sub)} value={subAccountKey(sub)}>
          {subAccountName(sub)}
        </option>
      ))}
    </Select>
  );
}
