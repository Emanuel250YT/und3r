//! `settle`: the 10% platform fee, the prize pool and the root.

use super::*;
use crate::{platform_fee, Settled, ENTRY_FEES, SLOT_SIZES};

fn root(t: &T, byte: u8) -> BytesN<32> {
    BytesN::from_array(&t.env, &[byte; 32])
}

#[test]
fn pays_ten_percent_to_the_treasury_and_keeps_the_rest_as_the_pool() {
    // (slots, fee in whole tokens, platform fee, prize pool)
    let cases = [
        (50u32, 1i128, 5 * U, 45 * U),
        (100, 10, 100 * U, 900 * U),
        (250, 25, 625 * U, 5_625 * U),
        (500, 1000, 50_000 * U, 450_000 * U),
        (1500, 1, 150 * U, 1_350 * U),
    ];
    let t = T::new();
    let mut treasury = 0;
    let mut held = 0;
    for (id, (slots, fee, platform, pool)) in cases.into_iter().enumerate() {
        let id = id as u64;
        t.full(id, slots, fee);
        assert_eq!(t.wallet(&t.id), held + i128::from(slots) * fee * U);
        t.pool.settle(&id, &root(&t, 7));
        assert!(t.emitted(&Settled {
            id,
            root: root(&t, 7),
            prize_pool: pool,
            fee: platform,
        }));
        treasury += platform;
        assert_eq!(t.wallet(&t.treasury), treasury);
        held += pool;
        assert_eq!(t.wallet(&t.id), held);
        let settled = t.tournament(id);
        assert_eq!(settled.status, Status::Settled);
        assert_eq!(settled.prize_pool, pool);
        assert_eq!(settled.claimed, 0);
        assert_eq!(settled.root, root(&t, 7));
    }
}

#[test]
fn the_fee_is_exactly_a_tenth_of_every_possible_gross() {
    for slots in SLOT_SIZES {
        for fee in ENTRY_FEES {
            let gross = i128::from(slots) * fee * U;
            assert_eq!(platform_fee(gross) * 10, gross, "{slots} x {fee}");
        }
    }
    assert_eq!(platform_fee(19), 1);
}

#[test]
fn settles_the_biggest_tournament() {
    let t = T::new();
    let entrants = t.full(1, 10_000, 1000);
    assert_eq!(entrants.len(), 100);
    assert_eq!(t.wallet(&t.id), 10_000_000 * U);
    t.pool.settle(&1, &root(&t, 1));
    assert_eq!(t.wallet(&t.treasury), 1_000_000 * U);
    assert_eq!(t.tournament(1).prize_pool, 9_000_000 * U);
}

#[test]
fn only_settles_a_full_tournament() {
    let t = T::new();
    t.create(1, 50, 1);
    fails(t.pool.try_settle(&1, &root(&t, 1)), Error::NotFull);
    t.entrant(1, 1);
    fails(t.pool.try_settle(&1, &root(&t, 1)), Error::NotFull);
    t.fill(1);
    t.pool.settle(&1, &root(&t, 1));
    fails(t.pool.try_settle(&1, &root(&t, 2)), Error::NotFull);
    assert_eq!(t.tournament(1).root, root(&t, 1));
    assert_eq!(t.wallet(&t.treasury), 5 * U);

    t.full(2, 50, 1);
    t.pool.cancel(&2);
    fails(t.pool.try_settle(&2, &root(&t, 1)), Error::NotFull);
}

#[test]
fn refuses_an_empty_root() {
    let t = T::new();
    t.full(1, 50, 1);
    fails(t.pool.try_settle(&1, &root(&t, 0)), Error::InvalidRoot);
    assert_eq!(t.tournament(1).status, Status::Full);
}

#[test]
fn requires_the_admin() {
    let t = T::new();
    t.full(1, 50, 1);
    auth_fails(t.only(&t.stranger, "settle", (1u64, root(&t, 1)), || {
        t.pool.try_settle(&1, &root(&t, 1))
    }));
    t.only(&t.admin, "settle", (1u64, root(&t, 1)), || {
        t.pool.settle(&1, &root(&t, 1))
    });
    assert_eq!(t.tournament(1).status, Status::Settled);
}
