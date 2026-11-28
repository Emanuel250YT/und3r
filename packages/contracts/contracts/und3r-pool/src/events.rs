//! The pool's events. The first topic is the struct name in snake_case, the
//! `#[topic]` fields follow, and the rest is a data map.

use soroban_sdk::{contractevent, Address, BytesN};

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Created {
    #[topic]
    pub id: u64,
    pub slots: u32,
    pub entry_fee: i128,
    pub deadline: u64,
}

/// `user` bought `count` entries; `entries` is the tournament's total after it.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Entered {
    #[topic]
    pub id: u64,
    #[topic]
    pub user: Address,
    pub count: u32,
    pub entries: u32,
}

/// Every slot is taken.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Filled {
    #[topic]
    pub id: u64,
    pub entries: u32,
}

/// `fee` went to the treasury; `prize_pool` is claimable against `root`.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Settled {
    #[topic]
    pub id: u64,
    pub root: BytesN<32>,
    pub prize_pool: i128,
    pub fee: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Claimed {
    #[topic]
    pub id: u64,
    #[topic]
    pub user: Address,
    pub amount: i128,
}

/// The admin closed registration early: the tournament runs with `entries`.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Closed {
    #[topic]
    pub id: u64,
    pub entries: u32,
}

/// `expired` when a deadline passed short of the minimum (not the admin) allowed it.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Cancelled {
    #[topic]
    pub id: u64,
    pub entries: u32,
    pub expired: bool,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Refunded {
    #[topic]
    pub id: u64,
    #[topic]
    pub user: Address,
    pub entries: u32,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AdminSet {
    pub admin: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TreasurySet {
    pub treasury: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Upgraded {
    pub wasm_hash: BytesN<32>,
}
