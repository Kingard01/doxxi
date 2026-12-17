//! Runs the program ELF in Mollusk. `anchor build` must have produced
//! `target/deploy/doxxi.so` before these tests.

use std::collections::HashMap;

use anchor_lang::{AccountDeserialize, InstructionData};
use doxxi::{
    error::DoxxiError,
    helper::{CONFIG_SEED, STATEMENT_SEED, USDC_DECIMALS},
    instruction, state, ID,
};
use mollusk_svm::{
    account_store::AccountStore, program::create_program_account_loader_v3, result::ProgramResult,
    Mollusk, MolluskContext,
};
use mollusk_svm_account::{Mint, TokenAccount};
use mollusk_svm_programs_token::token::{self, ID as TOKEN_PROGRAM_ID};
use solana_account::Account;
use solana_instruction::{AccountMeta, Instruction};
use solana_program_error::ProgramError;
use solana_pubkey::{pubkey, Pubkey};

const PRICE: u64 = 250_000;
const USER_USDC: u64 = 1_000_000;
const PAID_AT: i64 = 1_700_000_123;
const LAMPORTS: u64 = 2_000_000_000;
/// `UpgradeableLoaderState::ProgramData` with a `Some` authority: 4 + 8 + 1 + 32.
const PROGRAM_DATA_LEN: usize = 45;
/// SPL token account layout: mint, owner, then amount.
const TOKEN_AMOUNT_OFFSET: usize = 64;
const SYSTEM_PROGRAM_ID: Pubkey = pubkey!("11111111111111111111111111111111");
const PROGRAM_ELF: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../target/deploy/doxxi.so");

type AnchorKey = anchor_lang::prelude::Pubkey;
type Store = HashMap<Pubkey, Account>;

struct Keys {
    admin: Pubkey,
    issuer: Pubkey,
    treasury: Pubkey,
    mint: Pubkey,
    user: Pubkey,
    user_token: Pubkey,
    treasury_token: Pubkey,
    config: Pubkey,
    program_data: Pubkey,
}

fn svm(key: &AnchorKey) -> Pubkey {
    Pubkey::new_from_array(key.to_bytes())
}

fn anchor(key: &Pubkey) -> AnchorKey {
    AnchorKey::new_from_array(key.to_bytes())
}

fn fresh() -> Pubkey {
    svm(&AnchorKey::new_unique())
}

fn pda(seeds: &[&[u8]]) -> Pubkey {
    let (key, _) = AnchorKey::find_program_address(seeds, &ID);
    svm(&key)
}

fn wallet(lamports: u64) -> Account {
    Account::empty(lamports, &SYSTEM_PROGRAM_ID)
}

fn program_data_account(authority: &Pubkey) -> Account {
    let mut data = Vec::with_capacity(PROGRAM_DATA_LEN);
    data.extend_from_slice(&3u32.to_le_bytes());
    data.extend_from_slice(&0u64.to_le_bytes());
    data.push(1);
    data.extend_from_slice(authority.as_ref());
    assert_eq!(data.len(), PROGRAM_DATA_LEN);
    Account {
        lamports: LAMPORTS,
        data,
        owner: mollusk_svm::program::loader_keys::LOADER_V3,
        executable: false,
        rent_epoch: 0,
    }
}

fn usdc_mint(address: Pubkey, decimals: u8) -> Account {
    usdc_mint_pair(address, decimals).1
}

fn usdc_mint_pair(address: Pubkey, decimals: u8) -> (Pubkey, Account) {
    Mint::initialized(address)
        .decimals(decimals)
        .supply(USER_USDC)
        .into()
}

fn usdc_account(address: Pubkey, mint: Pubkey, owner: Pubkey, amount: u64) -> Account {
    let (_address, account): (Pubkey, Account) = TokenAccount::initialized(address)
        .mint(mint)
        .owner(owner)
        .balance(amount)
        .into();
    account
}

fn token_amount(account: &Account) -> u64 {
    let end = TOKEN_AMOUNT_OFFSET
        .checked_add(std::mem::size_of::<u64>())
        .expect("token amount slice end fits in usize");
    let bytes: [u8; 8] = account.data[TOKEN_AMOUNT_OFFSET..end]
        .try_into()
        .expect("token account stores amount as 8 bytes");
    u64::from_le_bytes(bytes)
}

