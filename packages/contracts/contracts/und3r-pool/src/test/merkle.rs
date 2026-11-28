//! The payout tree's fixed vector. `test/merkle.test.ts` asserts the same
//! leaves and root from the TypeScript `buildPayoutTree`, which proves the two
//! implementations byte-identical.

use super::*;

pub const VECTOR_ID: u64 = 1_700_000_000_123;

/// (address, amount): four accounts and a contract, one amount above 2^64.
pub const VECTOR: [(&str, i128); 5] = [
    (
        "GC5TAWSJ6XX52FNQRRYILOMJ2KGMIVNDGQGS2GT5VP5HHXLGQPM5G26J",
        94_400_000,
    ),
    (
        "GBWF2SODBDEBAPNLEVUPABCT2JUIQSTKOA3KKEYOOMLDYWL5H2AD5V2I",
        53_100_000,
    ),
    (
        "GAG7WRRYUSIBGUM55WRNPWXGGEQ4YWQCWK7FK56B3CGSZYNABTD6K4HC",
        10_000_000,
    ),
    (
        "GDTLJJDGT3VZ23SCW47HNGLEK7BTOPKWQCRSQ4H7BTTZWCOXAUPBFJ2F",
        1,
    ),
    (
        "CAA6Y27MMN63DCGIRRKNE4SJTOI2TXRRBRKBA2W4CRHVYNMBE3FN7INL",
        (1 << 100) + 7,
    ),
];

pub const VECTOR_ROOT: &str = "13b2117ae7e045a35fb883a49bce267ec0fdc4c9c1769ae4fc29c82699e3dd93";

/// The leaves of `VECTOR`, in its order.
pub const VECTOR_LEAVES: [&str; 5] = [
    "1542a7cb3286493fa48f07004166dc3286476f7b9c28222cbee3a663a88db82d",
    "8b9b8d88524b98228d1ce8f01d2ec9e22b3cddeaccdc2a5f9a4d3e6dd509fc61",
    "f08c23314837b30b65cc66e73a8ec7d7e90bac283d4aa2925bbf425ba6c02137",
    "f4e41beb65b6273df976fa93d27894f1459802cb70365f4f1a1dbabd2414f0f3",
    "1626551822eac115659526fed91342af1511211e12f50537868fe41a3327ea9c",
];

fn hex(bytes: &BytesN<32>) -> std::string::String {
    bytes
        .to_array()
        .iter()
        .map(|b| std::format!("{b:02x}"))
        .collect()
}

fn vector(env: &Env) -> std::vec::Vec<(Address, i128)> {
    VECTOR
        .iter()
        .map(|(address, amount)| (Address::from_str(env, address), *amount))
        .collect()
}

#[test]
fn matches_the_fixed_vector() {
    let env = Env::default();
    let payouts = vector(&env);
    for ((user, amount), expected) in payouts.iter().zip(VECTOR_LEAVES) {
        assert_eq!(hex(&tree::leaf(&env, VECTOR_ID, user, *amount)), expected);
    }
    let (root, proofs) = payout_tree(&env, VECTOR_ID, &payouts);
    assert_eq!(hex(&root), VECTOR_ROOT);
    for p in &proofs {
        let leaf = tree::leaf(&env, VECTOR_ID, &p.user, p.amount);
        assert!(tree::verify(&env, &root, &leaf, &p.proof));
    }
    // the largest leaf is promoted at the odd level: its proof is one node
    assert_eq!(proofs[3].proof.len(), 1);
    assert_eq!(proofs[0].proof.len(), 3);
}

#[test]
fn parents_do_not_depend_on_the_order_of_the_pair() {
    let env = Env::default();
    let a = BytesN::from_array(&env, &[1; 32]);
    let b = BytesN::from_array(&env, &[2; 32]);
    assert_eq!(tree::parent(&env, &a, &b), tree::parent(&env, &b, &a));
    assert_ne!(tree::parent(&env, &a, &b), tree::parent(&env, &a, &a));
}

#[test]
fn every_proof_of_trees_of_every_size_verifies() {
    let env = Env::default();
    for size in 1..=33usize {
        let payouts: std::vec::Vec<(Address, i128)> = (0..size)
            .map(|i| (Address::generate(&env), (i as i128 + 1) * 1000))
            .collect();
        let (root, proofs) = payout_tree(&env, size as u64, &payouts);
        for p in &proofs {
            let leaf = tree::leaf(&env, size as u64, &p.user, p.amount);
            assert!(tree::verify(&env, &root, &leaf, &p.proof));
            let wrong = tree::leaf(&env, size as u64, &p.user, p.amount + 1);
            assert!(!tree::verify(&env, &root, &wrong, &p.proof));
        }
    }
}
