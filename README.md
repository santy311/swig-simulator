# Swig Simulator

See how a swig works: create one, let an app in with a limit, and move a slider to watch what the app
can and cannot take. No code.

Every attempt is a real transaction against the real Swig program, on a copy of Solana mainnet that
runs on your machine. Nothing touches mainnet.

## Start

You need Node 24 or newer and [pnpm](https://pnpm.io).

```sh
pnpm install
pnpm dev
```

Open http://localhost:5420. `pnpm dev` starts both the mainnet fork and the web app, and stopping it
stops both.

The fork needs [surfpool](https://github.com/solana-foundation/surfpool) 1.12.0 or newer, because
older versions cannot run Swig's current mainnet build. If yours is older or missing, the first start
downloads the official release (about 32 MB) into `.surfpool/`, checks its checksum and uses that
copy. Your own install is left alone.

| Variable                      | Use                                                                    |
| ----------------------------- | ---------------------------------------------------------------------- |
| `SURFPOOL_BIN`                | Path of the surfpool to run                                            |
| `SURFPOOL_DATASOURCE_RPC_URL` | Mainnet RPC to copy accounts from. Set it if the public one limits you |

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
5. **Read the transactions** below it. Each one opens to show what changed, and the program's log.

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
- **Restarting the chain clears it.** Your last swig is gone and you create a new one.
- **Keys are test keys**, kept unencrypted in the browser's local storage. Never send real funds to
  them.
- **Oracle limits are missing** because the mainnet program does not have them yet.

## Work on it

| Folder      | Holds                                              |
| ----------- | -------------------------------------------------- |
| `scripts`   | Starts surfpool and the web app                    |
| `src/chain` | Clock, time travel, balances, sending transactions |
| `src/swig`  | Permissions, keys, instructions, reading a wallet  |
| `src/app`   | State, the story, examples, wording, explanations  |
| `src/ui`    | React components and styles                        |

```sh
pnpm test        # every permission and key type against the real program
pnpm typecheck
pnpm lint
pnpm build
```

The first test run saves the accounts it needs from mainnet into `.surfpool/`. After that, tests run
offline.
