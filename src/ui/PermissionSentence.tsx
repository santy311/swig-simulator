import { PublicKey } from "@solana/web3.js";
import { type ReactNode, useState } from "react";
import { CATALOG, infoOf, PROGRAMS } from "../app/catalog.ts";
import { decimalsOf, SOL_DECIMALS, shorten } from "../app/format.ts";
import { fromSpendLimit, type SpendLimit, toSpendLimit } from "../app/limits.ts";
import { tokenAccountOwner, tokenOf } from "../app/names.ts";
import type { OpenWallet } from "../app/store.ts";
import { SLOTS_PER_UNIT } from "../chain/duration.ts";
import type { Permission, PermissionKind, ScopeLimit } from "../swig/permissions.ts";
import { tokenAccountOf } from "../swig/wallet.ts";
import {
  AmountField,
  AssetSelect,
  DurationField,
  NumberField,
  RecipientField,
  RoleSelect,
  Select,
  TextField,
} from "./Fields.tsx";

interface RestProps {
  readonly wallet: OpenWallet;
  readonly permission: Permission;
  readonly onChange: (permission: Permission) => void;
}

interface SentenceProps extends RestProps {
  /** Another permission of the same group was picked. */
  readonly onSwitch: (kind: PermissionKind) => void;
}

interface WindowFieldProps {
  readonly value: bigint | null;
  readonly onChange: (window: bigint | null) => void;
}

function WindowField({ value, onChange }: WindowFieldProps) {
  return (
    <span className="pair">
      <Select
        label="How often"
        value={value === null ? "once" : "every"}
        onChange={(next) => onChange(next === "once" ? null : SLOTS_PER_UNIT.days)}
      >
        <option value="once">in total</option>
        <option value="every">every</option>
      </Select>
      {value !== null && <DurationField label="Window" value={value} onChange={onChange} />}
    </span>
  );
}

interface SpendSentenceProps {
  readonly wallet: OpenWallet;
  readonly limit: SpendLimit;
  readonly opening: ReactNode;
  readonly onChange: (limit: SpendLimit) => void;
}

function SpendSentence({ wallet, limit, opening, onChange }: SpendSentenceProps) {
  if (limit.family === "stake") {
    return (
      <>
        {opening}{" "}
        <AmountField
          label="Amount"
          value={limit.amount}
          decimals={SOL_DECIMALS}
          onChange={(amount) => onChange({ ...limit, amount })}
        />{" "}
        SOL{" "}
        <WindowField value={limit.window} onChange={(window) => onChange({ ...limit, window })} />
      </>
    );
  }
  const { saved } = wallet;
  const token = limit.family === "token" ? tokenOf(saved, limit.mint) : null;
  // The chain stores the recipient's token account. People think of the recipient.
  const owner =
    token === null || limit.destination === null
      ? null
      : tokenAccountOwner(saved.contacts, token, limit.destination);
  const recipient = owner?.address ?? limit.destination;
  const setRecipient = (address: string | null) => {
    const destination =
      token === null || address === null
        ? address
        : tokenAccountOf(new PublicKey(address), token).toBase58();
    onChange({ ...limit, destination });
  };
  return (
    <>
      {opening}{" "}
      <AmountField
        label="Amount"
        value={limit.amount}
        decimals={decimalsOf(token)}
        onChange={(amount) => onChange({ ...limit, amount })}
      />{" "}
      {limit.family === "token" ? (
        <AssetSelect
          wallet={wallet}
          hasSol={false}
          value={limit.mint}
          onChange={(mint) => {
            if (mint === null) return;
            const next = tokenOf(saved, mint);
            const destination =
              owner === null ? null : tokenAccountOf(new PublicKey(owner.address), next).toBase58();
            onChange({ ...limit, mint, destination });
          }}
        />
      ) : (
        "SOL"
      )}{" "}
      <WindowField value={limit.window} onChange={(window) => onChange({ ...limit, window })} /> to{" "}
      <RecipientField
        label="Recipient"
        wallet={wallet}
        value={recipient}
        onChange={setRecipient}
        canBeAnyone
      />
    </>
  );
}

const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const PASTE = "paste";

interface AddressFieldProps {
  readonly label: string;
  readonly value: string;
  readonly known: readonly { readonly name: string; readonly address: string }[];
  readonly onChange: (address: string) => void;
}