fn doxxi_error(err: DoxxiError) -> ProgramError {
    ProgramError::Custom(anchor_lang::error::ERROR_CODE_OFFSET + err as u32)
}

fn ix(accounts: Vec<AccountMeta>, data: Vec<u8>) -> Instruction {
    Instruction {
        program_id: svm(&ID),
        accounts,
        data,
    }
}

fn issue_args(price: u64, statement_id: u64) -> state::IssueStatementArgs {
    state::IssueStatementArgs {
        price,
        statement_id,
        period_start: 1_700_000_000,
        period_end: 1_702_592_000,
        currency: "USD".to_string(),
        total_minor: 150_000,
        line_count: 4,
        confirmed_count: 2,
        doc_hash: [9u8; 32],
    }
}

fn harness(upgrade_authority: Pubkey, decimals: u8) -> (MolluskContext<Store>, Keys) {
    let mut mollusk = Mollusk::default();
    let elf =
        std::fs::read(PROGRAM_ELF).expect("run `anchor build` so target/deploy/doxxi.so exists");
    mollusk.add_program_with_loader_and_elf(
        &svm(&ID),
        &mollusk_svm::program::loader_keys::LOADER_V3,
        &elf,
    );
    token::add_program(&mut mollusk);
    mollusk.sysvars_mut().clock.unix_timestamp = PAID_AT;

    let program_account = create_program_account_loader_v3(&svm(&ID));
    let program_data = Pubkey::new_from_array(program_account.data[4..36].try_into().unwrap());
    let keys = Keys {
        admin: upgrade_authority,
        issuer: fresh(),
        treasury: fresh(),
        mint: fresh(),
        user: fresh(),
        user_token: fresh(),
        treasury_token: fresh(),
        config: pda(&[CONFIG_SEED]),
        program_data,
    };

    let mut store = HashMap::new();
    store.insert(keys.admin, wallet(LAMPORTS));
    store.insert(keys.user, wallet(LAMPORTS));
    store.insert(keys.treasury, wallet(LAMPORTS));
    store.insert(keys.program_data, program_data_account(&keys.admin));
    store.insert(keys.mint, usdc_mint(keys.mint, decimals));
    store.insert(
        keys.user_token,
        usdc_account(keys.user_token, keys.mint, keys.user, USER_USDC),
    );
    store.insert(
        keys.treasury_token,
        usdc_account(keys.treasury_token, keys.mint, keys.treasury, 0),
    );
    (mollusk.with_context(store), keys)
}

fn initialize_ix(keys: &Keys, issuer: Pubkey, treasury: Pubkey, mint: Pubkey) -> Instruction {
    let data = instruction::InitializeConfig {
        args: state::InitializeConfigArgs {
            issuer: anchor(&issuer),
            treasury: anchor(&treasury),
            payment_mint: anchor(&mint),
        },
    }
    .data();
    ix(
        vec![
            AccountMeta::new(keys.admin, true),
            AccountMeta::new(keys.config, false),
            AccountMeta::new_readonly(mint, false),
            AccountMeta::new_readonly(svm(&ID), false),
            AccountMeta::new_readonly(keys.program_data, false),
            AccountMeta::new_readonly(TOKEN_PROGRAM_ID, false),
            AccountMeta::new_readonly(SYSTEM_PROGRAM_ID, false),
        ],
        data,
    )
}

fn update_ix(
    admin: Pubkey,
    keys: &Keys,
    issuer: Pubkey,
    treasury: Pubkey,
    mint: Pubkey,
) -> Instruction {
    let data = instruction::UpdateConfig {
        args: state::UpdateConfigArgs {
            issuer: anchor(&issuer),
            treasury: anchor(&treasury),
            payment_mint: anchor(&mint),
        },
    }
    .data();
    ix(
        vec![
            AccountMeta::new_readonly(admin, true),
            AccountMeta::new(keys.config, false),
            AccountMeta::new_readonly(mint, false),
            AccountMeta::new_readonly(TOKEN_PROGRAM_ID, false),
        ],
        data,
    )
}

