//! Construction, `create` and the views of a fresh pool.

use super::*;
use crate::{Config, Created, ENTRY_FEES, SLOT_SIZES};

#[test]
fn stores_the_config_with_the_token_decimals() {
    let t = T::new();
    assert_eq!(
        t.pool.config(),
        Config {
            admin: t.admin.clone(),
            token: t.token.clone(),
            treasury: t.treasury.clone(),
            decimals: 7,
        }
    );
}

#[test]
fn creates_an_open_tournament_of_every_size_and_fee() {
    let t = T::new();
    let mut id = 0u64;
    for slots in SLOT_SIZES {
        for fee in ENTRY_FEES {
            id += 1;
            t.pool.create(&id, &slots, &(fee * U), &0);
            assert!(t.emitted(&Created {
                id,
                slots,
                entry_fee: fee * U,
                deadline: 0,
            }));
            assert_eq!(
                t.tournament(id),
                Tournament {
                    slots,
                    entry_fee: fee * U,
                    deadline: 0,
                    entries: 0,
                    status: Status::Open,
                    prize_pool: 0,
                    claimed: 0,
                    root: BytesN::from_array(&t.env, &[0; 32]),
                }
            );
        }
    }
    assert_eq!(id, 72);
}

#[test]
fn takes_a_future_deadline_and_refuses_one_that_is_not() {
    let t = T::new();
    t.pool.create(&1, &50, &U, &(START + 1));
    assert_eq!(t.tournament(1).deadline, START + 1);
    fails(
        t.pool.try_create(&2, &50, &U, &START),
        Error::InvalidDeadline,
    );
    fails(
        t.pool.try_create(&2, &50, &U, &(START - 1)),
        Error::InvalidDeadline,
    );
    fails(t.pool.try_create(&2, &50, &U, &1), Error::InvalidDeadline);
}

#[test]
fn refuses_a_used_id() {
    let t = T::new();
    t.create(7, 50, 1);
    fails(
        t.pool.try_create(&7, &100, &(10 * U), &0),
        Error::AlreadyExists,
    );
}

#[test]
fn refuses_other_sizes() {
    let t = T::new();
    for slots in [0u32, 1, 49, 51, 99, 200, 2000, 9999, 10001, 20000, u32::MAX] {
        fails(t.pool.try_create(&1, &slots, &U, &0), Error::InvalidSlots);
    }
}

#[test]
fn refuses_other_fees() {
    let t = T::new();
    for fee in [
        0,
        -U,
        1,
        10,
        U - 1,
        U + 1,
        2 * U,
        5 * U,
        999 * U,
        1001 * U,
        10_000 * U,
        i128::MAX,
        i128::MIN,
    ] {
        fails(t.pool.try_create(&1, &50, &fee, &0), Error::InvalidFee);
    }
}

#[test]
fn scales_the_fees_by_the_token_decimals() {
    let t = T::new();
    let six = t.env.register(TestToken, (6u32,));
    let pool = t.env.register(Pool, (&t.admin, &six, &t.treasury));
    let pool = PoolClient::new(&t.env, &pool);
    assert_eq!(pool.config().decimals, 6);
    pool.create(&1, &50, &1_000_000, &0);
    pool.create(&2, &50, &1_000_000_000, &0);
    fails(pool.try_create(&3, &50, &2_000_000, &0), Error::InvalidFee);
    fails(pool.try_create(&3, &50, &1, &0), Error::InvalidFee);

    let zero = t.env.register(TestToken, (0u32,));
    let pool = t.env.register(Pool, (&t.admin, &zero, &t.treasury));
    let pool = PoolClient::new(&t.env, &pool);
    pool.create(&1, &50, &25, &0);
    fails(pool.try_create(&2, &50, &2, &0), Error::InvalidFee);
}

#[test]
#[should_panic(expected = "Error(Contract, #22)")]
fn refuses_a_token_with_too_many_decimals() {
    let t = T::new();
    let token = t.env.register(TestToken, (19u32,));
    t.env.register(Pool, (&t.admin, &token, &t.treasury));
}

#[test]
fn requires_the_admin() {
    let t = T::new();
    auth_fails(t.only(&t.stranger, "create", (1u64, 50u32, U, 0u64), || {
        t.pool.try_create(&1, &50, &U, &0)
    }));
    t.only(&t.admin, "create", (1u64, 50u32, U, 0u64), || {
        t.pool.create(&1, &50, &U, &0)
    });
    assert_eq!(t.tournament(1).status, Status::Open);
}

#[test]
fn answers_not_found_for_an_unknown_tournament() {
    let t = T::new();
    let user = t.funded(U);
    fails(t.pool.try_tournament(&9), Error::NotFound);
    fails(t.pool.try_enter(&user, &9, &1), Error::NotFound);
    fails(
        t.pool.try_settle(&9, &BytesN::from_array(&t.env, &[1; 32])),
        Error::NotFound,
    );
    fails(
        t.pool.try_claim(&user, &9, &U, &Vec::new(&t.env)),
        Error::NotFound,
    );
    fails(t.pool.try_cancel(&9), Error::NotFound);
    fails(t.pool.try_refund(&user, &9), Error::NotFound);
    assert_eq!(t.pool.entries_of(&9, &user), 0);
    assert!(!t.pool.is_claimed(&9, &user));
    assert!(!t.pool.is_refunded(&9, &user));
}
