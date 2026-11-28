import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { buildPayoutTree, payoutLeaf, payoutParent, verifyPayoutProof } from '@/index';

/**
 * The fixed vector of contracts/und3r-pool/src/test/merkle.rs: the Rust test
 * asserts the same leaves and root, which proves the two implementations
 * byte-identical.
 */
const VECTOR_ID = 1_700_000_000_123n;
const VECTOR = [
  { user: 'GC5TAWSJ6XX52FNQRRYILOMJ2KGMIVNDGQGS2GT5VP5HHXLGQPM5G26J', amount: 94_400_000n },
  { user: 'GBWF2SODBDEBAPNLEVUPABCT2JUIQSTKOA3KKEYOOMLDYWL5H2AD5V2I', amount: 53_100_000n },
  { user: 'GAG7WRRYUSIBGUM55WRNPWXGGEQ4YWQCWK7FK56B3CGSZYNABTD6K4HC', amount: 10_000_000n },
  { user: 'GDTLJJDGT3VZ23SCW47HNGLEK7BTOPKWQCRSQ4H7BTTZWCOXAUPBFJ2F', amount: 1n },
  { user: 'CAA6Y27MMN63DCGIRRKNE4SJTOI2TXRRBRKBA2W4CRHVYNMBE3FN7INL', amount: (1n << 100n) + 7n },
];
const VECTOR_ROOT = '13b2117ae7e045a35fb883a49bce267ec0fdc4c9c1769ae4fc29c82699e3dd93';
const VECTOR_LEAVES = [
  '1542a7cb3286493fa48f07004166dc3286476f7b9c28222cbee3a663a88db82d',
  '8b9b8d88524b98228d1ce8f01d2ec9e22b3cddeaccdc2a5f9a4d3e6dd509fc61',
  'f08c23314837b30b65cc66e73a8ec7d7e90bac283d4aa2925bbf425ba6c02137',
  'f4e41beb65b6273df976fa93d27894f1459802cb70365f4f1a1dbabd2414f0f3',
  '1626551822eac115659526fed91342af1511211e12f50537868fe41a3327ea9c',
];

/** A deterministic pseudo-random generator, so a failure reproduces. */
function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) >>> 0;
    return state / 2 ** 32;
  };
}

function randomPayouts(count: number, next: () => number) {
  return Array.from({ length: count }, (_, i) => ({
    user:
      i % 7 === 3
        ? StrKey.encodeContract(Buffer.from(Array.from({ length: 32 }, () => (next() * 256) | 0)))
        : Keypair.fromRawEd25519Seed(
            Buffer.from(Array.from({ length: 32 }, () => (next() * 256) | 0)),
          ).publicKey(),
    amount: BigInt(Math.floor(next() * 1e12)) + 1n,
  }));
}

describe('the payout tree', () => {
  it('matches the fixed vector the contract asserts', () => {
    VECTOR.forEach(({ user, amount }, i) => {
      expect(payoutLeaf(VECTOR_ID, user, amount).toString('hex')).toBe(VECTOR_LEAVES[i]);
    });
    const tree = buildPayoutTree(VECTOR_ID, VECTOR);
    expect(tree.root.toString('hex')).toBe(VECTOR_ROOT);
    VECTOR.forEach(({ user }, i) => {
      expect(tree.leaves.get(user)!.toString('hex')).toBe(VECTOR_LEAVES[i]);
      expect(verifyPayoutProof(tree.root, tree.leaves.get(user)!, tree.proofs.get(user)!)).toBe(
        true,
      );
    });
    // the largest leaf is promoted at the odd level: its proof is one node
    expect(tree.proofs.get(VECTOR[3].user)).toHaveLength(1);
    expect(tree.proofs.get(VECTOR[0].user)).toHaveLength(3);
  });

  it('encodes the id and the amount big-endian, the amount as a 128-bit two’s complement', () => {
    const user = VECTOR[0].user;
    expect(payoutLeaf(0n, user, 1n).equals(payoutLeaf(1n, user, 1n))).toBe(false);
    expect(() => payoutLeaf(-1n, user, 1n)).toThrow(RangeError);
    expect(() => payoutLeaf(1n << 64n, user, 1n)).toThrow(RangeError);
    expect(() => payoutLeaf(1n, user, 1n << 127n)).toThrow(RangeError);
    expect(payoutLeaf((1n << 64n) - 1n, user, -(1n << 127n))).toHaveLength(32);
  });

  it('makes a single payout its own root, with an empty proof', () => {
    const [only] = VECTOR;
    const tree = buildPayoutTree(7n, [only]);
    expect(tree.root.equals(payoutLeaf(7n, only.user, only.amount))).toBe(true);
    expect(tree.proofs.get(only.user)).toEqual([]);
    expect(verifyPayoutProof(tree.root, tree.root, [])).toBe(true);
  });

  it('hashes a pair the same way round', () => {
    const a = Buffer.alloc(32, 1);
    const b = Buffer.alloc(32, 2);
    expect(payoutParent(a, b).equals(payoutParent(b, a))).toBe(true);
  });

  it('verifies every proof of random trees of every size up to 70, and nothing tampered', () => {
    const next = rng(42);
    for (let size = 1; size <= 70; size++) {
      const payouts = randomPayouts(size, next);
      const id = BigInt(size) * 1_000_003n;
      const tree = buildPayoutTree(id, payouts);
      expect(tree.proofs.size).toBe(size);
      for (const { user, amount } of payouts) {
        const leaf = tree.leaves.get(user)!;
        const proof = tree.proofs.get(user)!;
        expect(leaf.equals(payoutLeaf(id, user, amount))).toBe(true);
        expect(proof.length).toBeLessThanOrEqual(Math.ceil(Math.log2(size)));
        expect(verifyPayoutProof(tree.root, leaf, proof)).toBe(true);
        // another amount, another id
        expect(verifyPayoutProof(tree.root, payoutLeaf(id, user, amount + 1n), proof)).toBe(false);
        expect(verifyPayoutProof(tree.root, payoutLeaf(id + 1n, user, amount), proof)).toBe(false);
        if (proof.length > 0) {
          // a flipped bit, a missing node, an extra node
          const flipped = proof.map((node) => Buffer.from(node));
          flipped[0][31] ^= 1;
          expect(verifyPayoutProof(tree.root, leaf, flipped)).toBe(false);
          expect(verifyPayoutProof(tree.root, leaf, proof.slice(1))).toBe(false);
          expect(verifyPayoutProof(tree.root, leaf, [...proof, Buffer.alloc(32)])).toBe(false);
        }
      }
    }
  });

  it('does not depend on the order of the payouts', () => {
    const payouts = randomPayouts(13, rng(7));
    const a = buildPayoutTree(5n, payouts);
    const b = buildPayoutTree(5n, [...payouts].reverse());
    expect(a.root.equals(b.root)).toBe(true);
  });

  it('refuses an empty list, a user listed twice and amounts that are not positive', () => {
    const [p] = VECTOR;
    expect(() => buildPayoutTree(1n, [])).toThrow(/no payouts/);
    expect(() => buildPayoutTree(1n, [p, { ...p, amount: 5n }])).toThrow(/twice/);
    expect(() => buildPayoutTree(1n, [{ ...p, amount: 0n }])).toThrow(/payout of 0/);
    expect(() => buildPayoutTree(1n, [{ ...p, amount: -1n }])).toThrow(/payout of -1/);
    expect(() => buildPayoutTree(1n, [{ user: 'not an address', amount: 1n }])).toThrow();
  });
});
