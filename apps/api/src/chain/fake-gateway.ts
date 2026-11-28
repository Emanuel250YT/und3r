import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  Account,
  Keypair,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
} from '@stellar/stellar-sdk';
import { payoutLeaf, verifyPayoutProof } from '@und3r/contracts';
import {
  maxEntriesPerUser,
  minEntriesToStart,
  PLATFORM_FEE_BPS,
  STROOPS_PER_UNIT,
} from '@und3r/core';
import {
  poolErrorToDomain,
  type ChainCall,
  type ChainGateway,
  type ChainInfo,
  type ChainTournament,
  type ChainTournamentStatus,
  type CreateTournamentCall,
  type PreparedTx,
  type SubmitResult,
  type WalletBalance,
} from '@/chain/gateway';
import { parseSignedTx } from '@/chain/signed-tx';
import type { Clock } from '@/lib/clock';
import { conflict, forbidden, invalid } from '@/lib/errors';

/**
 * An in-process stand-in for the pool contract and the token, with the
 * contract's rules (caps, fill, early close, the 10% fee at settle, Merkle
 * claims, cancel, refund). User calls are REAL unsigned Stellar transactions (source = the
 * user, a `manageData` op carrying the pending action's id) so a wallet can
 * sign them; `submit` checks the user's signature and applies the action.
 *
 * State persists to a JSON file after every mutation (tsx watch restarts are
 * hard kills on Windows), or lives in memory when no file is given.
 */

const ACTION_DATA_NAME = 'und3r';
const ZERO_ROOT = '0'.repeat(64);

type StoredStatus = ChainTournamentStatus;

interface StoredTournament {
  slots: number;
  entryFee: string;
  deadline: string;
  entries: number;
  status: StoredStatus;
  prizePool: string;
  claimed: string;
  root: string;
  holders: Record<string, number>;
  claimedBy: Record<string, true>;
  refundedBy: Record<string, true>;
}

type StoredAction =
  | { fn: 'enter'; user: string; id: string; count: number }
  | { fn: 'claim'; user: string; id: string; amount: string; proof: string[] }
  | { fn: 'refund'; user: string; id: string };

interface FakeState {
  version: 1;
  contractId: string;
  tokenContractId: string;
  issuer: string;
  treasury: string;
  sequences: Record<string, string>;
  balances: Record<string, string>;
  poolBalance: string;
  tournaments: Record<string, StoredTournament>;
  pending: Record<string, StoredAction>;
}

export interface FakeGatewayOptions {
  clock: Clock;
  /** JSON file to persist to; memory only when absent. */
  file?: string;
  networkPassphrase?: string;
  /** What every new account holds (default 1,000 USDC). */
  startingBalance?: bigint;
  /** What the faucet sends (default 1,000 USDC). */
  faucetAmount?: bigint;
}

const contractAddress = () => StrKey.encodeContract(randomBytes(32));
const fakeHash = () => randomBytes(32).toString('hex');

export class FakeGateway implements ChainGateway {
  private readonly clock: Clock;
  private readonly file: string | undefined;
  private readonly passphrase: string;
  private readonly startingBalance: bigint;
  private readonly faucetAmount: bigint;
  private state: FakeState;

  constructor(options: FakeGatewayOptions) {
    this.clock = options.clock;
    this.file = options.file;
    this.passphrase = options.networkPassphrase ?? Networks.TESTNET;
    this.startingBalance = options.startingBalance ?? 1_000n * STROOPS_PER_UNIT;
    this.faucetAmount = options.faucetAmount ?? 1_000n * STROOPS_PER_UNIT;
    this.state = this.load();
  }

  info(): ChainInfo {
    return {
      mode: 'fake',
      network: 'testnet',
      networkPassphrase: this.passphrase,
      rpcUrl: 'fake://local',
      contractId: this.state.contractId,
      token: { contractId: this.state.tokenContractId, code: 'USDC', issuer: this.state.issuer },
      faucet: true,
    };
  }

