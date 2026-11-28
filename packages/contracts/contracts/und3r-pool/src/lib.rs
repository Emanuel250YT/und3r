//! # und3r pool
//!
//! Holds the prize pool of every und3r tournament (art, drawing, dance, music
//! videos...). Entries are paid in one Stellar Asset Contract (USDC).
//!
//! - The ADMIN creates a tournament with a size (slots), an entry fee and an
//!   optional registration deadline, all from the platform's fixed tables
//!   (`packages/core/src/rules.ts`).
//! - Accounts ENTER by paying `count × entry_fee`; one account holds at most
//!   1% of the slots (never less than one). The last slot makes it FULL.
//! - Once the results are in, the admin SETTLES it: 10% of the gross goes to
//!   the treasury (fixed, no setter) and the Merkle root of every winner's
//!   payout is stored. Anyone may then CLAIM a winner's payout to the winner
//!   with its proof (see [`merkle`]); the total paid never exceeds the prize
//!   pool.
//! - A tournament only starts with at least 80% of its slots taken
//!   ([`min_entries_to_start`]). The admin may CLOSE registration before it
//!   is full (early, or at the deadline) once it holds that minimum: it
//!   becomes FULL with the entries it has, and is settled on them.
//! - The admin may CANCEL a tournament at any time before it is settled, and
//!   anyone may cancel an open one whose deadline passed short of the
//!   minimum. Every entry of a cancelled tournament is REFUNDED to its
//!   account (anyone may trigger it).
//!
//! Soroban specifics: the entrant authorizes `enter` (and the token pull
//! inside it); tokens are pulled with `transfer` (no allowance); re-entry is
//! forbidden by the host. Storage and TTL policy: see [`storage`].
#![no_std]

mod errors;
mod events;
pub mod merkle;
pub mod storage;
mod types;

#[cfg(test)]
mod test;

use soroban_sdk::{
    contract, contractimpl, panic_with_error, token, Address, BytesN, ContractExecutable, Env, Vec,
};

pub use crate::errors::Error;
pub use crate::events::*;
pub use crate::types::{Config, DataKey, Status, Tournament};

// --- the platform's rules (packages/core/src/rules.ts) --------------------------

/// Tournament sizes.
pub const SLOT_SIZES: [u32; 9] = [50, 100, 250, 500, 1000, 1500, 2500, 5000, 10000];
/// Entry fees in whole tokens (multiplied by 10^decimals).
pub const ENTRY_FEES: [i128; 8] = [1, 10, 25, 50, 100, 250, 500, 1000];
/// The platform keeps 10% of every tournament's gross. Fixed: nothing changes it.
pub const PLATFORM_FEE_BPS: i128 = 1_000;
/// One account may hold at most 1% of a tournament's slots (never less than one).
pub const MAX_ENTRY_SHARE_BPS: u32 = 100;
/// A tournament starts only with at least 80% of its slots taken.
pub const MIN_START_SHARE_BPS: u32 = 8_000;
/// Basis points in one whole.
pub const BPS: i128 = 10_000;
/// The most decimals a token may have (1000 × 10^18 stays far inside i128).
pub const MAX_DECIMALS: u32 = 18;

/// The most entries one account may hold in a tournament of `slots`.
pub fn max_entries_per_user(slots: u32) -> u32 {
    let share = u64::from(slots) * u64::from(MAX_ENTRY_SHARE_BPS) / 10_000;
    (share as u32).max(1)
}

/// The fewest entries a tournament of `slots` starts with (80%, rounded up).
pub fn min_entries_to_start(slots: u32) -> u32 {
    let min = (u64::from(slots) * u64::from(MIN_START_SHARE_BPS)).div_ceil(10_000);
    min as u32
}

/// The platform's share of `gross`.
pub fn platform_fee(gross: i128) -> i128 {
    gross.checked_mul(PLATFORM_FEE_BPS).expect("fee overflow") / BPS
}

#[contract]
pub struct Pool;

#[contractimpl]
impl Pool {
    // --- construction and administration ------------------------------------------

    /// Stores the admin, the token (and its decimals) and the treasury.
    pub fn __constructor(env: Env, admin: Address, token: Address, treasury: Address) {
        let decimals = token::TokenClient::new(&env, &token).decimals();
        if decimals > MAX_DECIMALS {
            panic_with_error!(&env, Error::InvalidDecimals);
        }
        storage::set_config(
            &env,
            &Config {
                admin,
                token,
                treasury,
                decimals,
            },
        );
        storage::extend_instance(&env);
    }

    /// Admin. Hands the admin role to `new_admin`.
    pub fn set_admin(env: Env, new_admin: Address) {
        let mut config = admin_call(&env);
        config.admin = new_admin.clone();
        storage::set_config(&env, &config);
        AdminSet { admin: new_admin }.publish(&env);
    }

