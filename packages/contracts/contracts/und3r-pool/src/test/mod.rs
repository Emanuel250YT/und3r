//! The pool's tests, one module per area. Tokens are a real Stellar Asset
//! Contract (`register_stellar_asset_contract_v2`), except where a test needs
//! a token the SAC cannot be (other decimals): that one is `TestToken`.

extern crate std;

mod admin;
mod cancel;
mod claim;
mod close;
mod create;
mod enter;
mod merkle;
mod settle;
mod ttl;

use core::fmt::Debug;

use soroban_sdk::{
    contract, contractimpl,
    testutils::{Address as _, EnvTestConfig, Events as _, Ledger as _, MockAuth, MockAuthInvoke},
    token::{StellarAssetClient, TokenClient},
    xdr::{ScErrorCode, ScErrorType},
    Address, BytesN, Env, Error as HostError, Event, IntoVal, InvokeError, Val, Vec,
};

use crate::{
    max_entries_per_user, merkle as tree, min_entries_to_start, Error, Pool, PoolClient, Status,
    Tournament,
};

/// One token: 7 decimals, like USDC on Stellar.
pub const U: i128 = 10_000_000;

/// The ledger time every test starts at.
pub const START: u64 = 1_800_000_000;

pub struct T {
    pub env: Env,
    pub pool: PoolClient<'static>,
    /// The pool's address.
    pub id: Address,
    pub token: Address,
    pub tok: TokenClient<'static>,
    pub sac: StellarAssetClient<'static>,
    pub admin: Address,
    pub treasury: Address,
    pub stranger: Address,
}

impl T {
    /// A pool over a 7-decimal SAC, every auth mocked.
    pub fn new() -> T {
        let env = Env::new_with_config(EnvTestConfig {
            capture_snapshot_at_drop: false,
        });
        env.mock_all_auths();
        env.ledger().set_timestamp(START);
        env.cost_estimate().budget().reset_unlimited();

        let admin = Address::generate(&env);
        let treasury = Address::generate(&env);
        let stranger = Address::generate(&env);
        let issuer = Address::generate(&env);
        let token = env.register_stellar_asset_contract_v2(issuer).address();
        let id = env.register(Pool, (&admin, &token, &treasury));
        T {
            pool: PoolClient::new(&env, &id),
            tok: TokenClient::new(&env, &token),
            sac: StellarAssetClient::new(&env, &token),
            id,
            token,
            admin,
            treasury,
            stranger,
            env,
        }
    }

    /// A new account holding `amount`.
    pub fn funded(&self, amount: i128) -> Address {
        let user = Address::generate(&self.env);
        if amount > 0 {
            self.sac.mint(&user, &amount);
        }
        user
    }

    /// The token balance of `who`.
    pub fn wallet(&self, who: &Address) -> i128 {
        self.tok.balance(who)
    }

    pub fn tournament(&self, id: u64) -> Tournament {
        self.pool.tournament(&id)
    }

    /// Creates tournament `id`: `slots` slots, `fee` whole tokens per entry, no deadline.
    pub fn create(&self, id: u64, slots: u32, fee: i128) {
        self.pool.create(&id, &slots, &(fee * U), &0);
    }

    /// A funded account that enters tournament `id` with `count` entries.
    pub fn entrant(&self, id: u64, count: u32) -> Address {
        let fee = self.tournament(id).entry_fee;
        let user = self.funded(fee * i128::from(count));
        self.pool.enter(&user, &id, &count);
        user
    }

    /// `n` accounts, one entry each, in tournament `id`. Answers the accounts.
    pub fn entrants(&self, id: u64, n: u32) -> std::vec::Vec<Address> {
        (0..n).map(|_| self.entrant(id, 1)).collect()
    }

    /// Takes every slot left in tournament `id`, each account buying as many
    /// entries as it may. Answers the accounts with their entries.
    pub fn fill(&self, id: u64) -> std::vec::Vec<(Address, u32)> {
        let t = self.tournament(id);
        let cap = max_entries_per_user(t.slots);
        let mut left = t.slots - t.entries;
        let mut out = std::vec::Vec::new();
        while left > 0 {
            let count = cap.min(left);
            out.push((self.entrant(id, count), count));
            left -= count;
        }
        out
    }

    /// Creates and fills tournament `id`.
    pub fn full(&self, id: u64, slots: u32, fee: i128) -> std::vec::Vec<(Address, u32)> {
        self.create(id, slots, fee);
        let entrants = self.fill(id);
        assert_eq!(self.tournament(id).status, Status::Full);
        entrants
    }

    pub fn now(&self) -> u64 {
        self.env.ledger().timestamp()
    }

    pub fn warp(&self, seconds: u64) {
        self.env.ledger().set_timestamp(self.now() + seconds);
    }

