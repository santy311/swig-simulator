# Swig Simulator

See how a swig works: create one, let an app in with a limit, and move a slider to watch what the app
can and cannot take. No code.

The real Swig program decides every attempt, on a small Solana chain that runs inside the page. What it
allows is sent there as a transaction. There is no server, and nothing touches mainnet.

## Start

You need Node 24 or newer and [pnpm](https://pnpm.io).

```sh
pnpm install
pnpm dev
```

Open http://localhost:5420. It needs a browser with 64-bit WebAssembly memory: Chrome or Firefox.
Safari does not have that yet, and neither does any browser on an iPhone.

To publish it, `pnpm build` and serve `dist` from any static host.

## The story

1. **Choose how you control it**: passkey, social login, Ethereum wallet, Solana wallet or another
   program. That becomes the first role, and it creates the swig.
2. **See the swig** on the left: its balance and everyone who can use it. Below it are the apps that
   support Swig.
3. **Point at an app**: its web page fills the rest of the screen. "Add role" opens a popup with
   exactly what the role may do, and you take it or leave it. Grow invests every month: scroll to
   how much, and that is also all it may spend. Arcade will try to take more than its limit. Only in
   your own app you pick the permissions.
4. **Press play, or move the slider**: three months go by, one week at a time. Money flies from the
   swig into each app's limit and on to its page, or bounces back when it does not fit. In week 7
   Arcade is hacked, and the thief goes for everything. Slide back to look at an earlier week.
5. **Read the transactions** below it, with their signatures. Each one opens to show what changed, and
   the program's log. What was refused is never sent, so it has no signature.

The apps are examples, and so are their pages. Taking money is a transfer to an address made for that
app, and nothing is really invested. Social login and "another program" are approved by a stand-in
program instead of a real login or multisig.

## Every permission

Point at anyone in the swig, yourself included, to see their page. On a touch screen or in a narrow
window, tap or click instead.

**The example apps** have one fixed role each. Their page has a button for the one thing they do, says
why when the program would refuse it, and shows the role again with "See role". Only Grow's amount can
change: scroll to another one on its page, and approve it.

**Your own app**, and you, can change everything:

- **What it may do**: one sentence for each permission. Anything underlined can be changed, including
  which permission it is. "Add a permission" lists all of them: click one, or drag it onto the role.
- **What it tries**: any action, every day, week or month, or only when you press "Try it now". You see
  whether the program would allow it before you send it, with a way out if not: allow it, or skip to
  the refill.

"More apps" has a ready-made role for the less common permissions: staking, holds, sub-accounts,
sessions, limits on another program, managing roles and recovering a key.

It covers all 27 permissions of the mainnet program and all four key types (Ed25519, Secp256k1,
Secp256r1 and program), each with or without sessions.

## Good to know

- **Time is counted in slots.** A day is 432,000 slots, at the current target of 200 ms per slot. The
  length is `SLOT_MS` in `src/chain/config.ts`. A month is 30 days.
- **Limits that only pay one address refill later.** The program counts their window from the first
  payment, not from the start of the month. The slider's tries are spaced so that they fit.
- **Every visitor has their own chain**, with its own time. It is saved in the browser with your swig,
  so both are still there after a reload.
- **Tokens are a fixed list**, because public mainnet servers do not answer web pages.
- **Keys are test keys**, kept unencrypted in the browser's local storage. Never send real funds to
  them.
- **Oracle limits are missing** because the mainnet program does not have them yet.

## Work on it

| Folder      | Holds                                               |
| ----------- | --------------------------------------------------- |
| `src/chain` | The chain in the page: time, balances, transactions |
| `src/swig`  | Permissions, keys, instructions, reading a wallet   |
| `src/app`   | State, the story, examples, wording, explanations   |
| `src/ui`    | React components and styles                         |
| `runtime`   | The Rust source of that chain                       |

```sh
pnpm test        # every permission and key type, on both chains
pnpm typecheck
pnpm lint
pnpm build
```

The chain is [LiteSVM](https://github.com/LiteSVM/litesvm), built for browsers from `runtime`. The tests
run on it and again on [surfpool](https://github.com/solana-foundation/surfpool), to check that both
decide the same. If you have no surfpool 1.12.0 or newer, the first run downloads the official release
(about 32 MB) into `.surfpool/`.

```sh
pnpm accounts    # copy the newest Swig program and tokens from mainnet
pnpm runtime     # rebuild the chain after a change in `runtime`; needs rustup
```
