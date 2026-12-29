import type { AppId } from "./examples.ts";

/** The words on an app's own web page. Its amounts are what the app does in `examples.ts`. */
export interface Site {
  readonly domain: string;
  readonly headline: string;
  readonly pitch: string;
}

/** All of them are made up, like their addresses. */
export const SITES: Record<AppId, Site> = {
  grow: {
    domain: "grow.example",
    headline: "Invest every month, and let it grow",
    pitch: "Pick how much. It can never take more.",
  },
  arcade: {
    domain: "arcade.example",
    headline: "One more round?",
    pitch: "Play all you like for 20 USDC a week.",
  },
  agent: {
    domain: "agent.example",
    headline: "What can I do for you?",
    pitch: "Spends 0.6 SOL a week on what you ask for.",
  },
  shop: {
    domain: "shop.example",
    headline: "Good coffee, every day",
    pitch: "One cup a day for 5 USDC, paid automatically.",
  },
  phone: {
    domain: "phone.example",
    headline: "Tap to pay",
    pitch: "Approve once, then tap for an hour.",
  },
  staker: {
    domain: "staking.example",
    headline: "Put your SOL to work",
    pitch: "Stakes 2 SOL for you every week.",
  },
  desk: {
    domain: "desk.example",
    headline: "Check in now, pay later",
    pitch: "Holds 30 SOL for 3 days. It stays in your swig.",
  },
  trader: {
    domain: "trader.example",
    headline: "Trade with a small part",
    pitch: "Trades from its own sub-account, never from the rest.",
  },
  keeper: {
    domain: "vault.example",
    headline: "Savings behind a door",
    pitch: "Draws 0.4 SOL a week from your vault.",
  },
  accountant: {
    domain: "accountant.example",
    headline: "Your bills, paid",
    pitch: "Pays 200 USDC of bills every week.",
  },
  admin: {
    domain: "admin.example",
    headline: "The front desk of your swig",
    pitch: "Lets people in and out. Never touches the money.",
  },
  recovery: {
    domain: "recovery.example",
    headline: "Lost a key?",
    pitch: "Puts in a new one. Nothing else.",
  },
  own: {
    domain: "your-app.example",
    headline: "This could be your app",
    pitch: "Pick any of the 27 permissions and see what happens.",
  },
};
