use soroban_sdk::contracterror;

/// Every way a call fails on purpose. A call fails with
/// `Error(Contract, #code)`; the codes are part of the interface.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// No tournament with that id.
    NotFound = 1,
    /// `create` with an id already used.
    AlreadyExists = 2,
    /// Slots outside 50, 100, 250, 500, 1000, 1500, 2500, 5000, 10000.
    InvalidSlots = 3,
    /// An entry fee other than 1, 10, 25, 50, 100, 250, 500 or 1000 whole tokens.
    InvalidFee = 4,
    /// A deadline that is neither 0 nor in the future.
    InvalidDeadline = 5,
    /// The tournament takes no entries (full, settled or cancelled).
    NotOpen = 6,
    /// The tournament's registration deadline passed.
    DeadlinePassed = 7,
    /// `enter` with a count of 0.
    InvalidCount = 8,
    /// More entries than the slots left.
    SlotsExceeded = 9,
    /// More entries than one account may hold (1% of the slots, at least one).
    UserCapExceeded = 10,
    /// `settle` before registration closed (every slot taken, or `close`).
    NotFull = 11,
    /// `claim` before the tournament is settled.
    NotSettled = 12,
    /// The account already claimed its payout.
    AlreadyClaimed = 13,
    /// The Merkle proof does not lead from (id, user, amount) to the root.
    InvalidProof = 14,
    /// The claim would pay out more than the prize pool.
    PoolExceeded = 15,
    /// `refund` of a tournament that is not cancelled.
    NotCancelled = 16,
    /// The account holds no entries in the tournament.
    NothingToRefund = 17,
    /// The account's entries were already refunded.
    AlreadyRefunded = 18,
    /// The tournament is settled or already cancelled.
    CannotCancel = 19,
    /// A claim of 0 or less.
    InvalidAmount = 20,
    /// `settle` with an all-zero root.
    InvalidRoot = 21,
    /// The token has more decimals than the pool supports (18).
    InvalidDecimals = 22,
    /// `close` of a tournament nobody entered (cancel it instead).
    NoEntries = 23,
    /// `close` of a tournament under 80% of its slots (cancel it instead).
    BelowMinimum = 24,
}
