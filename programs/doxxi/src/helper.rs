use anchor_lang::prelude::*;

use crate::error::DoxxiError;

pub const CONFIG_SEED: &[u8] = b"config";
pub const STATEMENT_SEED: &[u8] = b"statement";
pub const CONFIRMATION_SEED: &[u8] = b"confirmation";

#[derive(AnchorSerialize, AnchorDeserialize, Clone, PartialEq, Eq)]
#[derive(InitSpace)]
pub enum Category {
    Salary,
    Bounty,
    Grant,
    Freelance,
    Reimbursement,
    Other,
}

impl Category {
    pub fn from_u8(value: u8) -> Result<Self> {
        match value {
            0 => Ok(Category::Salary),
            1 => Ok(Category::Bounty),
            2 => Ok(Category::Grant),
            3 => Ok(Category::Freelance),
            4 => Ok(Category::Reimbursement),
            5 => Ok(Category::Other),
            _ => Err(error!(DoxxiError::InvalidCategory)),
        }
    }

    pub fn to_u8(self) -> u8 {
        match self {
            Category::Salary => 0,
            Category::Bounty => 1,
            Category::Grant => 2,
            Category::Freelance => 3,
            Category::Reimbursement => 4,
            Category::Other => 5,
        }
    }
}
