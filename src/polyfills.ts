import { Buffer } from "buffer";

// @solana/web3.js and @swig-wallet/classic use Node's Buffer as a global.
globalThis.Buffer ??= Buffer;