fn issue_ix(
    admin: Pubkey,
    user: Pubkey,
    keys: &Keys,
    args: &state::IssueStatementArgs,
    user_token: Pubkey,
    treasury: Pubkey,
    treasury_token: Pubkey,
    mint: Pubkey,
) -> Instruction {
    let statement = pda(&[
        STATEMENT_SEED,
        user.as_ref(),
        &args.statement_id.to_le_bytes(),
    ]);
    ix(
        vec![
            AccountMeta::new(admin, true),
            AccountMeta::new_readonly(user, true),
            AccountMeta::new_readonly(keys.config, false),
            AccountMeta::new(statement, false),
            AccountMeta::new(user_token, false),
            AccountMeta::new_readonly(treasury, false),
            AccountMeta::new(treasury_token, false),
            AccountMeta::new_readonly(mint, false),
            AccountMeta::new_readonly(TOKEN_PROGRAM_ID, false),
            AccountMeta::new_readonly(SYSTEM_PROGRAM_ID, false),
        ],
        instruction::IssueStatement { args: args.clone() }.data(),
    )
}

fn revoke_ix(user: Pubkey, statement_id: u64) -> Instruction {
    let statement = pda(&[STATEMENT_SEED, user.as_ref(), &statement_id.to_le_bytes()]);
    ix(
        vec![
            AccountMeta::new_readonly(user, true),
            AccountMeta::new(statement, false),
        ],
        instruction::RevokeStatement {}.data(),
    )
}

fn started() -> (MolluskContext<Store>, Keys) {
    let (context, keys) = harness(fresh(), USDC_DECIMALS);
    let result =
        context.process_instruction(&initialize_ix(&keys, keys.issuer, keys.treasury, keys.mint));
    assert_ok(&result);
    (context, keys)
}

fn load_config(context: &MolluskContext<Store>, keys: &Keys) -> state::Config {
    let store = context.account_store.borrow();
    let account = store.get_account(&keys.config).unwrap();
    let mut data: &[u8] = &account.data;
    state::Config::try_deserialize(&mut data).unwrap()
}

fn load_statement(
    context: &MolluskContext<Store>,
    user: &Pubkey,
    statement_id: u64,
) -> state::Statement {
    let key = pda(&[STATEMENT_SEED, user.as_ref(), &statement_id.to_le_bytes()]);
    let store = context.account_store.borrow();
    let account = store.get_account(&key).unwrap();
    let mut data: &[u8] = &account.data;
    state::Statement::try_deserialize(&mut data).unwrap()
}

fn assert_ok(result: &mollusk_svm::result::InstructionResult) {
    assert_eq!(
        result.program_result,
        ProgramResult::Success,
        "{:?}",
        result.program_result
    );
}

fn assert_err(result: &mollusk_svm::result::InstructionResult, err: DoxxiError) {
    assert_eq!(
        result.program_result,
        ProgramResult::Failure(doxxi_error(err)),
        "{:?}",
        result.program_result
    );
}

#[test]
fn issue_pays_treasury_and_revoke_does_not_refund() {
    let (context, keys) = started();
    let args = issue_args(PRICE, 7);
    assert_ok(&context.process_instruction(&issue_ix(
        keys.admin,
        keys.user,
        &keys,
        &args,
        keys.user_token,
        keys.treasury,
        keys.treasury_token,
        keys.mint,
    )));

    let statement = load_statement(&context, &keys.user, args.statement_id);
    assert_eq!(statement.user, anchor(&keys.user));
    assert_eq!(statement.treasury, anchor(&keys.treasury));
    assert_eq!(statement.payment_mint, anchor(&keys.mint));
    assert_eq!(statement.price, PRICE);
    assert_eq!(statement.paid_at, PAID_AT);
    assert_eq!(statement.created_at, PAID_AT);
    assert_eq!(statement.confirmed_count, 2);
    assert_eq!(statement.currency, "USD");
    assert!(!statement.revoked);

    let store = context.account_store.borrow();
    assert_eq!(
        token_amount(&store.get_account(&keys.user_token).unwrap()),
        USER_USDC - PRICE
    );
    assert_eq!(
        token_amount(&store.get_account(&keys.treasury_token).unwrap()),
        PRICE
    );
    drop(store);

    assert_ok(&context.process_instruction(&revoke_ix(keys.user, args.statement_id)));
    assert!(load_statement(&context, &keys.user, args.statement_id).revoked);
    let store = context.account_store.borrow();
    assert_eq!(
        token_amount(&store.get_account(&keys.user_token).unwrap()),
        USER_USDC - PRICE
    );
    assert_eq!(
        token_amount(&store.get_account(&keys.treasury_token).unwrap()),
        PRICE
    );
    drop(store);

    assert_err(
        &context.process_instruction(&revoke_ix(keys.user, args.statement_id)),
        DoxxiError::AlreadyRevoked,
    );
}

