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

pub mod error;
pub mod event;
pub mod helper;
pub mod state;

use error::DoxxiError;
use event::*;
use helper::*;
use state::*;

declare_id!("4wgdwTc4vtwjNiejXbu5FuK1BZ8DhEMBQJ23mJ7xoofj");

#[program]
pub mod doxxi {
    use super::*;

    /// One-time setup. Only the program's upgrade authority can call it.
    pub fn initialize_config(ctx: Context<InitializeConfig>) -> Result<()> {
        let config = &mut ctx.accounts.config;
        config.admin = ctx.accounts.admin.key();
        config.issuer = ctx.accounts.issuer.key();
        config.bump = ctx.bumps.config;
        emit!(IssuerUpdated {
            issuer: config.issuer
        });
        Ok(())
    }

    /// Rotate the issuer key (e.g. if the backend signer is compromised).
    pub fn set_issuer(ctx: Context<SetIssuer>) -> Result<()> {
        let config = &mut ctx.accounts.config;
        config.issuer = ctx.accounts.issuer.key();
        emit!(IssuerUpdated {
            issuer: config.issuer
        });
        Ok(())
    }

    /// Anchor an income statement. Requires both the earner and the current issuer to sign.
    pub fn issue_statement(ctx: Context<IssueStatement>, args: IssueStatementArgs) -> Result<()> {
        require!(
            args.period_end > args.period_start,
            DoxxiError::InvalidPeriod
        );
        require!(
            args.currency.iter().all(|c| c.is_ascii_uppercase()),
            DoxxiError::InvalidCurrency
        );
        require!(
            args.confirmed_count <= args.line_count,
            DoxxiError::InvalidCounts
        );
        require!(args.doc_hash != [0u8; 32], DoxxiError::InvalidHash);

        let s = &mut ctx.accounts.statement;
        s.init(
            args,
            ctx.accounts.earner.key(),
            ctx.accounts.issuer.key(),
            Clock::get()?,
            ctx.bumps.statement,
        );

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
        emit!(StatementRevoked {
            statement: s.key(),
            earner: s.earner
        });
        Ok(())
    }

    /// A payer attests that the transfer in transaction `signature` to `earner` was payment for work.
    pub fn confirm_payment(ctx: Context<ConfirmPayment>, args: ConfirmPaymentArgs) -> Result<()> {
        // require!(args.category <= CATEGORY_MAX, DoxxiError::InvalidCategory);
        require!(args.amount > 0, DoxxiError::InvalidAmount);
        require_keys_neq!(
            args.earner,
            ctx.accounts.payer.key(),
            DoxxiError::SelfPayment
        );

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
    /// CHECK: The admin is deciding who it will be.
    pub issuer: UncheckedAccount<'info>,
    #[account(init, payer = admin, space = 8 + Config::INIT_SPACE, seeds = [CONFIG_SEED], bump)]
    pub config: Account<'info, Config>,

    #[account(constraint = program.programdata_address()? == Some(program_data.key()) @ DoxxiError::Unauthorized,
    constraint = program.key() == id() @ DoxxiError::Unauthorized)]
    pub program: Program<'info, crate::program::Doxxi>,
    #[account(constraint = program_data.upgrade_authority_address == Some(admin.key()) @ DoxxiError::Unauthorized)]
    pub program_data: Account<'info, ProgramData>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct SetIssuer<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump, has_one = admin @ DoxxiError::Unauthorized)]
    pub config: Account<'info, Config>,
    /// CHECK: The admin is deciding who it will be.
    pub issuer: UncheckedAccount<'info>,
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

#[cfg(test)]
mod tests {
    use super::*;
    use anchor_lang::Discriminator;

    /// Prints discriminators so the TypeScript codec (web/src/lib/program.ts) can be checked against them.
    #[test]
    fn print_discriminators() {
        println!(
            "ix issue_statement {:?}",
            instruction::IssueStatement::DISCRIMINATOR
        );
        println!(
            "ix confirm_payment {:?}",
            instruction::ConfirmPayment::DISCRIMINATOR
        );
        println!(
            "ix revoke_statement {:?}",
            instruction::RevokeStatement::DISCRIMINATOR
        );
        println!("acct Statement {:?}", Statement::DISCRIMINATOR);
        println!(
            "acct PaymentConfirmation {:?}",
            PaymentConfirmation::DISCRIMINATOR
        );
        println!("space Statement {}", 8 + Statement::INIT_SPACE);
        println!(
            "space PaymentConfirmation {}",
            8 + PaymentConfirmation::INIT_SPACE
        );
    }
}
