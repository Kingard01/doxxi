pub const CONFIG_SEED: &[u8] = b"config";
pub const STATEMENT_SEED: &[u8] = b"statement";

/// Classic USDC uses 6 decimals on both devnet and mainnet.
pub const USDC_DECIMALS: u8 = 6;

/// ISO-4217 alphabetic code length.
pub const CURRENCY_LEN: usize = 3;

/// Spare bytes so a later field can be added without resizing the account.
pub const RESERVED_LEN: usize = 64;
