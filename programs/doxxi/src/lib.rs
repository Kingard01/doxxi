//! Doxxi — verifiable income statements on Solana.
//!
//! Two primitives:
//!
//! * `Statement` — an income statement for one earner over one period, valued in a
//!   local fiat currency. It is co-signed by the earner (who owns it) and by the Doxxi
//!   issuer key (which vouches that the valuation was computed from chain data and
//!   CoinGecko prices, not typed in by the earner). The full statement document lives
//!   off-chain; only its SHA-256 `doc_hash` is stored here, so any edit to the PDF/JSON
//!   is detectable by anyone.
//!
//! * `PaymentConfirmation` — a payer's onchain attestation that a specific transfer
//!   (identified by its transaction signature) was payment for work. The PDA is seeded
//!   by the payer's key, so only the real sender can create the confirmation that the
//!   Doxxi engine will look up for that transfer.

use anchor_lang::prelude::*;

declare_id!("4wgdwTc4vtwjNiejXbu5FuK1BZ8DhEMBQJ23mJ7xoofj");

pub const CONFIG_SEED: &[u8] = b"config";
pub const STATEMENT_SEED: &[u8] = b"statement";
pub const CONFIRMATION_SEED: &[u8] = b"confirmation";

/// Categories a payer can attach to a confirmation.
pub const CATEGORY_MAX: u8 = 5; // 0 salary/contract, 1 bounty, 2 grant, 3 freelance, 4 reimbursement, 5 other

#[program]
pub mod doxxi {
    use super::*;

    /// One-time setup. Only the program's upgrade authority can call it.
    pub fn initialize_config(ctx: Context<InitializeConfig>, issuer: Pubkey) -> Result<()> {
        let config = &mut ctx.accounts.config;
        config.admin = ctx.accounts.admin.key();
        config.issuer = issuer;
        config.bump = ctx.bumps.config;
        emit!(IssuerUpdated { issuer });
        Ok(())
    }

    /// Rotate the issuer key (e.g. if the backend signer is compromised).
    pub fn set_issuer(ctx: Context<SetIssuer>, issuer: Pubkey) -> Result<()> {
        ctx.accounts.config.issuer = issuer;
        emit!(IssuerUpdated { issuer });
        Ok(())
    }

    /// Anchor an income statement. Requires both the earner and the current issuer to sign.
    pub fn issue_statement(ctx: Context<IssueStatement>, args: IssueStatementArgs) -> Result<()> {
        require!(args.period_end > args.period_start, DoxxiError::InvalidPeriod);
        require!(
            args.currency.iter().all(|c| c.is_ascii_uppercase()),
            DoxxiError::InvalidCurrency
        );
        require!(args.confirmed_count <= args.line_count, DoxxiError::InvalidCounts);
        require!(args.doc_hash != [0u8; 32], DoxxiError::InvalidHash);

        let now = Clock::get()?.unix_timestamp;
        let s = &mut ctx.accounts.statement;
        s.earner = ctx.accounts.earner.key();
        s.issuer = ctx.accounts.issuer.key();
        s.statement_id = args.statement_id;
        s.period_start = args.period_start;
        s.period_end = args.period_end;
        s.currency = args.currency;
        s.total_minor = args.total_minor;
        s.line_count = args.line_count;
        s.confirmed_count = args.confirmed_count;
        s.doc_hash = args.doc_hash;
        s.created_at = now;
        s.revoked = false;
        s.bump = ctx.bumps.statement;

        emit!(StatementIssued {
            statement: s.key(),
            earner: s.earner,
            statement_id: s.statement_id,
            doc_hash: s.doc_hash,
            total_minor: s.total_minor,
            currency: s.currency,
        });
        Ok(())
    }

    /// The earner can revoke a statement (e.g. it was issued by mistake). Verifiers see it as revoked.
    pub fn revoke_statement(ctx: Context<RevokeStatement>) -> Result<()> {
        let s = &mut ctx.accounts.statement;
        require!(!s.revoked, DoxxiError::AlreadyRevoked);
        s.revoked = true;
        emit!(StatementRevoked { statement: s.key(), earner: s.earner });
        Ok(())
    }

    /// A payer attests that the transfer in transaction `signature` to `earner` was payment for work.
    pub fn confirm_payment(ctx: Context<ConfirmPayment>, args: ConfirmPaymentArgs) -> Result<()> {
        require!(args.category <= CATEGORY_MAX, DoxxiError::InvalidCategory);
        require!(args.amount > 0, DoxxiError::InvalidAmount);
        require_keys_neq!(args.earner, ctx.accounts.payer.key(), DoxxiError::SelfPayment);

        let c = &mut ctx.accounts.confirmation;
        c.payer = ctx.accounts.payer.key();
        c.earner = args.earner;
        c.signature = args.signature;
        c.mint = args.mint;
        c.amount = args.amount;
        c.category = args.category;
        c.confirmed_at = Clock::get()?.unix_timestamp;
        c.bump = ctx.bumps.confirmation;

        emit!(PaymentConfirmed {
            confirmation: c.key(),
            payer: c.payer,
            earner: c.earner,
            mint: c.mint,
            amount: c.amount,
        });
        Ok(())
    }
}