  /** The treasury's balance (tests check the 10% fee). */
  treasuryBalance(): bigint {
    return this.balanceOf(this.state.treasury);
  }

  /** The contract's balance (tests check that every prize was paid out). */
  poolBalance(): bigint {
    return BigInt(this.state.poolBalance);
  }

  // --- admin ------------------------------------------------------------------------

  async createTournament(call: CreateTournamentCall): Promise<string> {
    const key = call.id.toString();
    if (this.state.tournaments[key]) throw poolErrorToDomain('AlreadyExists');
    if (call.deadline !== 0n && call.deadline <= this.nowSeconds()) {
      throw poolErrorToDomain('InvalidDeadline');
    }
    this.state.tournaments[key] = {
      slots: call.slots,
      entryFee: call.entryFee.toString(),
      deadline: call.deadline.toString(),
      entries: 0,
      status: 'open',
      prizePool: '0',
      claimed: '0',
      root: ZERO_ROOT,
      holders: {},
      claimedBy: {},
      refundedBy: {},
    };
    this.save();
    return fakeHash();
  }

  async settleTournament(call: { id: bigint; root: Buffer }): Promise<string> {
    const t = this.tournament(call.id);
    if (t.status !== 'full') throw poolErrorToDomain('NotFull');
    const root = call.root.toString('hex');
    if (root === ZERO_ROOT) throw poolErrorToDomain('InvalidRoot');
    const gross = BigInt(t.entryFee) * BigInt(t.entries);
    const fee = (gross * BigInt(PLATFORM_FEE_BPS)) / 10_000n;
    this.transferFromPool(this.state.treasury, fee);
    t.status = 'settled';
    t.prizePool = (gross - fee).toString();
    t.root = root;
    this.save();
    return fakeHash();
  }

  async cancelTournament(call: { id: bigint }): Promise<string> {
    this.applyCancel(call.id, true);
    this.save();
    return fakeHash();
  }

  async closeRegistration(call: { id: bigint }): Promise<string> {
    const t = this.tournament(call.id);
    if (t.status !== 'open') throw poolErrorToDomain('NotOpen');
    if (t.entries === 0) throw poolErrorToDomain('NoEntries');
    if (t.entries < minEntriesToStart(t.slots)) throw poolErrorToDomain('BelowMinimum');
    t.status = 'full';
    this.save();
    return fakeHash();
  }

  // --- views ------------------------------------------------------------------------

  async getTournament(id: bigint): Promise<ChainTournament | null> {
    const t = this.state.tournaments[id.toString()];
    if (!t) return null;
    return {
      slots: t.slots,
      entryFee: BigInt(t.entryFee),
      deadline: BigInt(t.deadline),
      entries: t.entries,
      status: t.status,
      prizePool: BigInt(t.prizePool),
      claimed: BigInt(t.claimed),
      root: t.root,
    };
  }

  async entriesOf(id: bigint, user: string): Promise<number> {
    return this.state.tournaments[id.toString()]?.holders[user] ?? 0;
  }

  async isClaimed(id: bigint, user: string): Promise<boolean> {
    return this.state.tournaments[id.toString()]?.claimedBy[user] === true;
  }

  async isRefunded(id: bigint, user: string): Promise<boolean> {
    return this.state.tournaments[id.toString()]?.refundedBy[user] === true;
  }

  // --- user transactions ---------------------------------------------------------------

  async prepareEnter(call: { user: string; id: bigint; count: number }): Promise<PreparedTx> {
    return this.prepare({
      fn: 'enter',
      user: call.user,
      id: call.id.toString(),
      count: call.count,
    });
  }

  async prepareClaim(call: {
    user: string;
    id: bigint;
    amount: bigint;
    proof: Buffer[];
  }): Promise<PreparedTx> {
    return this.prepare({
      fn: 'claim',
      user: call.user,
      id: call.id.toString(),
      amount: call.amount.toString(),
      proof: call.proof.map((p) => p.toString('hex')),
    });
  }

  async prepareRefund(call: { user: string; id: bigint }): Promise<PreparedTx> {
    return this.prepare({ fn: 'refund', user: call.user, id: call.id.toString() });
  }

