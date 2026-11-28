import { createHash } from 'node:crypto';
import { Address } from '@stellar/stellar-sdk';

/**
 * The payout tree. Byte for byte what the contract verifies
 * (contracts/und3r-pool/src/merkle.rs):
 *
 * - leaf = sha256(id as 8 bytes big-endian ‖ the XDR of the user's `ScVal`
 *   address ‖ amount as 16 bytes big-endian two's complement);
 * - parent = sha256(min(a, b) ‖ max(a, b)), comparing the 32 bytes
 *   lexicographically, so a proof carries no left/right bits;
 * - leaves are sorted by hash before building, the last node of an odd level
 *   is promoted unchanged, and a single leaf is its own root (empty proof).
 */

const U64_MAX = (1n << 64n) - 1n;
const I128_MIN = -(1n << 127n);
const I128_MAX = (1n << 127n) - 1n;

function sha256(...parts: Uint8Array[]): Buffer {
  const hash = createHash('sha256');
  for (const part of parts) hash.update(part);
  return hash.digest();
}

/** The leaf of `user`'s payout of `amount` (stroops) in tournament `id`. */
export function payoutLeaf(id: bigint, user: string, amount: bigint): Buffer {
  if (id < 0n || id > U64_MAX) throw new RangeError(`tournament id ${id} is not a u64`);
  if (amount < I128_MIN || amount > I128_MAX)
    throw new RangeError(`amount ${amount} is not an i128`);
  const idBytes = Buffer.alloc(8);
  idBytes.writeBigUInt64BE(id);
  const twos = BigInt.asUintN(128, amount);
  const amountBytes = Buffer.alloc(16);
  amountBytes.writeBigUInt64BE(twos >> 64n, 0);
  amountBytes.writeBigUInt64BE(twos & U64_MAX, 8);
  return sha256(idBytes, Address.fromString(user).toScVal().toXdr(), amountBytes);
}

/** The parent of two nodes: the hash of the smaller one followed by the larger one. */
export function payoutParent(a: Uint8Array, b: Uint8Array): Buffer {
  return Buffer.compare(a, b) <= 0 ? sha256(a, b) : sha256(b, a);
}

export interface PayoutTree {
  root: Buffer;
  /** Each user's proof, by the user's address as given. */
  proofs: Map<string, Buffer[]>;
  /** Each user's leaf, by the user's address as given. */
  leaves: Map<string, Buffer>;
}

/**
 * The tree of a tournament's payouts. Throws on an empty list, a user listed
 * twice or an amount that is not positive.
 */
export function buildPayoutTree(
  id: bigint,
  payouts: readonly { user: string; amount: bigint }[],
): PayoutTree {
  if (payouts.length === 0) throw new Error('payout tree: no payouts');
  const seen = new Set<string>();
  const nodes: { user: string; leaf: Buffer }[] = [];
  for (const { user, amount } of payouts) {
    const canonical = Address.fromString(user).toString();
    if (seen.has(canonical)) throw new Error(`payout tree: ${user} is listed twice`);
    seen.add(canonical);
    if (amount <= 0n) throw new Error(`payout tree: ${user} has a payout of ${amount}`);
    nodes.push({ user, leaf: payoutLeaf(id, user, amount) });
  }
  nodes.sort((a, b) => Buffer.compare(a.leaf, b.leaf));

  const levels: Buffer[][] = [nodes.map((n) => n.leaf)];
  for (let level = levels[0]; level.length > 1;) {
    const next: Buffer[] = [];
    for (let i = 0; i < level.length; i += 2) {
      next.push(i + 1 < level.length ? payoutParent(level[i], level[i + 1]) : level[i]);
    }
    levels.push(next);
    level = next;
  }

  const proofs = new Map<string, Buffer[]>();
  const leaves = new Map<string, Buffer>();
  nodes.forEach(({ user, leaf }, index) => {
    const proof: Buffer[] = [];
    let at = index;
    for (const level of levels.slice(0, -1)) {
      const sibling = at ^ 1;
      if (sibling < level.length) proof.push(level[sibling]);
      at >>= 1;
    }
    proofs.set(user, proof);
    leaves.set(user, leaf);
  });
  return { root: levels[levels.length - 1][0], proofs, leaves };
}

/** Whether `proof` leads from `leaf` to `root`. */
export function verifyPayoutProof(
  root: Uint8Array,
  leaf: Uint8Array,
  proof: readonly Uint8Array[],
): boolean {
  let node: Uint8Array = leaf;
  for (const sibling of proof) node = payoutParent(node, sibling);
  return Buffer.compare(node, root) === 0;
}