/** One of the addresses the app has a name for, or any pasted one. */
function AddressField({ label, value, known, onChange }: AddressFieldProps) {
  const [pasted, setPasted] = useState<string | null>(null);
  if (pasted !== null) {
    return (
      <TextField
        label={label}
        value={pasted}
        placeholder="Paste an address"
        isInvalid={pasted !== ""}
        onChange={(next) => {
          const address = next.trim();
          if (ADDRESS.test(address)) {
            setPasted(null);
            onChange(address);
          } else setPasted(next);
        }}
      />
    );
  }
  const isKnown = known.some((entry) => entry.address === value);
  return (
    <Select
      label={label}
      value={value}
      onChange={(next) => (next === PASTE ? setPasted("") : onChange(next))}
    >
      {known.map((entry) => (
        <option key={entry.address} value={entry.address}>
          {entry.name}
        </option>
      ))}
      {!isKnown && <option value={value}>{shorten(value)}</option>}
      <option value={PASTE}>Paste an address…</option>
    </Select>
  );
}

type ScopePermission = Extract<Permission, { kind: "programScope" }>;

const BYTE_WIDTHS = [1, 4, 8, 16] as const;

interface ScopeSentenceProps {
  readonly wallet: OpenWallet;
  readonly permission: ScopePermission;
  readonly onChange: (permission: Permission) => void;
}

function ScopeSentence({ wallet, permission, onChange }: ScopeSentenceProps) {
  const { balance, limit } = permission;
  const decimals = balance.kind === "sol" ? SOL_DECIMALS : 0;
  const setLimit = (next: ScopeLimit) => onChange({ ...permission, limit: next });
  const amount = limit.kind === "none" ? 10n ** BigInt(decimals) : limit.amount;
  return (
    <>
      lower{" "}
      <Select
        label="What is watched"
        value={balance.kind}
        onChange={(next) =>
          onChange({
            ...permission,
            balance: next === "sol" ? { kind: "sol" } : { kind: "bytes", start: 0, width: 8 },
          })
        }
      >
        <option value="sol">the SOL</option>
        <option value="bytes">a number</option>
      </Select>{" "}
      {balance.kind === "bytes" && (
        <>
          at byte{" "}
          <NumberField
            label="First byte"
            value={balance.start}
            minimum={0}
            maximum={10_000_000}
            onChange={(start) => onChange({ ...permission, balance: { ...balance, start } })}
          />
          ,{" "}
          <Select
            label="Width in bytes"
            value={String(balance.width)}
            onChange={(next) => {
              const width = BYTE_WIDTHS.find((entry) => String(entry) === next);
              if (width !== undefined) {
                onChange({ ...permission, balance: { ...balance, width } });
              }
            }}
          >
            {BYTE_WIDTHS.map((width) => (
              <option key={width} value={width}>
                {width} {width === 1 ? "byte" : "bytes"} wide,
              </option>
            ))}
          </Select>{" "}
        </>
      )}
      in{" "}
      <AddressField
        label="Watched account"
        value={permission.target}
        known={
          wallet.view.vault === null
            ? []
            : [{ name: "the vault", address: wallet.view.vault.address }]
        }
        onChange={(target) => onChange({ ...permission, target })}
      />{" "}
      of program{" "}
      <AddressField
        label="Program"
        known={PROGRAMS}
        value={permission.programId}
        onChange={(programId) => onChange({ ...permission, programId })}
      />{" "}
      <Select
        label="Limit"
        value={limit.kind}
        onChange={(next) => {
          if (next === "none") setLimit({ kind: "none" });
          else if (next === "once") setLimit({ kind: "once", amount });
          else setLimit({ kind: "recurring", amount, window: SLOTS_PER_UNIT.days });
        }}
      >
        <option value="none">without a limit</option>
        <option value="once">in total by up to</option>
        <option value="recurring">repeatedly by up to</option>
      </Select>{" "}
      {limit.kind !== "none" && (
        <AmountField
          label="Amount"
          value={limit.amount}
          decimals={decimals}
          onChange={(next) => setLimit({ ...limit, amount: next })}
        />
      )}
      {limit.kind !== "none" && balance.kind === "sol" && " SOL"}
      {limit.kind === "recurring" && (
        <>
          {" "}
          every{" "}
          <DurationField
            label="Window"
            value={limit.window}
            onChange={(window) => setLimit({ ...limit, window })}
          />
        </>
      )}
    </>
  );
}

