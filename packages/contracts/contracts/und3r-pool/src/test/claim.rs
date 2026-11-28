//! `claim`: Merkle proofs, one claim per account, the pool cap.

use super::*;
use crate::Claimed;

/// A settled 50-slot $1 tournament (prize pool 45) whose payouts are
/// `amounts`, paid to the first entrants. Answers the payouts with proofs.
fn settled(t: &T, id: u64, amounts: &[i128]) -> std::vec::Vec<Payout> {
    let entrants = t.full(id, 50, 1);
    let payouts: std::vec::Vec<(Address, i128)> = entrants
        .iter()
        .zip(amounts)
        .map(|((user, _), amount)| (user.clone(), *amount))
        .collect();
    let (root, proofs) = payout_tree(&t.env, id, &payouts);
    t.pool.settle(&id, &root);
    proofs
}

/// 25 payouts (half the field) that add up to the whole pool (45).
fn table() -> std::vec::Vec<i128> {
    let mut amounts = std::vec![
        94_400_000, 53_100_000, 35_400_000, 29_500_000, 23_600_000, 20_000_000, 20_000_000
    ];
    let total: i128 = amounts.iter().sum();
    let rest = 45 * U - total;
    for i in 0..18 {
        amounts.push(rest / 18 + if i == 0 { rest % 18 } else { 0 });
    }
    amounts
}

#[test]
fn pays_every_winner_its_proven_amount_up_to_the_whole_pool() {
    let t = T::new();
    let amounts = table();
    assert_eq!(amounts.iter().sum::<i128>(), 45 * U);
    let payouts = settled(&t, 1, &amounts);
    for p in &payouts {
        let before = t.wallet(&p.user);
        t.pool.claim(&p.user, &1, &p.amount, &p.proof);
        assert!(t.emitted(&Claimed {
            id: 1,
            user: p.user.clone(),
            amount: p.amount,
        }));
        assert_eq!(t.wallet(&p.user), before + p.amount);
        assert!(t.pool.is_claimed(&1, &p.user));
    }
    let done = t.tournament(1);
    assert_eq!(done.claimed, 45 * U);
    assert_eq!(done.prize_pool, 45 * U);
    assert_eq!(t.wallet(&t.id), 0);
    assert_eq!(t.wallet(&t.treasury), 5 * U);
}

#[test]
fn needs_no_authorization_and_pays_only_the_winner() {
    let t = T::new();
    let payouts = settled(&t, 1, &[45 * U]);
    let p = &payouts[0];
    let before = t.wallet(&p.user);
    t.unauthorized(|| t.pool.claim(&p.user, &1, &p.amount, &p.proof));
    assert_eq!(t.env.auths().len(), 0);
    assert_eq!(t.wallet(&p.user), before + 45 * U);
    assert_eq!(t.wallet(&t.stranger), 0);
}

#[test]
fn a_single_payout_is_its_own_root() {
    let t = T::new();
    let payouts = settled(&t, 3, &[45 * U]);
    assert_eq!(payouts[0].proof.len(), 0);
    assert_eq!(
        t.tournament(3).root,
        tree::leaf(&t.env, 3, &payouts[0].user, 45 * U)
    );
    t.pool
        .claim(&payouts[0].user, &3, &(45 * U), &payouts[0].proof);
}

#[test]
fn refuses_a_second_claim() {
    let t = T::new();
    let payouts = settled(&t, 1, &[30 * U, 10 * U, 5 * U]);
    let p = &payouts[1];
    t.pool.claim(&p.user, &1, &p.amount, &p.proof);
    fails(
        t.pool.try_claim(&p.user, &1, &p.amount, &p.proof),
        Error::AlreadyClaimed,
    );
    fails(
        t.pool.try_claim(&p.user, &1, &(30 * U), &payouts[0].proof),
        Error::AlreadyClaimed,
    );
    assert_eq!(t.tournament(1).claimed, 10 * U);
}