#[test]
fn update_config_replaces_payment_fields_and_keeps_admin() {
    let (context, keys) = started();
    let new_issuer = fresh();
    let new_treasury = fresh();
    let new_mint = fresh();
    let new_treasury_token = fresh();
    let user_for_new_mint = fresh();
    {
        let mut store = context.account_store.borrow_mut();
        store.store_account(new_treasury, wallet(LAMPORTS));
        store.store_account(new_mint, usdc_mint(new_mint, USDC_DECIMALS));
        store.store_account(
            new_treasury_token,
            usdc_account(new_treasury_token, new_mint, new_treasury, 0),
        );
        store.store_account(
            user_for_new_mint,
            usdc_account(user_for_new_mint, new_mint, keys.user, USER_USDC),
        );
    }

    assert_ok(&context.process_instruction(&update_ix(
        keys.admin,
        &keys,
        new_issuer,
        new_treasury,
        new_mint,
    )));
    let config = load_config(&context, &keys);
    assert_eq!(config.admin, anchor(&keys.admin));
    assert_eq!(config.issuer, anchor(&new_issuer));
    assert_eq!(config.treasury, anchor(&new_treasury));
    assert_eq!(config.payment_mint, anchor(&new_mint));

    let stranger = fresh();
    context
        .account_store
        .borrow_mut()
        .store_account(stranger, wallet(LAMPORTS));
    assert_err(
        &context.process_instruction(&update_ix(
            stranger,
            &keys,
            new_issuer,
            new_treasury,
            new_mint,
        )),
        DoxxiError::Unauthorized,
    );

    let args = issue_args(PRICE, 8);
    assert_ok(&context.process_instruction(&issue_ix(
        keys.admin,
        keys.user,
        &keys,
        &args,
        user_for_new_mint,
        new_treasury,
        new_treasury_token,
        new_mint,
    )));
    let store = context.account_store.borrow();
    assert_eq!(
        token_amount(&store.get_account(&new_treasury_token).unwrap()),
        PRICE
    );
    assert_eq!(
        token_amount(&store.get_account(&user_for_new_mint).unwrap()),
        USER_USDC - PRICE
    );
}

#[test]
fn initialize_rejects_wrong_authority_bad_decimals_and_default_issuer() {
    let stranger = fresh();
    let (context, keys) = harness(fresh(), USDC_DECIMALS);
    context
        .account_store
        .borrow_mut()
        .store_account(keys.program_data, program_data_account(&stranger));
    assert_err(
        &context.process_instruction(&initialize_ix(&keys, keys.issuer, keys.treasury, keys.mint)),
        DoxxiError::Unauthorized,
    );

    let (context, keys) = harness(fresh(), 9);
    assert_err(
        &context.process_instruction(&initialize_ix(&keys, keys.issuer, keys.treasury, keys.mint)),
        DoxxiError::InvalidMint,
    );

    let (context, keys) = harness(fresh(), USDC_DECIMALS);
    assert_err(
        &context.process_instruction(&initialize_ix(
            &keys,
            Pubkey::default(),
            keys.treasury,
            keys.mint,
        )),
        DoxxiError::InvalidPaymentConfig,
    );
}

