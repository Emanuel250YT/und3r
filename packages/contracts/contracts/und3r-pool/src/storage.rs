//! Storage access and the TTL policy.
//!
//! - **Instance** (the config): every call extends it (and the contract code)
//!   to [`INSTANCE_TTL_EXTEND_TO`] once fewer than [`INSTANCE_TTL_THRESHOLD`]
//!   ledgers are left.
//! - **Persistent** (tournaments, entries, claim and refund marks): an entry
//!   is extended to [`PERSISTENT_TTL_EXTEND_TO`] once fewer than
//!   [`PERSISTENT_TTL_THRESHOLD`] ledgers are left, whenever a call writes it
//!   or reads it (views included), so a winner may claim months after the
//!   results.
//! - An entry nobody touches for that long is archived, never lost: the
//!   client restores it (the simulation's restore preamble) before using it.
//!
//! Ledger counts assume 5 seconds per ledger.

use soroban_sdk::{panic_with_error, Address, Env, IntoVal, TryFromVal, Val};

use crate::{
    errors::Error,
    types::{Config, DataKey, Tournament},
};

/// Ledgers in a day at 5 seconds per ledger.
pub const DAY_IN_LEDGERS: u32 = 17_280;
pub const INSTANCE_TTL_THRESHOLD: u32 = 30 * DAY_IN_LEDGERS;
pub const INSTANCE_TTL_EXTEND_TO: u32 = 120 * DAY_IN_LEDGERS;
pub const PERSISTENT_TTL_THRESHOLD: u32 = 30 * DAY_IN_LEDGERS;
pub const PERSISTENT_TTL_EXTEND_TO: u32 = 120 * DAY_IN_LEDGERS;

pub fn extend_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_TTL_THRESHOLD, INSTANCE_TTL_EXTEND_TO);
}

/// A persistent value, extending its TTL when it exists.
fn read<V: TryFromVal<Env, Val>>(env: &Env, key: &DataKey) -> Option<V> {
    let value = env.storage().persistent().get(key);
    if value.is_some() {
        env.storage().persistent().extend_ttl(
            key,
            PERSISTENT_TTL_THRESHOLD,
            PERSISTENT_TTL_EXTEND_TO,
        );
    }
    value
}

/// Writes a persistent value and extends its TTL.
fn write<V: IntoVal<Env, Val>>(env: &Env, key: &DataKey, value: &V) {
    env.storage().persistent().set(key, value);
    env.storage()
        .persistent()
        .extend_ttl(key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_EXTEND_TO);
}

// --- instance -------------------------------------------------------------------

pub fn config(env: &Env) -> Config {
    env.storage().instance().get(&DataKey::Config).unwrap()
}

pub fn set_config(env: &Env, config: &Config) {
    env.storage().instance().set(&DataKey::Config, config);
}

// --- persistent -----------------------------------------------------------------

pub fn has_tournament(env: &Env, id: u64) -> bool {
    env.storage().persistent().has(&DataKey::Tournament(id))
}

/// The tournament, or `NotFound`.
pub fn tournament(env: &Env, id: u64) -> Tournament {
    match read(env, &DataKey::Tournament(id)) {
        Some(t) => t,
        None => panic_with_error!(env, Error::NotFound),
    }
}

pub fn set_tournament(env: &Env, id: u64, t: &Tournament) {
    write(env, &DataKey::Tournament(id), t);
}

pub fn entries(env: &Env, id: u64, user: &Address) -> u32 {
    read(env, &DataKey::Entries(id, user.clone())).unwrap_or(0)
}

pub fn set_entries(env: &Env, id: u64, user: &Address, count: u32) {
    write(env, &DataKey::Entries(id, user.clone()), &count);
}

pub fn claimed(env: &Env, id: u64, user: &Address) -> bool {
    read(env, &DataKey::Claimed(id, user.clone())).unwrap_or(false)
}

pub fn set_claimed(env: &Env, id: u64, user: &Address) {
    write(env, &DataKey::Claimed(id, user.clone()), &true);
}

pub fn refunded(env: &Env, id: u64, user: &Address) -> bool {
    read(env, &DataKey::Refunded(id, user.clone())).unwrap_or(false)
}

pub fn set_refunded(env: &Env, id: u64, user: &Address) {
    write(env, &DataKey::Refunded(id, user.clone()), &true);
}