    /// Runs `f` with only `who`'s authorization of `fn_name(args)` on the pool.
    pub fn only<R>(
        &self,
        who: &Address,
        fn_name: &str,
        args: impl IntoVal<Env, Vec<Val>>,
        f: impl FnOnce() -> R,
    ) -> R {
        let invoke = MockAuthInvoke {
            contract: &self.id,
            fn_name,
            args: args.into_val(&self.env),
            sub_invokes: &[],
        };
        self.env.mock_auths(&[MockAuth {
            address: who,
            invoke: &invoke,
        }]);
        let result = f();
        self.env.mock_all_auths();
        result
    }

    /// Runs `f` with no authorization at all.
    pub fn unauthorized<R>(&self, f: impl FnOnce() -> R) -> R {
        self.env.mock_auths(&[]);
        let result = f();
        self.env.mock_all_auths();
        result
    }

    /// Whether the last call published `event` from the pool.
    pub fn emitted(&self, event: &impl Event) -> bool {
        let expected = event.to_xdr(&self.env, &self.id);
        self.env
            .events()
            .all()
            .filter_by_contract(&self.id)
            .events()
            .contains(&expected)
    }
}

/// A token with any number of decimals (the SAC always has 7).
#[contract]
pub struct TestToken;

#[contractimpl]
impl TestToken {
    pub fn __constructor(env: Env, decimals: u32) {
        env.storage().instance().set(&0u32, &decimals);
    }

    pub fn decimals(env: Env) -> u32 {
        env.storage().instance().get(&0u32).unwrap()
    }
}

/// One winner's payout and its proof.
pub struct Payout {
    pub user: Address,
    pub amount: i128,
    pub proof: Vec<BytesN<32>>,
}

/// The payout tree (the same algorithm as the package's `buildPayoutTree`):
/// its root and every payout with its proof, in the order given.
pub fn payout_tree(
    env: &Env,
    id: u64,
    payouts: &[(Address, i128)],
) -> (BytesN<32>, std::vec::Vec<Payout>) {
    let mut leaves: std::vec::Vec<(usize, BytesN<32>)> = payouts
        .iter()
        .enumerate()
        .map(|(i, (user, amount))| (i, tree::leaf(env, id, user, *amount)))
        .collect();
    leaves.sort_by_key(|(_, leaf)| leaf.to_array());
    let mut levels = std::vec![leaves
        .iter()
        .map(|(_, l)| l.clone())
        .collect::<std::vec::Vec<_>>()];
    while levels.last().unwrap().len() > 1 {
        let level = levels.last().unwrap();
        let next = level
            .chunks(2)
            .map(|pair| match pair {
                [a, b] => tree::parent(env, a, b),
                [a] => a.clone(),
                _ => unreachable!(),
            })
            .collect();
        levels.push(next);
    }
    let root = levels.last().unwrap()[0].clone();
    let mut out: std::vec::Vec<Option<Payout>> = payouts.iter().map(|_| None).collect();
    for (position, (index, _)) in leaves.iter().enumerate() {
        let mut proof = Vec::new(env);
        let mut at = position;
        for level in &levels[..levels.len() - 1] {
            if let Some(sibling) = level.get(at ^ 1) {
                proof.push_back(sibling.clone());
            }
            at /= 2;
        }
        let (user, amount) = &payouts[*index];
        out[*index] = Some(Payout {
            user: user.clone(),
            amount: *amount,
            proof,
        });
    }
    (root, out.into_iter().map(Option::unwrap).collect())
}

/// The call failed with the contract error `error`.
#[track_caller]
pub fn fails<V: Debug, C: Debug>(
    result: Result<Result<V, C>, Result<HostError, InvokeError>>,
    error: Error,
) {
    match result {
        Err(Ok(got)) => assert_eq!(got, HostError::from(error), "expected {error:?}"),
        other => panic!("expected {error:?}, got {other:?}"),
    }
}

/// The call failed in the host's auth check (a missing authorization). The
/// host reports a failed `require_auth` to a test's `try_` call as
/// `Error(Context, InvalidAction)` (on-chain it reads `Error(Auth, InvalidAction)`).
#[track_caller]
pub fn auth_fails<V: Debug, C: Debug>(
    result: Result<Result<V, C>, Result<HostError, InvokeError>>,
) {
    let failed_auth = [
        HostError::from_type_and_code(ScErrorType::Auth, ScErrorCode::InvalidAction),
        HostError::from_type_and_code(ScErrorType::Context, ScErrorCode::InvalidAction),
    ];
    match result {
        Err(Ok(got)) if failed_auth.contains(&got) => {}
        other => panic!("expected an auth failure, got {other:?}"),
    }
}

/// The call failed, for any reason.
#[track_caller]
pub fn errs<V: Debug, C: Debug>(result: Result<Result<V, C>, Result<HostError, InvokeError>>) {
    assert!(result.is_err(), "expected a failure, got {result:?}");
}