  async submit(xdr: string, caller: string): Promise<SubmitResult> {
    const tx = parseSignedTx(xdr, this.passphrase, caller);
    const op = tx.operations[0];
    if (tx.operations.length !== 1 || op.type !== 'manageData' || op.name !== ACTION_DATA_NAME) {
      throw invalid('xdr: not a transaction prepared by this API');
    }
    const actionId = op.value ? Buffer.from(op.value).toString('utf8') : '';
    const action = this.state.pending[actionId];
    if (!action) throw conflict('this transaction was already submitted or has expired');
    if (action.user !== caller) throw forbidden('this transaction belongs to another account');
    this.apply(action);
    delete this.state.pending[actionId];
    this.save();
    return { hash: Buffer.from(tx.hash()).toString('hex'), calls: [toCall(action)] };
  }

  // --- wallet ------------------------------------------------------------------------------

  async balance(address: string): Promise<WalletBalance> {
    return {
      accountExists: true,
      hasTrustline: true,
      usdc: this.balanceOf(address),
      xlm: 10_000n * STROOPS_PER_UNIT,
    };
  }

  async prepareTrustline(): Promise<PreparedTx | null> {
    return null;
  }

  async faucet(address: string): Promise<string> {
    this.setBalance(address, this.balanceOf(address) + this.faucetAmount);
    this.save();
    return fakeHash();
  }

  // --- the contract's rules ------------------------------------------------------------------

  private prepare(action: StoredAction): PreparedTx {
    // Like a simulation: run the action on a copy so failures surface before signing.
    const snapshot = structuredClone(this.state);
    try {
      this.apply(action);
    } finally {
      this.state = snapshot;
    }
    const actionId = randomBytes(16).toString('hex');
    this.state.pending[actionId] = action;
    const sequence = BigInt(this.state.sequences[action.user] ?? '0');
    this.state.sequences[action.user] = (sequence + 1n).toString();
    this.save();
    const tx = new TransactionBuilder(new Account(action.user, sequence.toString()), {
      fee: '100',
      networkPassphrase: this.passphrase,
    })
      .addOperation(Operation.manageData({ name: ACTION_DATA_NAME, value: actionId }))
      .setTimeout(300)
      .build();
    return { xdr: tx.toXdr(), networkPassphrase: this.passphrase };
  }

  private apply(action: StoredAction): void {
    const id = BigInt(action.id);
    switch (action.fn) {
      case 'enter':
        return this.applyEnter(action.user, id, action.count);
      case 'claim':
        return this.applyClaim(action.user, id, BigInt(action.amount), action.proof);
      case 'refund':
        return this.applyRefund(action.user, id);
    }
  }

  private applyEnter(user: string, id: bigint, count: number): void {
    const t = this.tournament(id);
    if (t.status !== 'open') throw poolErrorToDomain('NotOpen');
    if (this.expired(t)) throw poolErrorToDomain('DeadlinePassed');
    if (count <= 0) throw poolErrorToDomain('InvalidCount');
    const entries = t.entries + count;
    if (entries > t.slots) throw poolErrorToDomain('SlotsExceeded');
    const held = (t.holders[user] ?? 0) + count;
    if (held > maxEntriesPerUser(t.slots)) throw poolErrorToDomain('UserCapExceeded');
    const amount = BigInt(t.entryFee) * BigInt(count);
    const balance = this.balanceOf(user);
    if (balance < amount) throw conflict('insufficient USDC balance');
    this.setBalance(user, balance - amount);
    this.state.poolBalance = (BigInt(this.state.poolBalance) + amount).toString();
    t.holders[user] = held;
    t.entries = entries;
    if (entries === t.slots) t.status = 'full';
  }

