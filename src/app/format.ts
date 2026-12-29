import type { Token } from "../swig/wallet.ts";

export const SOL_DECIMALS = 9;

/** 1500000000n with 9 decimals reads "1.5". Never rounds. */
export function formatAmount(amount: bigint, decimals: number): string {
  const digits = amount.toString().padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals);
  const fraction = digits.slice(digits.length - decimals).replace(/0+$/, "");
  const grouped = whole.replace(/\B(?=(\d{3})+$)/g, ",");
  return fraction === "" ? grouped : `${grouped}.${fraction}`;
}

const DECIMAL = /^\d*\.?\d*$/;
/** The program counts in 64 bits. */
const LARGEST = 2n ** 64n - 1n;

/** Null for anything but a plain amount that the asset can have and the program can count. */
export function parseAmount(text: string, decimals: number): bigint | null {
  const plain = text.replaceAll(",", "").trim();
  if (plain === "" || plain === "." || !DECIMAL.test(plain)) return null;
  const [whole = "", fraction = ""] = plain.split(".");
  if (fraction.length > decimals) return null;
  const amount = BigInt(`${whole || "0"}${fraction.padEnd(decimals, "0")}`);
  return amount > LARGEST ? null : amount;
}

export function decimalsOf(token: Token | null): number {
  return token === null ? SOL_DECIMALS : token.decimals;
}

export function symbolOf(token: Token | null): string {
  return token === null ? "SOL" : token.symbol;
}

export function formatAsset(amount: bigint, token: Token | null): string {
  return `${formatAmount(amount, decimalsOf(token))} ${symbolOf(token)}`;
}

export function shorten(address: string): string {
  return address.length <= 12 ? address : `${address.slice(0, 4)}…${address.slice(-4)}`;
}
