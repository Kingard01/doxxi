use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token};

use crate::error::DoxxiError;
use crate::event::ConfigUpdated;
use crate::helper::{CONFIG_SEED, USDC_DECIMALS};
use crate::state::{validate_config_update, Config, InitializeConfigArgs};

/// One-time setup. The signer must be the program upgrade authority and becomes `config.admin`.
pub fn handler(ctx: Context<InitializeConfig>, args: InitializeConfigArgs) -> Result<()> {
    validate_config_update(
        &args.issuer,
        &args.treasury,
        &args.payment_mint,
        ctx.accounts.mint.decimals,
    )?;

    let config = &mut ctx.accounts.config;
    config.init(ctx.accounts.admin.key(), &args, ctx.bumps.config);

    emit!(ConfigUpdated {
        admin: config.admin,
        issuer: config.issuer,
        treasury: config.treasury,
        payment_mint: config.payment_mint,
    });
    Ok(())
}

#[derive(Accounts)]
#[instruction(args: InitializeConfigArgs)]
pub struct InitializeConfig<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(
        init,
        payer = admin,
        space = 8 + Config::INIT_SPACE,
        seeds = [CONFIG_SEED],
        bump
    )]
    pub config: Account<'info, Config>,
    #[account(
        constraint = mint.key() == args.payment_mint @ DoxxiError::InvalidMint,
        constraint = mint.decimals == USDC_DECIMALS @ DoxxiError::InvalidMint,
    )]
    pub mint: Account<'info, Mint>,
    #[account(
        constraint = program.programdata_address()? == Some(program_data.key()) @ DoxxiError::Unauthorized,
        constraint = program.key() == crate::ID @ DoxxiError::Unauthorized
    )]
    pub program: Program<'info, crate::program::Doxxi>,
    #[account(
        constraint = program_data.upgrade_authority_address == Some(admin.key()) @ DoxxiError::Unauthorized
    )]
    pub program_data: Account<'info, ProgramData>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}
