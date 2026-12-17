use anchor_lang::prelude::*;

use crate::error::DoxxiError;
use crate::helper::{CURRENCY_LEN, RESERVED_LEN, USDC_DECIMALS};

#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    pub issuer: Pubkey,
    pub treasury: Pubkey,
    pub payment_mint: Pubkey,
    pub bump: u8,
    pub _reserved: [u8; RESERVED_LEN],
}

impl Config {
    pub fn init(&mut self, admin: Pubkey, args: &InitializeConfigArgs, bump: u8) {
        self.admin = admin;
        self.issuer = args.issuer;
        self.treasury = args.treasury;
        self.payment_mint = args.payment_mint;
        self.bump = bump;
        self._reserved = [0u8; RESERVED_LEN];
    }

    /// Replaces the rotatable fields. `admin` and `bump` stay as written at init.
    pub fn update(&mut self, args: &UpdateConfigArgs) {
        self.issuer = args.issuer;
        self.treasury = args.treasury;
        self.payment_mint = args.payment_mint;
    }
}

#[account]
#[derive(InitSpace)]
pub struct Statement {
    pub user: Pubkey,
    pub treasury: Pubkey,
    pub payment_mint: Pubkey,
    pub price: u64,
    pub statement_id: u64,
    pub period_start: i64,
    pub period_end: i64,
    pub total_minor: u64,
    pub line_count: u16,
    pub confirmed_count: u16,
    pub doc_hash: [u8; 32],
    pub created_at: i64,
    pub paid_at: i64,
    pub revoked: bool,
    pub bump: u8,
    pub _reserved: [u8; RESERVED_LEN],
    /// ISO-4217 code, e.g. "NGN". Variable-length, so it stays last.
    #[max_len(3)]
    pub currency: String,
}

