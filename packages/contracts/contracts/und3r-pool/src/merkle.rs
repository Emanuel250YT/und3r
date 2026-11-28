//! The payout tree. The settlement publishes the Merkle root of every
//! winner's payout and each winner claims with its proof.
//!
//! - leaf = sha256(id as 8 bytes big-endian ‖ the XDR of the `ScVal` address
//!   of the user ‖ amount as 16 bytes big-endian two's complement);
//! - parent = sha256(min(a, b) ‖ max(a, b)), comparing the 32 bytes
//!   lexicographically, so a proof needs no left/right bits.
//!
//! The tree is built off-chain (`buildPayoutTree` in the package's
//! TypeScript, which must stay byte-identical to this module): leaves sorted
//! by hash, the last node of an odd level promoted unchanged, a single leaf
//! being its own root.

use soroban_sdk::{xdr::ToXdr, Address, Bytes, BytesN, Env, Vec};

/// The leaf of `user`'s payout of `amount` in tournament `id`.
pub fn leaf(env: &Env, id: u64, user: &Address, amount: i128) -> BytesN<32> {
    let mut data = Bytes::from_array(env, &id.to_be_bytes());
    data.append(&user.clone().to_xdr(env));
    data.extend_from_array(&amount.to_be_bytes());
    env.crypto().sha256(&data).to_bytes()
}

/// The parent of two nodes: the hash of the smaller one followed by the larger one.
pub fn parent(env: &Env, a: &BytesN<32>, b: &BytesN<32>) -> BytesN<32> {
    let (a, b) = (a.to_array(), b.to_array());
    let (low, high) = if a <= b { (a, b) } else { (b, a) };
    let mut data = Bytes::from_array(env, &low);
    data.extend_from_array(&high);
    env.crypto().sha256(&data).to_bytes()
}

/// Whether `proof` leads from `leaf` to `root`. A proof item that is not 32
/// bytes makes it invalid.
pub fn verify(env: &Env, root: &BytesN<32>, leaf: &BytesN<32>, proof: &Vec<BytesN<32>>) -> bool {
    let mut node = leaf.clone();
    for sibling in proof.try_iter() {
        match sibling {
            Ok(sibling) => node = parent(env, &node, &sibling),
            Err(_) => return false,
        }
    }
    node == *root
}
