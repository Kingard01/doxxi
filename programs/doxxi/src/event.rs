use anchor_lang::prelude::*;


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