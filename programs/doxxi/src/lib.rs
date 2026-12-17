//! Doxxi — verifiable income statements on Solana.
//!
//! `issue_statement` is one transaction. The config admin partial-signs the statement
//! and the USDC price. The user co-signs, which accepts that price. The program creates
//! the statement and transfers that USDC to the treasury in the same instruction.
//!
//! The statement document lives off-chain. Only its SHA-256 `doc_hash` is stored here.
use anchor_lang::prelude::*;

pub mod error;
pub mod event;
pub mod helper;
pub mod instructions;
pub mod state;

use instructions::*;
use state::{InitializeConfigArgs, IssueStatementArgs, UpdateConfigArgs};

// Anchor's program macro imports these generated modules from the crate root.
pub use instructions::initialize_config::__client_accounts_initialize_config;
pub use instructions::initialize_config::__cpi_client_accounts_initialize_config;
pub use instructions::issue_statement::__client_accounts_issue_statement;
pub use instructions::issue_statement::__cpi_client_accounts_issue_statement;
pub use instructions::revoke_statement::__client_accounts_revoke_statement;
pub use instructions::revoke_statement::__cpi_client_accounts_revoke_statement;
pub use instructions::update_config::__client_accounts_update_config;
pub use instructions::update_config::__cpi_client_accounts_update_config;

declare_id!("2CKsUNmVfyCFszNAqyZ7vydU2643Voa9EopBUbmi415E");

#[program]
pub mod doxxi {
    use super::*;

    /// One-time setup. The signer must be the program upgrade authority and becomes `config.admin`.
    pub fn initialize_config(
        ctx: Context<InitializeConfig>,
        args: InitializeConfigArgs,
    ) -> Result<()> {
        instructions::initialize_config::handler(ctx, args)
    }

    /// Admin replaces issuer, treasury, and the USDC mint. Does not change `admin` or the bump.
    pub fn update_config(ctx: Context<UpdateConfig>, args: UpdateConfigArgs) -> Result<()> {
        instructions::update_config::handler(ctx, args)
    }

    /// Admin sets the statement and the USDC price. The user co-signs, which accepts that price.
    /// Creates the statement and transfers that USDC to the treasury in the same instruction.
    pub fn issue_statement(ctx: Context<IssueStatement>, args: IssueStatementArgs) -> Result<()> {
        instructions::issue_statement::handler(ctx, args)
    }

    /// The user marks their statement revoked. This does not return the USDC already paid.
    pub fn revoke_statement(ctx: Context<RevokeStatement>) -> Result<()> {
        instructions::revoke_statement::handler(ctx)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::{Config, Statement};
    use anchor_lang::Discriminator;

    #[test]
    fn print_discriminators() {
        println!(
            "ix initialize_config {:?}",
            instruction::InitializeConfig::DISCRIMINATOR
        );
        println!(
            "ix update_config {:?}",
            instruction::UpdateConfig::DISCRIMINATOR
        );
        println!(
            "ix issue_statement {:?}",
            instruction::IssueStatement::DISCRIMINATOR
        );
        println!(
            "ix revoke_statement {:?}",
            instruction::RevokeStatement::DISCRIMINATOR
        );
        println!("acct Config {:?}", Config::DISCRIMINATOR);
        println!("acct Statement {:?}", Statement::DISCRIMINATOR);
        println!("space Config {}", 8 + Config::INIT_SPACE);
        println!("space Statement {}", 8 + Statement::INIT_SPACE);
        assert_eq!(instruction::InitializeConfig::DISCRIMINATOR.len(), 8);
        assert_eq!(instruction::UpdateConfig::DISCRIMINATOR.len(), 8);
        assert_eq!(instruction::IssueStatement::DISCRIMINATOR.len(), 8);
        assert_eq!(instruction::RevokeStatement::DISCRIMINATOR.len(), 8);
    }
}