// ---------------------------------------------------------------- accounts

#[derive(Accounts)]
pub struct InitializeConfig<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(init, payer = admin, space = 8 + Config::INIT_SPACE, seeds = [CONFIG_SEED], bump)]
    pub config: Account<'info, Config>,
    #[account(constraint = program.programdata_address()? == Some(program_data.key()) @ DoxxiError::Unauthorized)]
    pub program: Program<'info, crate::program::Doxxi>,
    #[account(constraint = program_data.upgrade_authority_address == Some(admin.key()) @ DoxxiError::Unauthorized)]
    pub program_data: Account<'info, ProgramData>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct SetIssuer<'info> {
    pub admin: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump, has_one = admin @ DoxxiError::Unauthorized)]
    pub config: Account<'info, Config>,
}

#[derive(Accounts)]
#[instruction(args: IssueStatementArgs)]
pub struct IssueStatement<'info> {
    #[account(mut)]
    pub earner: Signer<'info>,
    #[account(constraint = issuer.key() == config.issuer @ DoxxiError::WrongIssuer)]
    pub issuer: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(
        init,
        payer = earner,
        space = 8 + Statement::INIT_SPACE,
        seeds = [STATEMENT_SEED, earner.key().as_ref(), &args.statement_id.to_le_bytes()],
        bump
    )]
    pub statement: Account<'info, Statement>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct RevokeStatement<'info> {
    pub earner: Signer<'info>,
    #[account(
        mut,
        seeds = [STATEMENT_SEED, earner.key().as_ref(), &statement.statement_id.to_le_bytes()],
        bump = statement.bump,
        has_one = earner @ DoxxiError::Unauthorized
    )]
    pub statement: Account<'info, Statement>,
}

#[derive(Accounts)]
#[instruction(args: ConfirmPaymentArgs)]
pub struct ConfirmPayment<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(
        init,
        payer = payer,
        space = 8 + PaymentConfirmation::INIT_SPACE,
        seeds = [CONFIRMATION_SEED, payer.key().as_ref(), &args.signature[..32]],
        bump
    )]
    pub confirmation: Account<'info, PaymentConfirmation>,
    pub system_program: Program<'info, System>,
}

// ---------------------------------------------------------------- state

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
    pub currency: [u8; 3],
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

#[account]
#[derive(InitSpace)]
pub struct PaymentConfirmation {
    pub payer: Pubkey,
    pub earner: Pubkey,
    pub signature: [u8; 64],
    pub mint: Pubkey,
    /// Raw token amount (base units). For SOL, lamports; `mint` = SystemProgram id.
    pub amount: u64,
    pub category: u8,
    pub confirmed_at: i64,
    pub bump: u8,
}

// ---------------------------------------------------------------- args

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct IssueStatementArgs {
    pub statement_id: u64,
    pub period_start: i64,
    pub period_end: i64,
    pub currency: [u8; 3],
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
    pub category: u8,
}

// ---------------------------------------------------------------- events

#[event]
pub struct IssuerUpdated {
    pub issuer: Pubkey,
}

#[event]
pub struct StatementIssued {
    pub statement: Pubkey,
    pub earner: Pubkey,
    pub statement_id: u64,
    pub doc_hash: [u8; 32],
    pub total_minor: u64,
    pub currency: [u8; 3],
}

#[event]
pub struct StatementRevoked {
    pub statement: Pubkey,
    pub earner: Pubkey,
}

#[event]
pub struct PaymentConfirmed {
    pub confirmation: Pubkey,
    pub payer: Pubkey,
    pub earner: Pubkey,
    pub mint: Pubkey,
    pub amount: u64,
}

// ---------------------------------------------------------------- errors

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

#[cfg(test)]
mod tests {
    use super::*;
    use anchor_lang::Discriminator;

    /// Prints discriminators so the TypeScript codec (web/src/lib/program.ts) can be checked against them.
    #[test]
    fn print_discriminators() {
        println!("ix issue_statement {:?}", instruction::IssueStatement::DISCRIMINATOR);
        println!("ix confirm_payment {:?}", instruction::ConfirmPayment::DISCRIMINATOR);
        println!("ix revoke_statement {:?}", instruction::RevokeStatement::DISCRIMINATOR);
        println!("acct Statement {:?}", Statement::DISCRIMINATOR);
        println!("acct PaymentConfirmation {:?}", PaymentConfirmation::DISCRIMINATOR);
        println!("space Statement {}", 8 + Statement::INIT_SPACE);
        println!("space PaymentConfirmation {}", 8 + PaymentConfirmation::INIT_SPACE);
    }
}