impl Statement {
    pub fn init(
        &mut self,
        args: &IssueStatementArgs,
        user: Pubkey,
        treasury: Pubkey,
        payment_mint: Pubkey,
        paid_at: i64,
        bump: u8,
    ) {
        self.user = user;
        self.treasury = treasury;
        self.payment_mint = payment_mint;
        self.price = args.price;
        self.statement_id = args.statement_id;
        self.period_start = args.period_start;
        self.period_end = args.period_end;
        self.total_minor = args.total_minor;
        self.line_count = args.line_count;
        self.confirmed_count = args.confirmed_count;
        self.doc_hash = args.doc_hash;
        self.created_at = paid_at;
        self.paid_at = paid_at;
        self.revoked = false;
        self.bump = bump;
        self._reserved = [0u8; RESERVED_LEN];
        self.currency = args.currency.clone();
    }
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct InitializeConfigArgs {
    pub issuer: Pubkey,
    pub treasury: Pubkey,
    pub payment_mint: Pubkey,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct UpdateConfigArgs {
    pub issuer: Pubkey,
    pub treasury: Pubkey,
    pub payment_mint: Pubkey,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct IssueStatementArgs {
    pub price: u64,
    pub statement_id: u64,
    pub period_start: i64,
    pub period_end: i64,
    pub currency: String,
    pub total_minor: u64,
    pub line_count: u16,
    pub confirmed_count: u16,
    pub doc_hash: [u8; 32],
}

pub fn validate_config_update(
    issuer: &Pubkey,
    treasury: &Pubkey,
    payment_mint: &Pubkey,
    mint_decimals: u8,
) -> Result<()> {
    require!(
        *issuer != Pubkey::default()
            && *treasury != Pubkey::default()
            && *payment_mint != Pubkey::default(),
        DoxxiError::InvalidPaymentConfig
    );
    require!(mint_decimals == USDC_DECIMALS, DoxxiError::InvalidMint);
    Ok(())
}

pub fn validate_issue_statement_args(args: &IssueStatementArgs) -> Result<()> {
    require!(args.price > 0, DoxxiError::InvalidPrice);
    require!(is_iso_currency(&args.currency), DoxxiError::InvalidCurrency);
    require!(
        args.period_end > args.period_start,
        DoxxiError::InvalidPeriod
    );
    require!(
        args.confirmed_count <= args.line_count,
        DoxxiError::InvalidCounts
    );
    require!(args.doc_hash != [0u8; 32], DoxxiError::InvalidHash);
    Ok(())
}

fn is_iso_currency(currency: &str) -> bool {
    currency.len() == CURRENCY_LEN && currency.bytes().all(|byte| byte.is_ascii_uppercase())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn valid_args() -> IssueStatementArgs {
        IssueStatementArgs {
            price: 250_000,
            statement_id: 7,
            period_start: 1_700_000_000,
            period_end: 1_702_592_000,
            currency: "USD".to_string(),
            total_minor: 1_500_00,
            line_count: 4,
            confirmed_count: 2,
            doc_hash: [9u8; 32],
        }
    }

    fn assert_doxxi_err(result: Result<()>, expected: DoxxiError) {
        assert_eq!(result.unwrap_err(), error!(expected));
    }

    #[test]
    fn rejects_zero_price() {
        let mut args = valid_args();
        args.price = 0;
        assert_doxxi_err(
            validate_issue_statement_args(&args),
            DoxxiError::InvalidPrice,
        );
    }

    #[test]
    fn rejects_bad_currency() {
        for currency in ["us", "usd", "USDT", ""] {
            let mut args = valid_args();
            args.currency = currency.to_string();
            assert_doxxi_err(
                validate_issue_statement_args(&args),
                DoxxiError::InvalidCurrency,
            );
        }
    }

    #[test]
    fn rejects_inverted_period() {
        let mut args = valid_args();
        args.period_end = args.period_start;
        assert_doxxi_err(
            validate_issue_statement_args(&args),
            DoxxiError::InvalidPeriod,
        );
    }

    #[test]
    fn rejects_empty_hash() {
        let mut args = valid_args();
        args.doc_hash = [0u8; 32];
        assert_doxxi_err(
            validate_issue_statement_args(&args),
            DoxxiError::InvalidHash,
        );
    }

    #[test]
    fn rejects_confirmed_above_line_count() {
        let mut args = valid_args();
        args.confirmed_count = args.line_count.checked_add(1).unwrap();
        assert_doxxi_err(
            validate_issue_statement_args(&args),
            DoxxiError::InvalidCounts,
        );
    }

    #[test]
    fn statement_init_fills_payment_fields() {
        let args = valid_args();
        let user = Pubkey::new_unique();
        let treasury = Pubkey::new_unique();
        let payment_mint = Pubkey::new_unique();
        let paid_at = 1_704_000_000_i64;
        let mut statement = Statement {
            user: Pubkey::default(),
            treasury: Pubkey::default(),
            payment_mint: Pubkey::default(),
            price: 0,
            statement_id: 0,
            period_start: 0,
            period_end: 0,
            total_minor: 0,
            line_count: 0,
            confirmed_count: 0,
            doc_hash: [0u8; 32],
            created_at: 0,
            paid_at: 0,
            revoked: true,
            bump: 0,
            _reserved: [1u8; RESERVED_LEN],
            currency: String::new(),
        };

        statement.init(&args, user, treasury, payment_mint, paid_at, 254);

        assert_eq!(statement.user, user);
        assert_eq!(statement.treasury, treasury);
        assert_eq!(statement.payment_mint, payment_mint);
        assert_eq!(statement.price, args.price);
        assert_eq!(statement.paid_at, paid_at);
        assert_eq!(statement.created_at, paid_at);
        assert_eq!(statement.confirmed_count, args.confirmed_count);
        assert_eq!(statement.currency, "USD");
        assert!(!statement.revoked);
        assert_eq!(statement.bump, 254);
        assert_eq!(statement._reserved, [0u8; RESERVED_LEN]);
    }

    #[test]
    fn config_update_rejects_default_keys_and_non_usdc_decimals() {
        let issuer = Pubkey::new_unique();
        let treasury = Pubkey::new_unique();
        let mint = Pubkey::new_unique();
        assert!(validate_config_update(&issuer, &treasury, &mint, USDC_DECIMALS).is_ok());
        assert_doxxi_err(
            validate_config_update(&Pubkey::default(), &treasury, &mint, USDC_DECIMALS),
            DoxxiError::InvalidPaymentConfig,
        );
        assert_doxxi_err(
            validate_config_update(&issuer, &Pubkey::default(), &mint, USDC_DECIMALS),
            DoxxiError::InvalidPaymentConfig,
        );
        assert_doxxi_err(
            validate_config_update(&issuer, &treasury, &Pubkey::default(), USDC_DECIMALS),
            DoxxiError::InvalidPaymentConfig,
        );
        assert_doxxi_err(
            validate_config_update(&issuer, &treasury, &mint, 9),
            DoxxiError::InvalidMint,
        );
    }

    #[test]
    fn config_update_does_not_replace_admin() {
        let admin = Pubkey::new_unique();
        let mut config = Config {
            admin,
            issuer: Pubkey::new_unique(),
            treasury: Pubkey::new_unique(),
            payment_mint: Pubkey::new_unique(),
            bump: 255,
            _reserved: [0u8; RESERVED_LEN],
        };
        let args = UpdateConfigArgs {
            issuer: Pubkey::new_unique(),
            treasury: Pubkey::new_unique(),
            payment_mint: Pubkey::new_unique(),
        };
        config.update(&args);
        assert_eq!(config.admin, admin);
        assert_eq!(config.bump, 255);
        assert_eq!(config.issuer, args.issuer);
        assert_eq!(config.treasury, args.treasury);
        assert_eq!(config.payment_mint, args.payment_mint);
    }
}
