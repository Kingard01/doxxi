use anchor_lang::prelude::*;

#[error_code]
pub enum DoxxiError {
    #[msg("period_end must be after period_start")]
    InvalidPeriod,
    #[msg("currency must be a 3-letter uppercase ISO code")]
    InvalidCurrency,
    #[msg("confirmed_count cannot exceed line_count")]
    InvalidCounts,
    #[msg("doc_hash cannot be empty")]
    InvalidHash,
    #[msg("issuer does not match config")]
    WrongIssuer,
    #[msg("unauthorized")]
    Unauthorized,
    #[msg("statement already revoked")]
    AlreadyRevoked,
    #[msg("invalid category")]
    InvalidCategory,
    #[msg("amount must be positive")]
    InvalidAmount,
    #[msg("payer cannot confirm a payment to themselves")]
    SelfPayment,
}