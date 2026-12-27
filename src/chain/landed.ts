/** What an RPC tells about a transaction that landed, with the transaction itself as base64. */
export interface LandedTransaction {
  readonly slot: number;
  /** Unix seconds. A surfpool does not know it right away. */
  readonly blockTime: number | null;
  readonly version: 0;
  readonly transaction: readonly [string, "base64"];
  readonly meta: {
    readonly err: null;
    readonly fee: number;
    readonly computeUnitsConsumed: number;
    readonly logMessages: readonly string[];
    readonly preBalances: readonly number[];
    readonly postBalances: readonly number[];
    readonly preTokenBalances: readonly TokenBalance[];
    readonly postTokenBalances: readonly TokenBalance[];
    /** What programs called, by the instruction that they were called from. */
    readonly innerInstructions: readonly {
      readonly index: number;
      readonly instructions: readonly InnerInstruction[];
    }[];
  };
}

export interface TokenBalance {
  readonly accountIndex: number;
  readonly mint: string;
  readonly owner: string;
  readonly programId: string;
  readonly uiTokenAmount: {
    readonly amount: string;
    readonly decimals: number;
    readonly uiAmount: number;
    readonly uiAmountString: string;
  };
}

/** Programs and accounts are positions in the transaction's list of accounts. */
export interface InnerInstruction {
  readonly programIdIndex: number;
  readonly accounts: readonly number[];
  /** As base58. */
  readonly data: string;
  readonly stackHeight: number;
}

/** Makes it short enough for a link. `api/explorer.ts` unpacks it. */
export async function pack(landed: LandedTransaction): Promise<string> {
  const { slot, blockTime, version, transaction, meta } = landed;
  const text = JSON.stringify({ slot, blockTime, version, transaction, meta });
  const packed = new Blob([text]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  const bytes = Buffer.from(await new Response(packed).arrayBuffer());
  return bytes.toString("base64").replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
