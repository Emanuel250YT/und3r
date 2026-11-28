use soroban_sdk::{contracttype, Address, BytesN};

/// Where a tournament's pool stands. Stored and returned as its `u32` value.
#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Status {
    /// Taking entries.
    Open = 0,
    /// Every slot is taken; waiting for the results (`settle`).
    Full = 1,
    /// The platform fee was paid and the payout root is set: winners claim.
    Settled = 2,
    /// Every entry may be refunded.
    Cancelled = 3,
}

/// One tournament's pool. Amounts are in the token's base units (stroops).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Tournament {
    /// How many entries it holds.
    pub slots: u32,
    /// What one entry costs.
    pub entry_fee: i128,
    /// Unix seconds after which it takes no entries and anyone may cancel it while open; 0 = none.
    pub deadline: u64,
    /// Entries bought so far.
    pub entries: u32,
    pub status: Status,
    /// 0 until settled; then the gross minus the platform fee.
    pub prize_pool: i128,
    /// Paid out by `claim` so far.
    pub claimed: i128,
    /// The Merkle root of the payouts; all zeros until settled.
    pub root: BytesN<32>,
}

/// The pool's configuration.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    /// Creates and settles tournaments, cancels them, sets the admin and the treasury, upgrades.
    pub admin: Address,
    /// The Stellar Asset Contract every entry is paid in (USDC).
    pub token: Address,
    /// Receives the platform fee.
    pub treasury: Address,
    /// The token's decimals, read once at construction.
    pub decimals: u32,
}

/// Storage keys. Instance storage: `Config`. Persistent storage: everything else.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Config,
    /// Tournament, by id.
    Tournament(u64),
    /// u32, the entries an account holds in a tournament; absent = 0.
    Entries(u64, Address),
    /// bool, present when the account claimed its payout of a tournament.
    Claimed(u64, Address),
    /// bool, present when the account's entries of a cancelled tournament were refunded.
    Refunded(u64, Address),
}
