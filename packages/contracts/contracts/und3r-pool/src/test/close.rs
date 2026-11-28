//! `close`: the admin ends registration before the tournament is full, once
//! it holds the minimum (80% of the slots), and it runs with its entries.

use super::*;
use crate::{Closed, MIN_START_SHARE_BPS, SLOT_SIZES};

#[test]
fn the_minimum_is_80_percent_of_the_slots() {
    assert_eq!(MIN_START_SHARE_BPS, 8_000);
    let expected = [40, 80, 200, 400, 800, 1200, 2000, 4000, 8000];
    for (slots, min) in SLOT_SIZES.iter().zip(expected) {
        assert_eq!(min_entries_to_start(*slots), min, "{slots} slots");
    }
    // rounded up, should a size ever not divide evenly
    assert_eq!(min_entries_to_start(51), 41);
}

#[test]
fn the_admin_closes_registration_with_the_entries_taken() {
    let t = T::new();
    t.create(1, 50, 10);
    let entrants = t.entrants(1, 40);
    t.only(&t.admin, "close", (1u64,), || t.pool.close(&1));
    assert!(t.emitted(&Closed { id: 1, entries: 40 }));
    let closed = t.tournament(1);
    assert_eq!(closed.status, Status::Full);
    assert_eq!(closed.entries, 40);

    // no more entries
    let late = t.funded(10 * U);
    fails(t.pool.try_enter(&late, &1, &1), Error::NotOpen);

    // settles on 40 entries: 10% of 400 to the treasury, 360 to share
    let (a, b, c) = (&entrants[0], &entrants[1], &entrants[2]);
    let (root, payouts) = payout_tree(&t.env, 1, &[(a.clone(), 300 * U), (b.clone(), 60 * U)]);
    t.pool.settle(&1, &root);
    assert_eq!(t.wallet(&t.treasury), 40 * U);
    assert_eq!(t.tournament(1).prize_pool, 360 * U);
    for p in &payouts {
        t.pool.claim(&p.user, &1, &p.amount, &p.proof);
    }
    assert_eq!(t.wallet(a), 300 * U);
    assert_eq!(t.wallet(c), 0);
}

#[test]
fn a_tournament_short_of_the_minimum_cannot_be_closed() {
    let t = T::new();
    t.create(1, 50, 1);
    t.entrants(1, 39);
    fails(t.pool.try_close(&1), Error::BelowMinimum);
    assert_eq!(t.tournament(1).status, Status::Open);
    t.entrant(1, 1);
    t.pool.close(&1);
    assert_eq!(t.tournament(1).status, Status::Full);
}

#[test]
fn the_admin_closes_at_the_deadline_once_the_minimum_is_in() {
    let t = T::new();
    t.pool.create(&1, &50, &U, &(START + 600));
    t.entrants(1, 45);
    t.warp(601);
    // registration is over: no more entries, and nobody but the admin may cancel it
    let late = t.funded(U);
    fails(t.pool.try_enter(&late, &1, &1), Error::DeadlinePassed);
    auth_fails(t.unauthorized(|| t.pool.try_cancel(&1)));
    t.pool.close(&1);
    assert!(t.emitted(&Closed { id: 1, entries: 45 }));
    assert_eq!(t.tournament(1).status, Status::Full);
}

#[test]
fn only_the_admin_closes() {
    let t = T::new();
    t.create(1, 50, 1);
    t.entrants(1, 40);
    auth_fails(t.only(&t.stranger, "close", (1u64,), || t.pool.try_close(&1)));
    auth_fails(t.unauthorized(|| t.pool.try_close(&1)));
    assert_eq!(t.tournament(1).status, Status::Open);
}

#[test]
fn an_empty_tournament_cannot_be_closed() {
    let t = T::new();
    t.create(1, 50, 1);
    fails(t.pool.try_close(&1), Error::NoEntries);
}

#[test]
fn only_an_open_tournament_closes() {
    let t = T::new();
    t.full(1, 50, 1);
    fails(t.pool.try_close(&1), Error::NotOpen);
    t.create(2, 50, 1);
    t.entrants(2, 40);
    t.pool.cancel(&2);
    fails(t.pool.try_close(&2), Error::NotOpen);
    fails(t.pool.try_close(&9), Error::NotFound);
}