interface SubAccountNumberProps {
  readonly wallet: OpenWallet;
  readonly value: number;
  readonly onChange: (id: number) => void;
}

function SubAccountNumber({ wallet, value, onChange }: SubAccountNumberProps) {
  const open = wallet.view.subAccounts.filter((sub) => sub.version === 2);
  const isOpen = open.some((sub) => sub.id === value);
  return (
    <Select label="Sub-account" value={String(value)} onChange={(next) => onChange(Number(next))}>
      {!isOpen && <option value={value}>sub-account {value} (not open yet)</option>}
      {open.map((sub) => (
        <option key={sub.id} value={sub.id}>
          sub-account {sub.id}
        </option>
      ))}
    </Select>
  );
}

/** How a sentence begins, for the groups where one blank chooses between permissions. */
const OPENINGS: Partial<Record<PermissionKind, string>> = {
  programCurated: "Call trusted programs",
  program: "Call only",
  programAll: "Call any program",
  programScope: "Limit an account:",
  stakeRecurring: "Stake up to",
  stakeAll: "Stake any amount",
  manageAuthority: "Manage roles",
  all: "Do everything",
  allButManageAuthority: "Do everything except manage roles",
  replaceAuthority: "Replace the key of",
  closeSwig: "Close the wallet",
  subAccountV2Create: "Open sub-accounts",
  subAccountV2All: "Fully control",
  subAccountV2Sign: "Spend from",
  subAccountV2Withdraw: "Move money back from",
  subAccountV2Toggle: "Pause and resume",
  subAccount: "Have its own sub-account",
};

interface OpeningProps {
  readonly kind: PermissionKind;
  readonly onSwitch: (kind: PermissionKind) => void;
}

function Opening({ kind, onSwitch }: OpeningProps) {
  const { group } = infoOf(kind);
  const choices = CATALOG.filter((info) => info.group === group && info.kind in OPENINGS);
  return (
    <Select
      label="Rule"
      // A one-time staking cap starts with the same words as one that refills.
      value={kind === "stakeLimit" ? "stakeRecurring" : kind}
      onChange={(next) => {
        const picked = choices.find((info) => info.kind === next);
        if (picked !== undefined) onSwitch(picked.kind);
      }}
    >
      {choices.map((info) => (
        <option key={info.kind} value={info.kind}>
          {OPENINGS[info.kind]}
        </option>
      ))}
    </Select>
  );
}

/** The blanks after the opening words. */
function Rest({ wallet, permission, onChange }: RestProps) {
  switch (permission.kind) {
    case "program":
      return (
        <AddressField
          label="Program"
          known={PROGRAMS}
          value={permission.programId}
          onChange={(programId) => onChange({ ...permission, programId })}
        />
      );
    case "programScope":
      return <ScopeSentence wallet={wallet} permission={permission} onChange={onChange} />;
    case "replaceAuthority":
      return (
        <RoleSelect
          label="Role"
          wallet={wallet}
          value={permission.roleId}
          onChange={(roleId) => onChange({ ...permission, roleId })}
        />
      );
    case "subAccountV2All":
    case "subAccountV2Sign":
    case "subAccountV2Withdraw":
    case "subAccountV2Toggle":
      return (
        <SubAccountNumber
          wallet={wallet}
          value={permission.subAccountId}
          onChange={(subAccountId) => onChange({ ...permission, subAccountId })}
        />
      );
    default:
      return null;
  }
}

/** A permission as a sentence with blanks. */
export function PermissionSentence({ wallet, permission, onChange, onSwitch }: SentenceProps) {
  const limit = toSpendLimit(permission);
  if (limit !== null) {
    return (
      <SpendSentence
        wallet={wallet}
        limit={limit}
        opening={
          limit.family === "stake" ? (
            <Opening kind={permission.kind} onSwitch={onSwitch} />
          ) : (
            "Spend up to"
          )
        }
        onChange={(next) => onChange(fromSpendLimit(next))}
      />
    );
  }
  if (permission.kind === "manageLocks") {
    return (
      <>
        Hold funds for up to{" "}
        <DurationField
          label="Longest hold"
          value={permission.maxSlots}
          onChange={(maxSlots) => onChange({ ...permission, maxSlots })}
        />
      </>
    );
  }
  return (
    <>
      <Opening kind={permission.kind} onSwitch={onSwitch} />{" "}
      <Rest wallet={wallet} permission={permission} onChange={onChange} />
    </>
  );
}