#[test]
fn issue_rejects_invalid_statement_and_payment() {
    let (context, keys) = started();

    let mut args = issue_args(0, 1);
    assert_err(
        &context.process_instruction(&issue_ix(
            keys.admin,
            keys.user,
            &keys,
            &args,
            keys.user_token,
            keys.treasury,
            keys.treasury_token,
            keys.mint,
        )),
        DoxxiError::InvalidPrice,
    );

    args = issue_args(PRICE, 2);
    args.currency = "usd".to_string();
    assert_err(
        &context.process_instruction(&issue_ix(
            keys.admin,
            keys.user,
            &keys,
            &args,
            keys.user_token,
            keys.treasury,
            keys.treasury_token,
            keys.mint,
        )),
        DoxxiError::InvalidCurrency,
    );

    args = issue_args(PRICE, 3);
    args.period_end = args.period_start;
    assert_err(
        &context.process_instruction(&issue_ix(
            keys.admin,
            keys.user,
            &keys,
            &args,
            keys.user_token,
            keys.treasury,
            keys.treasury_token,
            keys.mint,
        )),
        DoxxiError::InvalidPeriod,
    );

    args = issue_args(PRICE, 4);
    args.doc_hash = [0u8; 32];
    assert_err(
        &context.process_instruction(&issue_ix(
            keys.admin,
            keys.user,
            &keys,
            &args,
            keys.user_token,
            keys.treasury,
            keys.treasury_token,
            keys.mint,
        )),
        DoxxiError::InvalidHash,
    );

    args = issue_args(PRICE, 5);
    args.confirmed_count = args.line_count + 1;
    assert_err(
        &context.process_instruction(&issue_ix(
            keys.admin,
            keys.user,
            &keys,
            &args,
            keys.user_token,
            keys.treasury,
            keys.treasury_token,
            keys.mint,
        )),
        DoxxiError::InvalidCounts,
    );

    args = issue_args(PRICE, 6);
    let poor_token = fresh();
    context.account_store.borrow_mut().store_account(
        poor_token,
        usdc_account(poor_token, keys.mint, keys.user, PRICE - 1),
    );
    assert_err(
        &context.process_instruction(&issue_ix(
            keys.admin,
            keys.user,
            &keys,
            &args,
            poor_token,
            keys.treasury,
            keys.treasury_token,
            keys.mint,
        )),
        DoxxiError::InsufficientBalance,
    );

    let other_mint = fresh();
    context
        .account_store
        .borrow_mut()
        .store_account(other_mint, usdc_mint(other_mint, USDC_DECIMALS));
    assert_err(
        &context.process_instruction(&issue_ix(
            keys.admin,
            keys.user,
            &keys,
            &args,
            keys.user_token,
            keys.treasury,
            keys.treasury_token,
            other_mint,
        )),
        DoxxiError::InvalidMint,
    );

    let wrong_treasury = fresh();
    let wrong_treasury_token = fresh();
    {
        let mut store = context.account_store.borrow_mut();
        store.store_account(wrong_treasury, wallet(LAMPORTS));
        store.store_account(
            wrong_treasury_token,
            usdc_account(wrong_treasury_token, keys.mint, wrong_treasury, 0),
        );
    }
    assert_err(
        &context.process_instruction(&issue_ix(
            keys.admin,
            keys.user,
            &keys,
            &args,
            keys.user_token,
            wrong_treasury,
            wrong_treasury_token,
            keys.mint,
        )),
        DoxxiError::WrongTreasury,
    );

    let stranger = fresh();
    context
        .account_store
        .borrow_mut()
        .store_account(stranger, wallet(LAMPORTS));
    assert_err(
        &context.process_instruction(&issue_ix(
            stranger,
            keys.user,
            &keys,
            &args,
            keys.user_token,
            keys.treasury,
            keys.treasury_token,
            keys.mint,
        )),
        DoxxiError::Unauthorized,
    );

    let foreign_token = fresh();
    let foreign_owner = fresh();
    context.account_store.borrow_mut().store_account(
        foreign_token,
        usdc_account(foreign_token, keys.mint, foreign_owner, USER_USDC),
    );
    assert_err(
        &context.process_instruction(&issue_ix(
            keys.admin,
            keys.user,
            &keys,
            &args,
            foreign_token,
            keys.treasury,
            keys.treasury_token,
            keys.mint,
        )),
        DoxxiError::InvalidUserAta,
    );
}
