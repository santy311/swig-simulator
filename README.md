# Swig Simulator

See how a swig works: create one, let an app in with a limit, and move a slider to watch what the app
can and cannot take. No code.

The real Swig program decides every attempt, on a small Solana chain that runs inside the page. What it
allows is sent there as a transaction. Nothing touches mainnet, and nothing is stored on a server.

## Start

You need Node 24 or newer and [pnpm](https://pnpm.io).

```sh
pnpm install
pnpm dev
```

Open http://localhost:5420. It needs a browser with 64-bit WebAssembly memory: Chrome or Firefox.
Safari does not have that yet, and neither does any browser on an iPhone.

To publish it, import the repository in Vercel and keep the defaults. Any static host can serve `dist`
after `pnpm build` too, but then "Open in Explorer" does not work.

## The story

1. **Choose how you control it**: passkey, social login, Ethereum wallet, Solana wallet or another
   program. That becomes the first role, and it creates the swig.
2. **See the swig** on the left: its balance and everyone who can use it. Below it are the apps you can
   add.
3. **Point at an app**: its web page opens next to the swig. "Add Shop to my swig" shows a popup with
   exactly what the role may do, and you approve it or not. Grow invests every month: scroll to how
   much, and that is also all it may spend. Arcade will try to take more than its limit. Only in your
   own app you pick the permissions.
4. **Play 3 months, or move the slider**: they go by one payment at a time. An app wants
   something, and your swig says yes or no. Its limit is drawn as the payments that fit in it: each one
   that is allowed uses up its piece, and one that is refused stays outside. Below it, every week shows
   what each app got, and a red cross when it was refused something. The total at the end has both. A
   new week or month fills the limit again. In week 7 Arcade is hacked, and the thief goes for
   everything. Slide back to look at an earlier week.
5. **Read the transactions** below it, with their signatures. Each one opens to show what changed, and
   the program's log, and has a link to Solana Explorer. What was refused is never sent, so it has no
   signature.

The apps are examples, and so are their pages. Taking money is a transfer to an address made for that
app, and nothing is really invested. Social login and "another program" are approved by a stand-in
program instead of a real login or multisig.

## Every permission

Point at anyone in the swig, yourself included, to see their page. On a touch screen or in a narrow
window, tap or click instead.

**The example apps** have one fixed role each. "See role" shows it again, and "Remove" takes it out of
the swig. An app that does nothing by itself has a button for the one thing it does, and says why when the
program refuses it. Only Grow's amount can change: scroll to another one on its page, and approve it.

**Your own app** has no fixed role, and neither do you:

- **What it may do**: one sentence for each permission. Anything underlined can be changed, including
  which permission it is. "Add one of the 27 permissions" lists them all, in seven groups: click one, or
  drag it up to the others.
- **How it signs**: with one of four kinds of keys, for every transaction or for a session. You choose
  that for your own app before you approve it, and then it stays.
- **What if it tries to…?** Pick any action, every day, week or month, or only when you press its button.
  You see what your swig will say to that before you approve anything, and "Allow it" adds what is
  missing.

"More apps" has a ready-made role for the less common permissions: staking, holds, sub-accounts,
sessions, limits on another program, managing roles and recovering a key.

It covers all 27 permissions of the mainnet program and all four key types (Ed25519, Secp256k1,
Secp256r1 and program), each with or without sessions.

## Good to know

- **Time is counted in slots.** A day is 432,000 slots, at the current target of 200 ms per slot. The
  length is `SLOT_MS` in `src/chain/config.ts`. A month is four weeks, so every month begins on a
  Monday.
- **Limits that only pay one address refill later.** The program counts their window from the first
  payment, not from the start of the month. The slider's tries are spaced so that they fit.
- **Every visitor has their own chain**, with its own time. It is saved in the browser with your swig,
  so both are still there after a reload.
- **Tokens are a fixed list**, because public mainnet servers do not answer web pages.
- **Keys are test keys**, kept unencrypted in the browser's local storage. Never send real funds to
  them.
- **Oracle limits are missing** because the mainnet program does not have them yet.

## Open in Explorer

Solana Explorer cannot ask a chain that lives in your browser. So the link brings the transaction along,
and `api/explorer.ts`, a small Vercel function, unpacks it and answers Explorer's questions. It shows
what the page recorded: it is not proof from a public network. The first time, Explorer asks whether you
trust this site as a custom cluster.

Three things keep others from abusing the function:

- **Only Explorer gets through.** `vercel.json` turns away every other request before the function runs.
- **It does little.** It takes short links and short questions, checks the signatures, and only answers
  what Explorer needs. It never calls another server.
- **A rate limit** of 300 requests in 10 minutes for each IP address, which is about 17 transactions. It
  is a firewall rule in the Vercel project, because it cannot be set in `vercel.json`. In a new project,
  add it under Firewall: path starts with `/api/`, rate limit, fixed window, 600 seconds, 300 requests,
  by IP address, then 429.

## Work on it

| Folder      | Holds                                               |
| ----------- | --------------------------------------------------- |
| `src/chain` | The chain in the page: time, balances, transactions |
| `src/swig`  | Permissions, keys, instructions, reading a wallet   |
| `src/app`   | State, the story, examples, wording, explanations   |
| `src/ui`    | React components and styles                         |
| `runtime`   | The Rust source of that chain                       |
| `api`       | The Vercel function behind "Open in Explorer"       |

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
