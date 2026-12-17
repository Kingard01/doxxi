use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token};

use crate::error::DoxxiError;
use crate::event::ConfigUpdated;
use crate::helper::{CONFIG_SEED, USDC_DECIMALS};
use crate::state::{validate_config_update, Config, UpdateConfigArgs};

/// Admin replaces issuer, treasury, and the USDC mint. Does not change `admin` or the bump.
pub fn handler(ctx: Context<UpdateConfig>, args: UpdateConfigArgs) -> Result<()> {
    validate_config_update(
        &args.issuer,
        &args.treasury,
        &args.payment_mint,
        ctx.accounts.mint.decimals,
    )?;

    let config = &mut ctx.accounts.config;
    config.update(&args);

    emit!(ConfigUpdated {
        admin: config.admin,
        issuer: config.issuer,
        treasury: config.treasury,
        payment_mint: config.payment_mint,
    });
    Ok(())
}

#[derive(Accounts)]
#[instruction(args: UpdateConfigArgs)]
pub struct UpdateConfig<'info> {
    pub admin: Signer<'info>,
    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        has_one = admin @ DoxxiError::Unauthorized
    )]
    pub config: Account<'info, Config>,
    #[account(
        constraint = mint.key() == args.payment_mint @ DoxxiError::InvalidMint,
        constraint = mint.decimals == USDC_DECIMALS @ DoxxiError::InvalidMint,
    )]
    pub mint: Account<'info, Mint>,
    pub token_program: Program<'info, Token>,
}
