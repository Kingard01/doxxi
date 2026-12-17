use anchor_lang::prelude::*;
use anchor_spl::token::{transfer_checked, Mint, Token, TokenAccount, TransferChecked};

use crate::error::DoxxiError;
use crate::event::StatementIssued;
use crate::helper::{CONFIG_SEED, STATEMENT_SEED};
use crate::state::{validate_issue_statement_args, Config, IssueStatementArgs, Statement};

/// Admin sets the statement and the USDC price. The user co-signs, which accepts that price,
/// and this instruction creates the statement and pulls the USDC to the treasury together.
///
/// Revoke does not refund this payment.
pub fn handler(ctx: Context<IssueStatement>, args: IssueStatementArgs) -> Result<()> {
    validate_issue_statement_args(&args)?;
    require!(
        ctx.accounts.user_token_account.amount >= args.price,
        DoxxiError::InsufficientBalance
    );

    let cpi_accounts = TransferChecked {
        from: ctx.accounts.user_token_account.to_account_info(),
        mint: ctx.accounts.mint.to_account_info(),
        to: ctx.accounts.treasury_token_account.to_account_info(),
        authority: ctx.accounts.user.to_account_info(),
    };
    let cpi_ctx = CpiContext::new(ctx.accounts.token_program.key(), cpi_accounts);
    transfer_checked(cpi_ctx, args.price, ctx.accounts.mint.decimals)?;

    let paid_at = Clock::get()?.unix_timestamp;
    let user = ctx.accounts.user.key();
    let config = &ctx.accounts.config;
    let payment_mint = ctx.accounts.mint.key();
    let bump = ctx.bumps.statement;
    let statement = &mut ctx.accounts.statement;
    statement.init(&args, user, config.treasury, payment_mint, paid_at, bump);

    emit!(StatementIssued {
        statement: statement.key(),
        user: statement.user,
        statement_id: statement.statement_id,
        doc_hash: statement.doc_hash,
        total_minor: statement.total_minor,
        currency: statement.currency.clone(),
        price: statement.price,
        payment_mint: statement.payment_mint,
        paid_at: statement.paid_at,
    });
    Ok(())
}

#[derive(Accounts)]
#[instruction(args: IssueStatementArgs)]
pub struct IssueStatement<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    pub user: Signer<'info>,
    #[account(
        seeds = [CONFIG_SEED],
        bump = config.bump,
        has_one = admin @ DoxxiError::Unauthorized
    )]
    pub config: Account<'info, Config>,
    #[account(
        init,
        payer = admin,
        space = 8 + Statement::INIT_SPACE,
        seeds = [STATEMENT_SEED, user.key().as_ref(), &args.statement_id.to_le_bytes()],
        bump
    )]
    pub statement: Account<'info, Statement>,
    #[account(
        mut,
        constraint = user_token_account.mint == mint.key() @ DoxxiError::InvalidMint,
        constraint = user_token_account.owner == user.key() @ DoxxiError::InvalidUserAta,
    )]
    pub user_token_account: Account<'info, TokenAccount>,
    #[account(
        mut,
        constraint = treasury_token_account.mint == mint.key() @ DoxxiError::InvalidMint,
        constraint = treasury_token_account.owner == config.treasury.key() @ DoxxiError::InvalidReceiverAta,
    )]
    pub treasury_token_account: Account<'info, TokenAccount>,
    #[account(constraint = mint.key() == config.payment_mint @ DoxxiError::InvalidMint)]
    pub mint: Account<'info, Mint>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}
