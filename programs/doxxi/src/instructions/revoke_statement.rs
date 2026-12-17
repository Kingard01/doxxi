use anchor_lang::prelude::*;

use crate::error::DoxxiError;
use crate::event::StatementRevoked;
use crate::helper::STATEMENT_SEED;
use crate::state::Statement;

/// The user marks their statement revoked. This does not return the USDC already paid.
pub fn handler(ctx: Context<RevokeStatement>) -> Result<()> {
    let statement = &mut ctx.accounts.statement;
    require!(!statement.revoked, DoxxiError::AlreadyRevoked);
    statement.revoked = true;
    emit!(StatementRevoked {
        statement: statement.key(),
        user: statement.user,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct RevokeStatement<'info> {
    pub user: Signer<'info>,
    #[account(
        mut,
        seeds = [STATEMENT_SEED, user.key().as_ref(), &statement.statement_id.to_le_bytes()],
        bump = statement.bump,
        has_one = user @ DoxxiError::Unauthorized
    )]
    pub statement: Account<'info, Statement>,
}
