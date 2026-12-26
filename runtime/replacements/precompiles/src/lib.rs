//! Stands in for `agave-precompiles`, with the one signature check that Swig needs from it:
//! secp256r1, for passkeys. Its rules are Agave's; OpenSSL is replaced by the `p256` crate.

use agave_feature_set::FeatureSet;
use p256::ecdsa::{Signature, VerifyingKey, signature::Verifier};
use p256::elliptic_curve::scalar::IsHigh;
use solana_message::compiled_instruction::CompiledInstruction;
use solana_precompile_error::PrecompileError;
use solana_pubkey::Pubkey;

const MOST_SIGNATURES: usize = 8;
const HEADER_LENGTH: usize = 2;
const OFFSETS_LENGTH: usize = 14;
const SIGNATURE_LENGTH: usize = 64;
const PUBLIC_KEY_LENGTH: usize = 33;
/// Instead of an instruction's index: the data is in this instruction itself.
const THIS_INSTRUCTION: u16 = u16::MAX;

pub struct Precompile {
    pub program_id: Pubkey,
    pub feature: Option<Pubkey>,
}

impl Precompile {
    pub fn verify(
        &self,
        data: &[u8],
        instruction_datas: &[&[u8]],
        _feature_set: &FeatureSet,
    ) -> Result<(), PrecompileError> {
        verify_secp256r1(data, instruction_datas)
    }
}

static PRECOMPILES: [Precompile; 1] = [Precompile {
    program_id: solana_sdk_ids::secp256r1_program::ID,
    feature: None,
}];

pub fn get_precompiles<'a>() -> &'a [Precompile] {
    &PRECOMPILES
}

pub fn get_precompile<F: Fn(&Pubkey) -> bool>(
    program_id: &Pubkey,
    _is_enabled: F,
) -> Option<&'static Precompile> {
    PRECOMPILES
        .iter()
        .find(|precompile| precompile.program_id == *program_id)
}

pub fn is_precompile<F: Fn(&Pubkey) -> bool>(program_id: &Pubkey, is_enabled: F) -> bool {
    get_precompile(program_id, is_enabled).is_some()
}

pub fn verify_if_precompile(
    program_id: &Pubkey,
    instruction: &CompiledInstruction,
    all_instructions: &[CompiledInstruction],
    _feature_set: &FeatureSet,
) -> Result<(), PrecompileError> {
    if !is_precompile(program_id, |_| true) {
        return Ok(());
    }
    let datas: Vec<&[u8]> = all_instructions
        .iter()
        .map(|entry| entry.data.as_slice())
        .collect();
    verify_secp256r1(&instruction.data, &datas)
}

fn verify_secp256r1(data: &[u8], instruction_datas: &[&[u8]]) -> Result<(), PrecompileError> {
    let count = usize::from(
        *data
            .first()
            .ok_or(PrecompileError::InvalidInstructionDataSize)?,
    );
    if count == 0 || count > MOST_SIGNATURES || data.len() < HEADER_LENGTH + count * OFFSETS_LENGTH
    {
        return Err(PrecompileError::InvalidInstructionDataSize);
    }
    for offsets in data[HEADER_LENGTH..]
        .chunks_exact(OFFSETS_LENGTH)
        .take(count)
    {
        let field = |index: usize| u16::from_le_bytes([offsets[index * 2], offsets[index * 2 + 1]]);
        let slice = |start: u16, length: usize, instruction: u16| {
            slice_of(data, instruction_datas, instruction, start, length)
        };
        let signature = slice(field(0), SIGNATURE_LENGTH, field(1))?;
        let public_key = slice(field(2), PUBLIC_KEY_LENGTH, field(3))?;
        let message = slice(field(4), usize::from(field(5)), field(6))?;

        // Refuses r and s outside 1..order.
        let signature =
            Signature::from_slice(signature).map_err(|_| PrecompileError::InvalidSignature)?;
        // The upper half would be a second valid signature for the same message.
        if bool::from(signature.s().is_high()) {
            return Err(PrecompileError::InvalidSignature);
        }
        VerifyingKey::from_sec1_bytes(public_key)
            .map_err(|_| PrecompileError::InvalidPublicKey)?
            .verify(message, &signature)
            .map_err(|_| PrecompileError::InvalidSignature)?;
    }
    Ok(())
}

fn slice_of<'a>(
    data: &'a [u8],
    instruction_datas: &[&'a [u8]],
    instruction: u16,
    start: u16,
    length: usize,
) -> Result<&'a [u8], PrecompileError> {
    let source = if instruction == THIS_INSTRUCTION {
        data
    } else {
        instruction_datas
            .get(usize::from(instruction))
            .ok_or(PrecompileError::InvalidDataOffsets)?
    };
    let start = usize::from(start);
    source
        .get(start..start + length)
        .ok_or(PrecompileError::InvalidDataOffsets)
}