    /// Admin. Platform fees of later settlements go to `treasury`.
    pub fn set_treasury(env: Env, treasury: Address) {
        let mut config = admin_call(&env);
        config.treasury = treasury.clone();
        storage::set_config(&env, &config);
        TreasurySet { treasury }.publish(&env);
    }

    /// Admin. Replaces the contract's code with the uploaded wasm `wasm_hash`.
    pub fn upgrade(env: Env, wasm_hash: BytesN<32>) {
        admin_call(&env);
        env.deployer()
            .update_current_contract(ContractExecutable::Wasm(wasm_hash.clone()));
        Upgraded { wasm_hash }.publish(&env);
    }

    // --- tournaments ------------------------------------------------------------------

    /// Admin. Opens tournament `id` with `slots` slots, an entry fee of
    /// `entry_fee` base units and a registration deadline (unix seconds, 0 = none).
    pub fn create(env: Env, id: u64, slots: u32, entry_fee: i128, deadline: u64) {
        let config = admin_call(&env);
        if storage::has_tournament(&env, id) {
            panic_with_error!(&env, Error::AlreadyExists);
        }
        if !SLOT_SIZES.contains(&slots) {
            panic_with_error!(&env, Error::InvalidSlots);
        }
        let unit = 10i128.checked_pow(config.decimals).expect("decimals");
        if !ENTRY_FEES
            .iter()
            .any(|fee| fee.checked_mul(unit) == Some(entry_fee))
        {
            panic_with_error!(&env, Error::InvalidFee);
        }
        if deadline != 0 && deadline <= env.ledger().timestamp() {
            panic_with_error!(&env, Error::InvalidDeadline);
        }
        storage::set_tournament(
            &env,
            id,
            &Tournament {
                slots,
                entry_fee,
                deadline,
                entries: 0,
                status: Status::Open,
                prize_pool: 0,
                claimed: 0,
                root: BytesN::from_array(&env, &[0; 32]),
            },
        );
        Created {
            id,
            slots,
            entry_fee,
            deadline,
        }
        .publish(&env);
    }

    /// `user` buys `count` entries of tournament `id`, paying `count × entry_fee`.
    pub fn enter(env: Env, user: Address, id: u64, count: u32) {
        user.require_auth();
        let config = touch(&env);
        let mut t = storage::tournament(&env, id);
        if t.status != Status::Open {
            panic_with_error!(&env, Error::NotOpen);
        }
        if expired(&env, &t) {
            panic_with_error!(&env, Error::DeadlinePassed);
        }
        if count == 0 {
            panic_with_error!(&env, Error::InvalidCount);
        }
        let entries = match t.entries.checked_add(count) {
            Some(entries) if entries <= t.slots => entries,
            _ => panic_with_error!(&env, Error::SlotsExceeded),
        };
        let held = match storage::entries(&env, id, &user).checked_add(count) {
            Some(held) if held <= max_entries_per_user(t.slots) => held,
            _ => panic_with_error!(&env, Error::UserCapExceeded),
        };
        let amount = t
            .entry_fee
            .checked_mul(i128::from(count))
            .expect("amount overflow");
        token::TokenClient::new(&env, &config.token).transfer(
            &user,
            env.current_contract_address(),
            &amount,
        );
        storage::set_entries(&env, id, &user, held);
        t.entries = entries;
        let filled = entries == t.slots;
        if filled {
            t.status = Status::Full;
        }
        storage::set_tournament(&env, id, &t);
        Entered {
            id,
            user,
            count,
            entries,
        }
        .publish(&env);
        if filled {
            Filled { id, entries }.publish(&env);
        }
    }

    /// Admin. Closes registration of open tournament `id` with the entries it
    /// has (at least [`min_entries_to_start`]): it becomes Full, takes no more
    /// entries and settles on those entries.
    pub fn close(env: Env, id: u64) {
        admin_call(&env);
        let mut t = storage::tournament(&env, id);
        if t.status != Status::Open {
            panic_with_error!(&env, Error::NotOpen);
        }
        if t.entries == 0 {
            panic_with_error!(&env, Error::NoEntries);
        }
        if t.entries < min_entries_to_start(t.slots) {
            panic_with_error!(&env, Error::BelowMinimum);
        }
        t.status = Status::Full;
        storage::set_tournament(&env, id, &t);
        Closed {
            id,
            entries: t.entries,
        }
        .publish(&env);
    }

    /// Admin. Pays the platform fee to the treasury and stores the payouts' Merkle root.
    pub fn settle(env: Env, id: u64, root: BytesN<32>) {
        let config = admin_call(&env);
        let mut t = storage::tournament(&env, id);
        if t.status != Status::Full {
            panic_with_error!(&env, Error::NotFull);
        }
        if root.to_array() == [0; 32] {
            panic_with_error!(&env, Error::InvalidRoot);
        }
        let gross = t
            .entry_fee
            .checked_mul(i128::from(t.entries))
            .expect("gross overflow");
        let fee = platform_fee(gross);
        let prize_pool = gross.checked_sub(fee).expect("pool underflow");
        token::TokenClient::new(&env, &config.token).transfer(
            &env.current_contract_address(),
            &config.treasury,
            &fee,
        );
        t.status = Status::Settled;
        t.prize_pool = prize_pool;
        t.root = root.clone();
        storage::set_tournament(&env, id, &t);
        Settled {
            id,
            root,
            prize_pool,
            fee,
        }
        .publish(&env);
    }

