//! The TTL policy: every write and read extends what it touches, so a winner
//! can claim months after the results.

use soroban_sdk::{
    testutils::storage::{Instance as _, Persistent as _},
    Symbol,
};

use super::*;
use crate::{
    storage::{
        DAY_IN_LEDGERS, INSTANCE_TTL_EXTEND_TO, INSTANCE_TTL_THRESHOLD, PERSISTENT_TTL_EXTEND_TO,
        PERSISTENT_TTL_THRESHOLD,
    },
    DataKey,
};

fn ttl(t: &T, key: &DataKey) -> u32 {
    t.env
        .as_contract(&t.id, || t.env.storage().persistent().get_ttl(key))
}

fn instance_ttl(t: &T) -> u32 {
    t.env
        .as_contract(&t.id, || t.env.storage().instance().get_ttl())
}

/// Moves the ledger `days` days ahead (sequence and time).
fn age(t: &T, days: u32) {
    let ledgers = days * DAY_IN_LEDGERS;
    t.env
        .ledger()
        .set_sequence_number(t.env.ledger().sequence() + ledgers);
    t.warp(u64::from(ledgers) * 5);
}

/// Keeps the token alive: its instance and the balances of `holders`. The
/// SAC renews its own instance for a week only; on a network an archived
/// token entry is restored by the client, in a test it must not expire.
fn keep_token(t: &T, holders: &[&Address]) {
    let max = t.env.storage().max_ttl();
    t.env.as_contract(&t.token, || {
        t.env.storage().instance().extend_ttl(max, max);
        for holder in holders {
            let key = (Symbol::new(&t.env, "Balance"), (*holder).clone());
            if t.env.storage().persistent().has(&key) {
                t.env.storage().persistent().extend_ttl(&key, max, max);
            }
        }
    });
}

#[test]
fn writes_extend_to_the_full_ttl() {
    let t = T::new();
    t.create(1, 50, 1);
    let user = t.entrant(1, 1);
    assert_eq!(ttl(&t, &DataKey::Tournament(1)), PERSISTENT_TTL_EXTEND_TO);
    assert_eq!(
        ttl(&t, &DataKey::Entries(1, user.clone())),
        PERSISTENT_TTL_EXTEND_TO
    );
    assert_eq!(instance_ttl(&t), INSTANCE_TTL_EXTEND_TO);
}

#[test]
fn reads_extend_an_entry_once_it_is_below_the_threshold() {
    let t = T::new();
    t.create(1, 50, 1);
    let user = t.entrant(1, 1);
    let days_to_threshold = (PERSISTENT_TTL_EXTEND_TO - PERSISTENT_TTL_THRESHOLD) / DAY_IN_LEDGERS;

    // above the threshold a read leaves the TTL alone
    age(&t, 10);
    t.pool.tournament(&1);
    assert_eq!(
        ttl(&t, &DataKey::Tournament(1)),
        PERSISTENT_TTL_EXTEND_TO - 10 * DAY_IN_LEDGERS
    );

    // below it, views extend what they read (and the instance)
    age(&t, days_to_threshold - 9);
    assert!(ttl(&t, &DataKey::Tournament(1)) < PERSISTENT_TTL_THRESHOLD);
    assert!(instance_ttl(&t) < INSTANCE_TTL_THRESHOLD);
    t.pool.tournament(&1);
    t.pool.entries_of(&1, &user);
    assert_eq!(ttl(&t, &DataKey::Tournament(1)), PERSISTENT_TTL_EXTEND_TO);
    assert_eq!(
        ttl(&t, &DataKey::Entries(1, user.clone())),
        PERSISTENT_TTL_EXTEND_TO
    );
    assert_eq!(instance_ttl(&t), INSTANCE_TTL_EXTEND_TO);
}

#[test]
fn a_winner_claims_months_after_the_results() {
    let t = T::new();
    let entrants = t.full(1, 50, 1);
    let payouts: std::vec::Vec<(Address, i128)> = entrants
        .iter()
        .take(3)
        .zip([30 * U, 10 * U, 5 * U])
        .map(|((user, _), amount)| (user.clone(), amount))
        .collect();
    let (root, proofs) = payout_tree(&t.env, 1, &payouts);
    t.pool.settle(&1, &root);

    // nearly the whole TTL passes before each claim, and each claim renews it
    for p in &proofs {
        keep_token(&t, &[&t.id, &p.user]);
        age(&t, PERSISTENT_TTL_EXTEND_TO / DAY_IN_LEDGERS - 1);
        t.pool.claim(&p.user, &1, &p.amount, &p.proof);
        assert_eq!(ttl(&t, &DataKey::Tournament(1)), PERSISTENT_TTL_EXTEND_TO);
        assert_eq!(
            ttl(&t, &DataKey::Claimed(1, p.user.clone())),
            PERSISTENT_TTL_EXTEND_TO
        );
        assert!(t.pool.is_claimed(&1, &p.user));
    }
    assert_eq!(t.tournament(1).claimed, 45 * U);
}

#[test]
fn refunds_months_after_the_cancellation() {
    let t = T::new();
    t.create(1, 100, 10);
    let user = t.entrant(1, 1);
    t.pool.cancel(&1);
    keep_token(&t, &[&t.id, &user]);
    age(&t, PERSISTENT_TTL_EXTEND_TO / DAY_IN_LEDGERS - 1);
    t.pool.refund(&user, &1);
    assert_eq!(t.wallet(&user), 10 * U);
    assert_eq!(
        ttl(&t, &DataKey::Refunded(1, user.clone())),
        PERSISTENT_TTL_EXTEND_TO
    );
}
