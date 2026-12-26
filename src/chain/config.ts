/** Dedicated ports, so time travel here never disturbs another local validator on 8899. */
export const RPC_PORT = 8999;
export const WS_PORT = 9000;
export const TPU_PORT = 9001;
export const WEB_PORT = 5420;

/**
 * Mainnet's target slot time since 9 October 2026 (SIMD-0525). It was 400 ms before.
 * The fork is started with this value, so a "day" here is the same number of slots as on mainnet.
 * https://solana.com/upgrades/reduced-slot-times
 */
export const SLOT_MS = 200;

/** SBPF v3 programs such as Swig fail with `InvalidProgramForExecution` on older releases. */
export const MINIMUM_SURFPOOL = "1.12.0";
