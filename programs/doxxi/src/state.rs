use anchor_lang::prelude::*;

use crate::helper::Category;

#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    pub issuer: Pubkey,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Statement {
    pub earner: Pubkey,
    pub issuer: Pubkey,
    pub statement_id: u64,
    pub period_start: i64,
    pub period_end: i64,
    /// ISO-4217 code, e.g. b"NGN"
    #[max_len(3)]
    pub currency: String,
    /// Total income in minor units of `currency` (x100).
    pub total_minor: u64,
    pub line_count: u16,
    /// Lines backed by an onchain payer confirmation.
    pub confirmed_count: u16,
    /// SHA-256 of the canonical statement JSON.
    pub doc_hash: [u8; 32],
    pub created_at: i64,
    pub revoked: bool,
    pub bump: u8,
}

impl Statement {
    pub fn init(
        &mut self,
        args: IssueStatementArgs,
        earner: Pubkey,
        issuer: Pubkey,
        clock: Clock,
        bump: u8,
    ) -> Self {
        Self {
            earner,
            issuer,
            statement_id: args.statement_id,
            period_start: args.period_start,
            period_end: args.period_end,
            currency: args.currency,
            total_minor: args.total_minor,
            line_count: args.line_count,
            confirmed_count: 0,
            doc_hash: args.doc_hash,
            created_at: clock.unix_timestamp,
            revoked: false,
            bump,
        }
    }
}

#[account]
#[derive(InitSpace)]
pub struct PaymentConfirmation {
    pub payer: Pubkey,
    pub earner: Pubkey,
    pub signature: [u8; 64],
    pub mint: Pubkey,
    /// Raw token amount (base units). For SOL, lamports; `mint` = SystemProgram id.
    pub amount: u64,
    pub category: Category,
    pub confirmed_at: i64,
    pub bump: u8,
}

// ---------------------------------------------------------------- args

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct IssueStatementArgs {
    pub statement_id: u64,
    pub period_start: i64,
    pub period_end: i64,
    // #[max_len(3)]
    pub currency: String,
    pub total_minor: u64,
    pub line_count: u16,
    pub confirmed_count: u16,
    pub doc_hash: [u8; 32],
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct ConfirmPaymentArgs {
    pub signature: [u8; 64],
    pub earner: Pubkey,
    pub mint: Pubkey,
    pub amount: u64,
    pub category: Category,
}
