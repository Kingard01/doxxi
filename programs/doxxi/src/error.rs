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
    #[msg("price must be positive")]
    InvalidPrice,
    #[msg("issuer, treasury, and payment mint must be set")]
    InvalidPaymentConfig,
    #[msg("unauthorized")]
    Unauthorized,
    #[msg("statement already revoked")]
    AlreadyRevoked,
    #[msg("invalid mint")]
    InvalidMint,
    #[msg("invalid user token account")]
    InvalidUserAta,
    #[msg("invalid treasury token account")]
    InvalidReceiverAta,
    #[msg("insufficient balance")]
    InsufficientBalance,
    #[msg("treasury does not match config")]
    WrongTreasury,
}
