//! A Solana chain for one browser tab: LiteSVM behind a few plain functions.
//!
//! The page writes bytes into memory from `allocate`, calls a function, and reads what it left at
//! `answer_pointer`. Everything runs on the tab's one thread.

use std::cell::RefCell;

use litesvm::LiteSVM;
use serde_json::{Value, json};
use solana_account::Account;
use solana_address::Address;
use solana_clock::Clock;
use solana_message::inner_instruction::InnerInstruction;
use solana_transaction::versioned::VersionedTransaction;

const SLOTS_PER_EPOCH: u64 = 432_000;
/// Address, owner, lamports, and whether it is executable. The rest is the account's data.
const ACCOUNT_HEADER: usize = 32 + 32 + 8 + 1;

thread_local! {
    static CHAIN: RefCell<LiteSVM> = RefCell::new(
        LiteSVM::default()
            .with_feature_set(LiteSVM::mainnet_feature_set())
            .with_builtins()
            .with_sysvars()
            .with_precompiles()
            .with_default_programs()
            .with_sigverify(true)
            .with_blockhash_check(true),
    );
    static ANSWER: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

fn answer(bytes: Vec<u8>) {
    ANSWER.set(bytes);
}

/// Nothing secret is made in here: keys come from the page. So "random" bytes may be fixed ones.
fn fill(bytes: &mut [u8]) {
    bytes.fill(7);
}

getrandom_02::register_custom_getrandom!(fixed_bytes_02);

fn fixed_bytes_02(bytes: &mut [u8]) -> Result<(), getrandom_02::Error> {
    fill(bytes);
    Ok(())
}

/// # Safety
/// `pointer` and `length` describe the caller's buffer.
#[unsafe(no_mangle)]
unsafe extern "Rust" fn __getrandom_v03_custom(
    pointer: *mut u8,
    length: usize,
) -> Result<(), getrandom_03::Error> {
    fill(unsafe { std::slice::from_raw_parts_mut(pointer, length) });
    Ok(())
}

/// # Safety
/// `pointer` and `length` must come from one `allocate` that was filled and not released yet.
unsafe fn input<'a>(pointer: *const u8, length: usize) -> &'a [u8] {
    unsafe { std::slice::from_raw_parts(pointer, length) }
}

fn address_at(bytes: &[u8], start: usize) -> Address {
    let mut address = [0; 32];
    address.copy_from_slice(&bytes[start..start + 32]);
    Address::from(address)
}

#[unsafe(no_mangle)]
pub extern "C" fn allocate(length: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; length].into_boxed_slice()).cast()
}

/// # Safety
/// `pointer` and `length` must come from one `allocate`, and are gone afterwards.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn release(pointer: *mut u8, length: usize) {
    drop(unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(pointer, length)) });
}

#[unsafe(no_mangle)]
pub extern "C" fn answer_pointer() -> *const u8 {
    ANSWER.with_borrow(|bytes| bytes.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn answer_length() -> usize {
    ANSWER.with_borrow(Vec::len)
}

/// Moves the clock, in either direction. Old blockhashes stop working.
#[unsafe(no_mangle)]
pub extern "C" fn set_clock(slot: u64, unix_timestamp: i64) {
    CHAIN.with_borrow_mut(|chain| {
        let epoch = slot / SLOTS_PER_EPOCH;
        chain.set_sysvar(&Clock {
            slot,
            epoch,
            leader_schedule_epoch: epoch + 1,
            unix_timestamp,
            epoch_start_timestamp: unix_timestamp,
        });
        chain.expire_blockhash();
    });
}

/// Returns false when the runtime does not accept the account, with the reason as the answer.
///
/// # Safety
/// See `input`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn set_account(pointer: *const u8, length: usize) -> bool {
    let bytes = unsafe { input(pointer, length) };
    let mut lamports = [0; 8];
    lamports.copy_from_slice(&bytes[64..72]);
    let account = Account {
        lamports: u64::from_le_bytes(lamports),
        data: bytes[ACCOUNT_HEADER..].to_vec(),
        owner: address_at(bytes, 32),
        executable: bytes[72] == 1,
        rent_epoch: u64::MAX,
    };
    match CHAIN.with_borrow_mut(|chain| chain.set_account(address_at(bytes, 0), account)) {
        Ok(()) => true,
        Err(error) => {
            answer(error.to_string().into_bytes());
            false
        }
    }
}

/// Answers with the same layout that `set_account` takes, or with nothing if there is no account.
///
/// # Safety
/// `pointer` must hold the 32 bytes of an address. See `input`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn get_account(pointer: *const u8) {
    let address = address_at(unsafe { input(pointer, 32) }, 0);
    let account = CHAIN.with_borrow(|chain| chain.get_account(&address));
    answer(account.map_or_else(Vec::new, |account| {
        let mut bytes = Vec::with_capacity(ACCOUNT_HEADER + account.data.len());
        bytes.extend_from_slice(address.as_ref());
        bytes.extend_from_slice(account.owner.as_ref());
        bytes.extend_from_slice(&account.lamports.to_le_bytes());
        bytes.push(u8::from(account.executable));
        bytes.extend_from_slice(&account.data);
        bytes
    }));
}

#[unsafe(no_mangle)]
pub extern "C" fn rent_for(data_length: usize) -> u64 {
    CHAIN.with_borrow(|chain| chain.minimum_balance_for_rent_exemption(data_length))
}

/// Answers with the 32 bytes that the next transaction has to name.
#[unsafe(no_mangle)]
pub extern "C" fn latest_blockhash() {
    answer(CHAIN.with_borrow(|chain| chain.latest_blockhash().to_bytes().to_vec()));
}

fn describe(call: &InnerInstruction) -> Value {
    json!({
        "programIdIndex": call.instruction.program_id_index,
        "accounts": call.instruction.accounts,
        "data": call.instruction.data,
        "stackHeight": call.stack_height,
    })
}

/// Runs a signed transaction, and keeps what it changed only if `keep` is set and it succeeds.
/// Answers with JSON: its error as the RPC writes it, or null, its logs, its signature, and for each
/// of its instructions the ones that a program called from there.
///
/// # Safety
/// See `input`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn run(pointer: *const u8, length: usize, keep: bool) {
    let bytes = unsafe { input(pointer, length) };
    let transaction: VersionedTransaction = match bincode::deserialize(bytes) {
        Ok(transaction) => transaction,
        Err(error) => {
            return answer(json!({ "unreadable": error.to_string() }).to_string().into_bytes());
        }
    };
    let (error, meta) = CHAIN.with_borrow_mut(|chain| {
        let result = if keep {
            chain.send_transaction(transaction)
        } else {
            chain.simulate_transaction(transaction).map(|info| info.meta)
        };
        match result {
            Ok(meta) => (None, meta),
            Err(failed) => (Some(failed.err), failed.meta),
        }
    });
    let inner: Vec<Vec<Value>> = meta
        .inner_instructions
        .iter()
        .map(|calls| calls.iter().map(describe).collect())
        .collect();
    let result = json!({
        "err": error,
        "logs": meta.logs,
        "unitsConsumed": meta.compute_units_consumed,
        "signature": meta.signature.to_string(),
        "fee": meta.fee,
        "innerInstructions": inner,
    });
    answer(result.to_string().into_bytes());
}
