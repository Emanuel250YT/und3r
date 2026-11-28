//! `cancel` (the admin, or anyone past the deadline) and `refund`.

use super::*;
use crate::{Cancelled, Refunded};

#[test]
fn the_admin_cancels_an_open_or_full_tournament() {
    let t = T::new();
    t.create(1, 50, 1);
    t.entrant(1, 1);
    t.pool.cancel(&1);
    assert!(t.emitted(&Cancelled {
        id: 1,
        entries: 1,
        expired: false,
    }));
    assert_eq!(t.tournament(1).status, Status::Cancelled);

    t.full(2, 50, 10);
    t.pool.cancel(&2);
    assert!(t.emitted(&Cancelled {
        id: 2,
        entries: 50,
        expired: false,
    }));
    assert_eq!(t.tournament(2).status, Status::Cancelled);
}

#[test]
fn only_the_admin_cancels_before_the_deadline() {
    let t = T::new();
    t.pool.create(&1, &50, &U, &(START + 600));
    t.create(2, 50, 1);
    for id in [1u64, 2] {
        auth_fails(t.only(&t.stranger, "cancel", (id,), || t.pool.try_cancel(&id)));
        auth_fails(t.unauthorized(|| t.pool.try_cancel(&id)));
    }
    t.only(&t.admin, "cancel", (1u64,), || t.pool.cancel(&1));
    assert_eq!(t.tournament(1).status, Status::Cancelled);
}

#[test]
fn anyone_cancels_an_open_tournament_past_its_deadline() {
    let t = T::new();
    t.pool.create(&1, &100, &(10 * U), &(START + 600));
    t.entrant(1, 1);
    t.warp(599);
    auth_fails(t.unauthorized(|| t.pool.try_cancel(&1)));
    t.warp(1);
    t.unauthorized(|| t.pool.cancel(&1));
    assert_eq!(t.env.auths().len(), 0);
    assert!(t.emitted(&Cancelled {
        id: 1,
        entries: 1,
        expired: true,
    }));
    assert_eq!(t.tournament(1).status, Status::Cancelled);
}

#[test]
fn past_its_deadline_one_short_of_the_minimum_anyone_cancels() {
    let t = T::new();
    t.pool.create(&1, &50, &U, &(START + 600));
    let entrants = t.entrants(1, 39);
    t.warp(600);
    t.unauthorized(|| t.pool.cancel(&1));
    assert!(t.emitted(&Cancelled {
        id: 1,
        entries: 39,
        expired: true,
    }));
    // every entrant gets the fee back
    t.unauthorized(|| t.pool.refund(&entrants[0], &1));
    assert_eq!(t.wallet(&entrants[0]), U);
}

#[test]
fn past_its_deadline_with_the_minimum_only_the_admin_cancels() {
    let t = T::new();
    t.pool.create(&1, &50, &U, &(START + 600));
    t.entrants(1, 40);
    t.warp(601);
    auth_fails(t.unauthorized(|| t.pool.try_cancel(&1)));
    assert_eq!(t.tournament(1).status, Status::Open);
    t.only(&t.admin, "cancel", (1u64,), || t.pool.cancel(&1));
    assert!(t.emitted(&Cancelled {
        id: 1,
        entries: 40,
        expired: false,
    }));
}

#[test]
fn a_full_tournament_past_its_deadline_still_needs_the_admin() {
    let t = T::new();
    t.pool.create(&1, &50, &U, &(START + 600));
    t.fill(1);
    t.warp(601);
    auth_fails(t.unauthorized(|| t.pool.try_cancel(&1)));
    t.pool.cancel(&1);
    assert_eq!(t.tournament(1).status, Status::Cancelled);
}

#[test]
fn never_cancels_a_settled_or_cancelled_tournament() {
    let t = T::new();
    t.full(1, 50, 1);
    t.pool.settle(&1, &BytesN::from_array(&t.env, &[1; 32]));
    fails(t.pool.try_cancel(&1), Error::CannotCancel);
    t.create(2, 50, 1);
    t.pool.cancel(&2);
    fails(t.pool.try_cancel(&2), Error::CannotCancel);
}

#[test]
fn refunds_every_entry_of_a_cancelled_tournament_once() {
    let t = T::new();
    t.create(1, 1000, 25);
    let a = t.entrant(1, 10);
    let b = t.entrant(1, 1);
    let c = t.entrant(1, 3);
    assert_eq!(t.wallet(&t.id), 14 * 25 * U);
    t.pool.cancel(&1);

    t.pool.refund(&a, &1);
    assert!(t.emitted(&Refunded {
        id: 1,
        user: a.clone(),
        entries: 10,
        amount: 250 * U,
    }));
    assert_eq!(t.wallet(&a), 250 * U);
    assert!(t.pool.is_refunded(&1, &a));
    fails(t.pool.try_refund(&a, &1), Error::AlreadyRefunded);
    assert_eq!(t.pool.entries_of(&1, &a), 10);

    // anyone may trigger a refund; the money goes to the entrant
    t.unauthorized(|| t.pool.refund(&b, &1));
    assert_eq!(t.env.auths().len(), 0);
    assert_eq!(t.wallet(&b), 25 * U);
    t.pool.refund(&c, &1);
    assert_eq!(t.wallet(&c), 75 * U);
    assert_eq!(t.wallet(&t.id), 0);

    fails(t.pool.try_refund(&t.stranger, &1), Error::NothingToRefund);
    assert!(!t.pool.is_refunded(&1, &t.stranger));
}

#[test]
fn refunds_a_full_tournament_the_admin_cancelled() {
    let t = T::new();
    let entrants = t.full(1, 100, 100);
    t.pool.cancel(&1);
    for (user, count) in &entrants {
        t.pool.refund(user, &1);
        assert_eq!(t.wallet(user), i128::from(*count) * 100 * U);
    }
    assert_eq!(t.wallet(&t.id), 0);
    assert_eq!(t.wallet(&t.treasury), 0);
}

#[test]
fn only_refunds_a_cancelled_tournament() {
    let t = T::new();
    t.create(1, 50, 1);
    let user = t.entrant(1, 1);
    fails(t.pool.try_refund(&user, &1), Error::NotCancelled);
    t.fill(1);
    fails(t.pool.try_refund(&user, &1), Error::NotCancelled);
    t.pool.settle(&1, &BytesN::from_array(&t.env, &[1; 32]));
    fails(t.pool.try_refund(&user, &1), Error::NotCancelled);
}
