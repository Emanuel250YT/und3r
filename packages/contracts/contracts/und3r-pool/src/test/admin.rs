//! `set_admin`, `set_treasury`, `upgrade`.

use super::*;
use crate::{AdminSet, TreasurySet};

#[test]
fn hands_the_admin_role_over() {
    let t = T::new();
    let next = Address::generate(&t.env);
    auth_fails(t.only(&t.stranger, "set_admin", (&next,), || {
        t.pool.try_set_admin(&next)
    }));
    t.only(&t.admin, "set_admin", (&next,), || t.pool.set_admin(&next));
    assert!(t.emitted(&AdminSet {
        admin: next.clone()
    }));
    assert_eq!(t.pool.config().admin, next);

    // the old admin can no longer create, the new one can
    auth_fails(t.only(&t.admin, "create", (1u64, 50u32, U, 0u64), || {
        t.pool.try_create(&1, &50, &U, &0)
    }));
    t.only(&next, "create", (1u64, 50u32, U, 0u64), || {
        t.pool.create(&1, &50, &U, &0)
    });
}

#[test]
fn sends_later_fees_to_a_new_treasury() {
    let t = T::new();
    let treasury = Address::generate(&t.env);
    auth_fails(t.only(&t.stranger, "set_treasury", (&treasury,), || {
        t.pool.try_set_treasury(&treasury)
    }));
    t.full(1, 50, 1);
    t.only(&t.admin, "set_treasury", (&treasury,), || {
        t.pool.set_treasury(&treasury)
    });
    assert!(t.emitted(&TreasurySet {
        treasury: treasury.clone()
    }));
    assert_eq!(t.pool.config().treasury, treasury);
    t.pool.settle(&1, &BytesN::from_array(&t.env, &[1; 32]));
    assert_eq!(t.wallet(&treasury), 5 * U);
    assert_eq!(t.wallet(&t.treasury), 0);
}

#[test]
fn only_the_admin_upgrades_and_only_to_uploaded_code() {
    let t = T::new();
    let hash = BytesN::from_array(&t.env, &[3; 32]);
    auth_fails(t.only(&t.stranger, "upgrade", (&hash,), || {
        t.pool.try_upgrade(&hash)
    }));
    // the admin passes the auth check; the host refuses a hash with no code
    errs(t.only(&t.admin, "upgrade", (&hash,), || t.pool.try_upgrade(&hash)));
}
