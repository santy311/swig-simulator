import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
} from "@solana/spl-token";
import {
  Authorized,
  LAMPORTS_PER_SOL,
  Lockup,
  PublicKey,
  StakeProgram,
  SystemProgram,
  TransactionInstruction,
} from "@solana/web3.js";
import {
  getAddAuthorizationLockInstructions,
  getCloseSwigInstructions,
  getCloseSwigTokenAccountInstructions,
  getCreateSessionInstructions,
  getCreateSubAccountInstructions,
  getInstructionsFromContext,
  getRemoveAuthorityInstructions,
  getRemoveAuthorizationLockInstructions,
  getSignInstructions,
  getToggleSubAccountInstructions,
  getUpdateAuthorityInstructions,
  getWithdrawFromSubAccountInstructions,
  SolInstruction,
  type Swig,
  type SwigInstructionOptions,
  updateAuthorityReplaceAllActions,
} from "@swig-wallet/classic";
import {
  STAKE_SPACE,
  stakeAddress,
  subAccountV1Address,
  subAccountV2Address,
  vaultAddress,
  vaultSeed,
  walletAddress,
} from "./addresses.ts";
import {
  type AuthorityKey,
  approvalInstruction,
  keypairFrom,
  type Proof,
  proofOf,
  replacementBytes,
  toAuthorityInfo,
} from "./keys.ts";
import { encodePermissions, type Permission } from "./permissions.ts";
import {
  type Actor,
  type BuiltInstructions,
  closeSubAccount,
  createSubAccount,
  removeAuthority,
  replaceAuthority,
  setRentClaimer,
  signWithSubAccount,
  toggleSubAccount,
  withdrawFromSubAccount,
  withdrawFromSubAccountV1,
} from "./rawInstructions.ts";
import { type SubAccountRef, type Token, tokenAccountOf, tokenProgramId } from "./wallet.ts";

const MEMO_PROGRAM = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");

/** A large mainnet validator. Its vote account is in `accounts.json`. */
const VALIDATOR = new PublicKey("he1iusunGwqrNtafDtLdhsUQDFvo13z9sUa36PauBtk");

/** Everything a role can attempt. `null` token means SOL. Amounts are base units. */
export type Action =
  | { readonly kind: "sendSol"; readonly amount: bigint; readonly to: string }
  | {
      readonly kind: "sendToken";
      readonly token: Token;
      readonly amount: bigint;
      readonly to: string;
    }
  | { readonly kind: "memo"; readonly text: string }
  | { readonly kind: "stake"; readonly amount: bigint; readonly index: number }
  | { readonly kind: "unstake"; readonly index: number }
  | { readonly kind: "withdrawStake"; readonly index: number; readonly amount: bigint }
  | { readonly kind: "drawFromVault"; readonly amount: bigint }
  | { readonly kind: "startSession"; readonly slots: bigint; readonly sessionSecret: string }
  | {
      readonly kind: "addRole";
      readonly key: AuthorityKey;
      readonly sessionSlots: bigint | null;
      readonly permissions: readonly Permission[];
    }
  | {
      readonly kind: "updateRole";
      readonly roleId: number;
      readonly permissions: readonly Permission[];
    }
  | { readonly kind: "removeRole"; readonly roleId: number }
  | {
      readonly kind: "replaceKey";
      readonly roleId: number;
      readonly key: Exclude<AuthorityKey, { kind: "program" }>;
    }
  | { readonly kind: "createSubAccount"; readonly version: 1 | 2 }
  | {
      readonly kind: "sendFromSubAccount";
      readonly from: SubAccountRef;
      readonly amount: bigint;
      readonly to: string;
    }
  | {
      readonly kind: "withdrawFromSubAccount";
      readonly from: SubAccountRef;
      readonly amount: bigint;
    }
  | { readonly kind: "toggleSubAccount"; readonly target: SubAccountRef; readonly enabled: boolean }
  | { readonly kind: "closeSubAccount"; readonly target: SubAccountRef }
  | {
      readonly kind: "lock";
      readonly token: Token | null;
      readonly amount: bigint;
      readonly slots: bigint;
    }
  | { readonly kind: "releaseLock"; readonly lockId: number }
  | { readonly kind: "setRentClaimer"; readonly to: string }
  | { readonly kind: "closeTokenAccount"; readonly token: Token; readonly to: string }
  | { readonly kind: "closeWallet"; readonly to: string };

export interface ActionContext {
  readonly swig: Swig;
  readonly slot: bigint;
  readonly roleId: number;
  readonly key: AuthorityKey;
  /** The temporary key of the role's current session, if it was ever started. */
  readonly sessionSecret: string | null;
  /** Pays network fees and rent, so the wallet's own numbers only show what roles did. */
  readonly sponsor: PublicKey;
}

/** Thrown before anything reaches the chain, with a message meant for the person. */
export class ActionError extends Error {}

/** The SDK signs for a new or a changed role with the role's own key, never with its session's. */
const NEEDS_OWN_KEY = "In the simulator, a role with sessions cannot approve this.";

