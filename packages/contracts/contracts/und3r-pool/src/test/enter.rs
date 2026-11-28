//! `enter`: payment, the per-account cap, filling up, refusals.

use super::*;
use crate::{Entered, Filled, SLOT_SIZES};

#[test]
fn takes_count_times_the_fee_and_records_the_entries() {
    let t = T::new();
    t.create(1, 1000, 25);
    let user = t.funded(100 * U);
    t.pool.enter(&user, &1, &3);
    assert!(t.emitted(&Entered {
        id: 1,
        user: user.clone(),
        count: 3,
        entries: 3,
    }));
    assert_eq!(t.wallet(&user), 25 * U);
    assert_eq!(t.wallet(&t.id), 75 * U);
    assert_eq!(t.pool.entries_of(&1, &user), 3);
    assert_eq!(t.tournament(1).entries, 3);
    assert_eq!(t.tournament(1).status, Status::Open);

    t.pool.enter(&user, &1, &1);
    assert_eq!(t.pool.entries_of(&1, &user), 4);
    assert_eq!(t.wallet(&user), 0);
}

#[test]
fn caps_each_account_at_one_percent_of_the_slots() {
    let expected = [1u32, 1, 2, 5, 10, 15, 25, 50, 100];
    for (slots, cap) in SLOT_SIZES.into_iter().zip(expected) {
        assert_eq!(max_entries_per_user(slots), cap, "{slots} slots");
    }
    let t = T::new();
    for (id, slots) in SLOT_SIZES.into_iter().enumerate() {
        let id = id as u64;
        let cap = max_entries_per_user(slots);
        t.create(id, slots, 1);
        let user = t.funded(i128::from(cap + 1) * U);
        fails(
            t.pool.try_enter(&user, &id, &(cap + 1)),
            Error::UserCapExceeded,
        );
        t.pool.enter(&user, &id, &cap);
        fails(t.pool.try_enter(&user, &id, &1), Error::UserCapExceeded);
        assert_eq!(t.pool.entries_of(&id, &user), cap);
        assert_eq!(t.wallet(&user), U);
    }
}

#[test]
fn the_cap_adds_up_over_several_calls() {
    let t = T::new();
    t.create(1, 1000, 1);
    let user = t.funded(20 * U);
    for _ in 0..10 {
        t.pool.enter(&user, &1, &1);
    }
    fails(t.pool.try_enter(&user, &1, &1), Error::UserCapExceeded);
    assert_eq!(t.pool.entries_of(&1, &user), 10);
}

#[test]
fn the_last_slot_makes_it_full() {
    let t = T::new();
    t.create(1, 50, 1);
    for _ in 0..49 {
        t.entrant(1, 1);
    }
    assert_eq!(t.tournament(1).status, Status::Open);
    let last = t.entrant(1, 1);
    assert!(t.emitted(&Filled { id: 1, entries: 50 }));
    assert!(t.emitted(&Entered {
        id: 1,
        user: last,
        count: 1,
        entries: 50,
    }));
    let full = t.tournament(1);
    assert_eq!(full.status, Status::Full);
    assert_eq!(full.entries, 50);
    assert_eq!(t.wallet(&t.id), 50 * U);

    let late = t.funded(U);
    fails(t.pool.try_enter(&late, &1, &1), Error::NotOpen);
}

#[test]
fn refuses_more_entries_than_the_slots_left() {
    let t = T::new();
    t.create(1, 250, 10);
    // 124 accounts with 2 entries each, one with 1: one slot left
    for _ in 0..124 {
        t.entrant(1, 2);
    }
    let user = t.entrant(1, 1);
    assert_eq!(t.tournament(1).entries, 249);
    fails(t.pool.try_enter(&user, &1, &2), Error::SlotsExceeded);
    let other = t.funded(20 * U);
    fails(t.pool.try_enter(&other, &1, &2), Error::SlotsExceeded);
    t.pool.enter(&other, &1, &1);
    assert_eq!(t.tournament(1).status, Status::Full);
    assert_eq!(t.wallet(&t.id), 2500 * U);
}

#[test]
fn refuses_a_count_of_zero() {
    let t = T::new();
    t.create(1, 50, 1);
    let user = t.funded(U);
    fails(t.pool.try_enter(&user, &1, &0), Error::InvalidCount);
    fails(t.pool.try_enter(&user, &1, &u32::MAX), Error::SlotsExceeded);
}

#[test]
fn closes_at_the_deadline() {
    let t = T::new();
    t.pool.create(&1, &50, &U, &(START + 100));
    let early = t.funded(U);
    t.warp(99);
    t.pool.enter(&early, &1, &1);
    t.warp(1);
    let late = t.funded(U);
    fails(t.pool.try_enter(&late, &1, &1), Error::DeadlinePassed);
    assert_eq!(t.wallet(&late), U);
}

#[test]
fn refuses_entries_once_settled_or_cancelled() {
    let t = T::new();
    t.create(1, 50, 1);
    t.pool.cancel(&1);
    let user = t.funded(U);
    fails(t.pool.try_enter(&user, &1, &1), Error::NotOpen);

    let winners = t.full(2, 50, 1);
    let (root, _) = payout_tree(&t.env, 2, &[(winners[0].0.clone(), 45 * U)]);
    t.pool.settle(&2, &root);
    fails(t.pool.try_enter(&user, &2, &1), Error::NotOpen);
}

#[test]
fn requires_the_entrant_and_its_payment() {
    let t = T::new();
    t.create(1, 100, 10);
    let user = t.funded(10 * U);
    auth_fails(t.only(&t.stranger, "enter", (&user, 1u64, 1u32), || {
        t.pool.try_enter(&user, &1, &1)
    }));
    // the entrant's authorization covers the token pull inside the call
    t.pool.enter(&user, &1, &1);
    let auths = t.env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, user);
    assert_eq!(auths[0].1.sub_invocations.len(), 1);

    // without the money the call fails and nothing is recorded
    let broke = t.funded(9 * U);
    errs(t.pool.try_enter(&broke, &1, &1));
    assert_eq!(t.pool.entries_of(&1, &broke), 0);
    assert_eq!(t.tournament(1).entries, 1);
    assert_eq!(t.wallet(&broke), 9 * U);
}