    /// Pays `user` its `amount` of tournament `id`'s prize pool, proven by
    /// `proof` against the stored root. Anyone may call it; the money only
    /// ever goes to `user`.
    pub fn claim(env: Env, user: Address, id: u64, amount: i128, proof: Vec<BytesN<32>>) {
        let config = touch(&env);
        let mut t = storage::tournament(&env, id);
        if t.status != Status::Settled {
            panic_with_error!(&env, Error::NotSettled);
        }
        if storage::claimed(&env, id, &user) {
            panic_with_error!(&env, Error::AlreadyClaimed);
        }
        if amount <= 0 {
            panic_with_error!(&env, Error::InvalidAmount);
        }
        let leaf = merkle::leaf(&env, id, &user, amount);
        if !merkle::verify(&env, &t.root, &leaf, &proof) {
            panic_with_error!(&env, Error::InvalidProof);
        }
        let claimed = t.claimed.checked_add(amount).expect("claimed overflow");
        if claimed > t.prize_pool {
            panic_with_error!(&env, Error::PoolExceeded);
        }
        storage::set_claimed(&env, id, &user);
        t.claimed = claimed;
        storage::set_tournament(&env, id, &t);
        token::TokenClient::new(&env, &config.token).transfer(
            &env.current_contract_address(),
            &user,
            &amount,
        );
        Claimed { id, user, amount }.publish(&env);
    }

    /// Cancels tournament `id`: the admin at any time before it is settled,
    /// or anyone once it is open past its deadline short of the minimum
    /// (one that reached it waits for the admin to close registration).
    pub fn cancel(env: Env, id: u64) {
        let config = touch(&env);
        let mut t = storage::tournament(&env, id);
        if t.status == Status::Settled || t.status == Status::Cancelled {
            panic_with_error!(&env, Error::CannotCancel);
        }
        let expired = t.status == Status::Open
            && expired(&env, &t)
            && t.entries < min_entries_to_start(t.slots);
        if !expired {
            config.admin.require_auth();
        }
        t.status = Status::Cancelled;
        storage::set_tournament(&env, id, &t);
        Cancelled {
            id,
            entries: t.entries,
            expired,
        }
        .publish(&env);
    }

    /// Returns `user`'s entry fees of cancelled tournament `id` to it. Anyone may call it.
    pub fn refund(env: Env, user: Address, id: u64) {
        let config = touch(&env);
        let t = storage::tournament(&env, id);
        if t.status != Status::Cancelled {
            panic_with_error!(&env, Error::NotCancelled);
        }
        let entries = storage::entries(&env, id, &user);
        if entries == 0 {
            panic_with_error!(&env, Error::NothingToRefund);
        }
        if storage::refunded(&env, id, &user) {
            panic_with_error!(&env, Error::AlreadyRefunded);
        }
        let amount = t
            .entry_fee
            .checked_mul(i128::from(entries))
            .expect("amount overflow");
        storage::set_refunded(&env, id, &user);
        token::TokenClient::new(&env, &config.token).transfer(
            &env.current_contract_address(),
            &user,
            &amount,
        );
        Refunded {
            id,
            user,
            entries,
            amount,
        }
        .publish(&env);
    }

    // --- views --------------------------------------------------------------------------

    /// Tournament `id`, or `NotFound`.
    pub fn tournament(env: Env, id: u64) -> Tournament {
        touch(&env);
        storage::tournament(&env, id)
    }

    /// The entries `user` holds in tournament `id`.
    pub fn entries_of(env: Env, id: u64, user: Address) -> u32 {
        touch(&env);
        storage::entries(&env, id, &user)
    }

    pub fn is_claimed(env: Env, id: u64, user: Address) -> bool {
        touch(&env);
        storage::claimed(&env, id, &user)
    }

    pub fn is_refunded(env: Env, id: u64, user: Address) -> bool {
        touch(&env);
        storage::refunded(&env, id, &user)
    }

    pub fn config(env: Env) -> Config {
        touch(&env)
    }
}

/// Extends the instance and answers the config.
fn touch(env: &Env) -> Config {
    storage::extend_instance(env);
    storage::config(env)
}

/// The config, after the admin authorized the call.
fn admin_call(env: &Env) -> Config {
    let config = touch(env);
    config.admin.require_auth();
    config
}

/// Whether `t` has a deadline and it passed (registration closes at the deadline).
fn expired(env: &Env, t: &Tournament) -> bool {
    t.deadline != 0 && env.ledger().timestamp() >= t.deadline
}