function pickProof(context: ActionContext, isSessionBased: boolean, action: Action): Proof {
  // A session role signs with its temporary key for everything except starting a session.
  if (!isSessionBased || action.kind === "startSession") return proofOf(context.key);
  if (context.sessionSecret === null) {
    throw new ActionError("This role works through sessions. Start a session first.");
  }
  return { kind: "signature", signer: keypairFrom(context.sessionSecret) };
}

export async function buildAction(
  context: ActionContext,
  action: Action,
): Promise<BuiltInstructions> {
  const { swig, sponsor, roleId, slot } = context;
  const role = swig.findRoleById(roleId);
  if (role === null) throw new ActionError("This role no longer exists.");

  const proof = pickProof(context, role.isSessionBased(), action);
  const config = new PublicKey(swig.address.toBytes());
  const wallet = walletAddress(config);
  const walletId = Uint8Array.from(swig.id);
  const actor: Actor = { role, proof, slot };

  /** SDK options for this proof. `second` is the account an approving program must also be shown. */
  const optionsFor = (second: PublicKey): SwigInstructionOptions => {
    switch (proof.kind) {
      case "signature":
        return { payer: sponsor };
      case "message":
        return { payer: sponsor, currentSlot: slot, signingFn: proof.sign };
      case "approval":
        return { payer: sponsor, preInstructions: [approvalInstruction(proof, config, second)] };
    }
  };
  const signers = proof.kind === "signature" ? [proof.signer] : [];
  const built = (instructions: TransactionInstruction[]): BuiltInstructions => ({
    instructions,
    signers,
  });
  const asWallet = async (
    inner: TransactionInstruction[],
    before: TransactionInstruction[] = [],
  ): Promise<BuiltInstructions> =>
    built([
      ...before,
      ...(await getSignInstructions(swig, roleId, inner, false, optionsFor(wallet))),
    ]);

  switch (action.kind) {
    case "sendSol":
      return asWallet([
        SystemProgram.transfer({
          fromPubkey: wallet,
          toPubkey: new PublicKey(action.to),
          lamports: action.amount,
        }),
      ]);

    case "sendToken": {
      const { token } = action;
      const owner = new PublicKey(action.to);
      const mint = new PublicKey(token.mint);
      const program = tokenProgramId(token);
      const destination = tokenAccountOf(owner, token);
      return asWallet(
        [
          createTransferCheckedInstruction(
            tokenAccountOf(wallet, token),
            mint,
            destination,
            wallet,
            action.amount,
            token.decimals,
            [],
            program,
          ),
        ],
        // The recipient's token account is opened by the sponsor, outside the role's permissions.
        [
          createAssociatedTokenAccountIdempotentInstruction(
            sponsor,
            destination,
            owner,
            mint,
            program,
          ),
        ],
      );
    }

    case "memo":
      return asWallet([
        new TransactionInstruction({
          programId: MEMO_PROGRAM,
          keys: [{ pubkey: wallet, isSigner: true, isWritable: false }],
          data: Buffer.from(action.text, "utf8"),
        }),
      ]);

    case "stake": {
      const stake = await stakeAddress(wallet, action.index);
      return asWallet([
        SystemProgram.createAccountWithSeed({
          fromPubkey: wallet,
          newAccountPubkey: stake,
          basePubkey: wallet,
          seed: `stake-${action.index}`,
          lamports: Number(action.amount),
          space: STAKE_SPACE,
          programId: StakeProgram.programId,
        }),
        StakeProgram.initialize({
          stakePubkey: stake,
          authorized: new Authorized(wallet, wallet),
          lockup: Lockup.default,
        }),
        ...StakeProgram.delegate({
          stakePubkey: stake,
          authorizedPubkey: wallet,
          votePubkey: VALIDATOR,
        }).instructions,
      ]);
    }

    case "unstake":
      return asWallet(
        StakeProgram.deactivate({
          stakePubkey: await stakeAddress(wallet, action.index),
          authorizedPubkey: wallet,
        }).instructions,
      );

    case "withdrawStake":
      return asWallet(
        StakeProgram.withdraw({
          stakePubkey: await stakeAddress(wallet, action.index),
          authorizedPubkey: wallet,
          toPubkey: wallet,
          lamports: Number(action.amount),
        }).instructions,
      );

    case "drawFromVault":
      return asWallet([
        SystemProgram.nonceWithdraw({
          noncePubkey: await vaultAddress(sponsor, wallet),
          authorizedPubkey: wallet,
          toPubkey: wallet,
          lamports: Number(action.amount),
        }),
      ]);

    case "startSession":
      return built(
        await getCreateSessionInstructions(
          swig,
          roleId,
          keypairFrom(action.sessionSecret).publicKey,
          action.slots,
          optionsFor(sponsor),
        ),
      );

    case "addRole": {
      if (role.isSessionBased()) throw new ActionError(NEEDS_OWN_KEY);
      // Called on the authority directly: the SDK helper would add "any program" to the list.
      const options = optionsFor(sponsor);
      return built(
        getInstructionsFromContext(
          await role.authority.addAuthority({
            swigAddress: swig.address,
            payer: sponsor,
            actingRoleId: roleId,
            actions: encodePermissions(action.permissions),
            newAuthorityInfo: toAuthorityInfo(action.key, action.sessionSlots),
            options: {
              ...options,
              preInstructions: options.preInstructions?.map(SolInstruction.from),
              postInstructions: undefined,
            },
          }),
        ),
      );
    }

    case "updateRole":
      if (role.isSessionBased()) throw new ActionError(NEEDS_OWN_KEY);
      return built(
        await getUpdateAuthorityInstructions(
          swig,
          roleId,
          action.roleId,
          updateAuthorityReplaceAllActions(encodePermissions(action.permissions)),
          optionsFor(sponsor),
        ),
      );

    case "removeRole":
      return role.isSessionBased()
        ? removeAuthority(actor, config, sponsor, action.roleId)
        : built(
            await getRemoveAuthorityInstructions(swig, roleId, action.roleId, optionsFor(sponsor)),
          );

    case "replaceKey": {
      const target = swig.findRoleById(action.roleId);
      if (target === null) throw new ActionError("The role to change no longer exists.");
      return replaceAuthority(actor, config, target, replacementBytes(action.key));
    }

    case "createSubAccount":
      return action.version === 1
        ? built(await getCreateSubAccountInstructions(swig, roleId, optionsFor(sponsor)))
        : createSubAccount(actor, config, sponsor, swig.subAccountV2Counter() ?? 0);

    case "sendFromSubAccount": {
      const { from } = action;
      const transfer = (address: PublicKey) =>
        SystemProgram.transfer({
          fromPubkey: address,
          toPubkey: new PublicKey(action.to),
          lamports: action.amount,
        });
      if (from.version === 2) {
        return signWithSubAccount(actor, config, from.id, [
          transfer(subAccountV2Address(config, from.id)),
        ]);
      }
      if (from.id !== roleId) {
        throw new ActionError("Only the role that owns this sub-account can spend from it.");
      }
      const address = subAccountV1Address(walletId, roleId);
      return built(
        await getSignInstructions(swig, roleId, [transfer(address)], true, optionsFor(address)),
      );
    }

    case "withdrawFromSubAccount": {
      const { from, amount } = action;
      if (from.version === 2) {
        return withdrawFromSubAccount(actor, config, sponsor, from.id, amount);
      }
      if (proof.kind === "approval") {
        return withdrawFromSubAccountV1(actor, config, walletId, sponsor, from.id, amount);
      }
      return built(
        await getWithdrawFromSubAccountInstructions(
          swig,
          roleId,
          { amount, subAccountRoleId: from.id },
          optionsFor(sponsor),
        ),
      );
    }

    case "toggleSubAccount":
      return action.target.version === 2
        ? toggleSubAccount(actor, config, sponsor, action.target.id, action.enabled)
        : built(
            await getToggleSubAccountInstructions(
              swig,
              roleId,
              action.enabled,
              action.target.id,
              optionsFor(sponsor),
            ),
          );

    case "closeSubAccount": {
      const claimer = swig.rentClaimer();
      return closeSubAccount(
        actor,
        config,
        walletId,
        sponsor,
        action.target,
        claimer === null ? null : new PublicKey(claimer.toBytes()),
      );
    }

    case "lock":
      return built(
        await getAddAuthorizationLockInstructions(
          swig,
          roleId,
          {
            assetAccount: action.token === null ? wallet : tokenAccountOf(wallet, action.token),
            mint: action.token === null ? undefined : new PublicKey(action.token.mint),
            amount: action.amount,
            expirySlot: slot + action.slots,
          },
          optionsFor(wallet),
        ),
      );

    case "releaseLock":
      return built(
        await getRemoveAuthorizationLockInstructions(
          swig,
          roleId,
          { lockId: action.lockId },
          optionsFor(wallet),
        ),
      );

    case "setRentClaimer":
      return setRentClaimer(actor, config, sponsor, new PublicKey(action.to));

    case "closeTokenAccount": {
      const destination = new PublicKey(action.to);
      return built(
        await getCloseSwigTokenAccountInstructions(
          swig,
          roleId,
          {
            destination,
            tokenProgram: tokenProgramId(action.token),
            tokenAccounts: [tokenAccountOf(wallet, action.token)],
          },
          optionsFor(destination),
        ),
      );
    }

    case "closeWallet": {
      const destination = new PublicKey(action.to);
      return built(
        await getCloseSwigInstructions(swig, roleId, { destination }, optionsFor(destination)),
      );
    }
  }
}

/** Opens the demo vault: a nonce account the wallet can withdraw from, paid for by the sponsor. */
export async function openVaultInstructions(
  sponsor: PublicKey,
  config: PublicKey,
): Promise<TransactionInstruction[]> {
  const wallet = walletAddress(config);
  return SystemProgram.createNonceAccount({
    fromPubkey: sponsor,
    basePubkey: sponsor,
    seed: vaultSeed(wallet),
    noncePubkey: await vaultAddress(sponsor, wallet),
    authorizedPubkey: wallet,
    lamports: 5 * LAMPORTS_PER_SOL,
  }).instructions;
}