  private applyClaim(user: string, id: bigint, amount: bigint, proof: string[]): void {
    const t = this.tournament(id);
    if (t.status !== 'settled') throw poolErrorToDomain('NotSettled');
    if (t.claimedBy[user]) throw poolErrorToDomain('AlreadyClaimed');
    if (amount <= 0n) throw poolErrorToDomain('InvalidAmount');
    const leaf = payoutLeaf(id, user, amount);
    const proofBuffers = proof.map((p) => Buffer.from(p, 'hex'));
    if (!verifyPayoutProof(Buffer.from(t.root, 'hex'), leaf, proofBuffers)) {
      throw poolErrorToDomain('InvalidProof');
    }
    const claimed = BigInt(t.claimed) + amount;
    if (claimed > BigInt(t.prizePool)) throw poolErrorToDomain('PoolExceeded');
    t.claimedBy[user] = true;
    t.claimed = claimed.toString();
    this.transferFromPool(user, amount);
  }

  private applyCancel(id: bigint, admin: boolean): void {
    const t = this.tournament(id);
    if (t.status === 'settled' || t.status === 'cancelled') throw poolErrorToDomain('CannotCancel');
    // Past its deadline anyone may cancel it, unless it reached the minimum (the admin closes it).
    const expired =
      t.status === 'open' && this.expired(t) && t.entries < minEntriesToStart(t.slots);
    if (!expired && !admin) throw forbidden('only the admin may cancel this tournament');
    t.status = 'cancelled';
  }

  private applyRefund(user: string, id: bigint): void {
    const t = this.tournament(id);
    if (t.status !== 'cancelled') throw poolErrorToDomain('NotCancelled');
    const entries = t.holders[user] ?? 0;
    if (entries === 0) throw poolErrorToDomain('NothingToRefund');
    if (t.refundedBy[user]) throw poolErrorToDomain('AlreadyRefunded');
    t.refundedBy[user] = true;
    this.transferFromPool(user, BigInt(t.entryFee) * BigInt(entries));
  }

  private tournament(id: bigint): StoredTournament {
    const t = this.state.tournaments[id.toString()];
    if (!t) throw poolErrorToDomain('NotFound');
    return t;
  }

  private expired(t: StoredTournament): boolean {
    return t.deadline !== '0' && this.nowSeconds() >= BigInt(t.deadline);
  }

  private nowSeconds(): bigint {
    return BigInt(Math.floor(this.clock.now().getTime() / 1000));
  }

  private balanceOf(address: string): bigint {
    const stored = this.state.balances[address];
    return stored === undefined ? this.startingBalance : BigInt(stored);
  }

  private setBalance(address: string, amount: bigint): void {
    this.state.balances[address] = amount.toString();
  }

  private transferFromPool(to: string, amount: bigint): void {
    const pool = BigInt(this.state.poolBalance);
    if (pool < amount) throw new Error('fake chain: the pool holds less than it owes');
    this.state.poolBalance = (pool - amount).toString();
    this.setBalance(to, this.balanceOf(to) + amount);
  }

  // --- persistence ----------------------------------------------------------------------------

  private load(): FakeState {
    if (this.file && existsSync(this.file)) {
      return JSON.parse(readFileSync(this.file, 'utf8')) as FakeState;
    }
    const state: FakeState = {
      version: 1,
      contractId: contractAddress(),
      tokenContractId: contractAddress(),
      issuer: Keypair.random().publicKey(),
      treasury: Keypair.random().publicKey(),
      sequences: {},
      balances: {},
      poolBalance: '0',
      tournaments: {},
      pending: {},
    };
    // The issuer and the treasury hold nothing until paid.
    state.balances[state.treasury] = '0';
    this.state = state;
    this.save();
    return state;
  }

  private save(): void {
    if (!this.file) return;
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.state, null, 1));
    renameSync(tmp, this.file);
  }
}

function toCall(action: StoredAction): ChainCall {
  const id = BigInt(action.id);
  switch (action.fn) {
    case 'enter':
      return { fn: 'enter', user: action.user, id, count: action.count };
    case 'claim':
      return { fn: 'claim', user: action.user, id, amount: BigInt(action.amount) };
    case 'refund':
      return { fn: 'refund', user: action.user, id };
  }
}
