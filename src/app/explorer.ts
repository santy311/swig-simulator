/**
 * Opens a transaction in Solana Explorer. Explorer asks this site about it, and `api/explorer.ts`
 * answers from what the link itself holds.
 */
export function explorerLink(signature: string, packed: string): string {
  const rpc = `${window.location.origin}/api/explorer?t=${packed}`;
  return `https://explorer.solana.com/tx/${signature}?cluster=custom&customUrl=${encodeURIComponent(rpc)}`;
}
