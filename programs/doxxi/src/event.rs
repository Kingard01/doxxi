use anchor_lang::prelude::*;

#[event]
pub struct ConfigUpdated {
    pub admin: Pubkey,
    pub issuer: Pubkey,
    pub treasury: Pubkey,
    pub payment_mint: Pubkey,
}

#[event]
pub struct StatementIssued {
    pub statement: Pubkey,
    pub user: Pubkey,
    pub statement_id: u64,
    pub doc_hash: [u8; 32],
    pub total_minor: u64,
    pub currency: String,
    pub price: u64,
    pub payment_mint: Pubkey,
    pub paid_at: i64,
}

#[event]
pub struct StatementRevoked {
    pub statement: Pubkey,
    pub user: Pubkey,
}