#[test]
fn refuses_a_proof_that_does_not_lead_to_the_root() {
    let t = T::new();
    let payouts = settled(&t, 1, &[20 * U, 10 * U, 8 * U, 5 * U, 2 * U]);
    let (a, b) = (&payouts[0], &payouts[1]);
    // another amount, another user, another winner's proof
    fails(
        t.pool.try_claim(&a.user, &1, &(a.amount + 1), &a.proof),
        Error::InvalidProof,
    );
    fails(
        t.pool.try_claim(&t.stranger, &1, &a.amount, &a.proof),
        Error::InvalidProof,
    );
    fails(
        t.pool.try_claim(&a.user, &1, &a.amount, &b.proof),
        Error::InvalidProof,
    );
    // a tampered, a shortened, a lengthened and an empty proof
    let mut tampered = a.proof.clone();
    let mut bytes = tampered.get(0).unwrap().to_array();
    bytes[31] ^= 1;
    tampered.set(0, BytesN::from_array(&t.env, &bytes));
    fails(
        t.pool.try_claim(&a.user, &1, &a.amount, &tampered),
        Error::InvalidProof,
    );
    let mut short = a.proof.clone();
    short.pop_back();
    fails(
        t.pool.try_claim(&a.user, &1, &a.amount, &short),
        Error::InvalidProof,
    );
    let mut long = a.proof.clone();
    long.push_back(BytesN::from_array(&t.env, &[9; 32]));
    fails(
        t.pool.try_claim(&a.user, &1, &a.amount, &long),
        Error::InvalidProof,
    );
    fails(
        t.pool.try_claim(&a.user, &1, &a.amount, &Vec::new(&t.env)),
        Error::InvalidProof,
    );
    // the same payout proven for another tournament
    let other = settled(&t, 2, &[20 * U]);
    fails(
        t.pool
            .try_claim(&other[0].user, &1, &(20 * U), &other[0].proof),
        Error::InvalidProof,
    );
    // nothing was paid, and the real claims still work
    assert_eq!(t.tournament(1).claimed, 0);
    t.pool.claim(&a.user, &1, &a.amount, &a.proof);
    t.pool.claim(&b.user, &1, &b.amount, &b.proof);
}

#[test]
fn refuses_an_amount_that_is_not_positive() {
    let t = T::new();
    let payouts = settled(&t, 1, &[45 * U]);
    let p = &payouts[0];
    fails(
        t.pool.try_claim(&p.user, &1, &0, &p.proof),
        Error::InvalidAmount,
    );
    fails(
        t.pool.try_claim(&p.user, &1, &-U, &p.proof),
        Error::InvalidAmount,
    );
}

#[test]
fn never_pays_more_than_the_prize_pool() {
    let t = T::new();
    // a root whose payouts add up to more than the pool (45)
    let payouts = settled(&t, 1, &[30 * U, 10 * U, 10 * U]);
    t.pool
        .claim(&payouts[0].user, &1, &(30 * U), &payouts[0].proof);
    t.pool
        .claim(&payouts[1].user, &1, &(10 * U), &payouts[1].proof);
    fails(
        t.pool
            .try_claim(&payouts[2].user, &1, &(10 * U), &payouts[2].proof),
        Error::PoolExceeded,
    );
    assert_eq!(t.tournament(1).claimed, 40 * U);
    assert_eq!(t.wallet(&t.id), 5 * U);
    assert!(!t.pool.is_claimed(&1, &payouts[2].user));
}

#[test]
fn only_pays_a_settled_tournament() {
    let t = T::new();
    let user = t.funded(0);
    let proof = Vec::new(&t.env);
    t.create(1, 50, 1);
    fails(t.pool.try_claim(&user, &1, &U, &proof), Error::NotSettled);
    t.fill(1);
    fails(t.pool.try_claim(&user, &1, &U, &proof), Error::NotSettled);
    t.pool.cancel(&1);
    fails(t.pool.try_claim(&user, &1, &U, &proof), Error::NotSettled);
}
