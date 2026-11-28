import {
  Address,
  Asset,
  BASE_FEE,
  Horizon,
  Keypair,
  Operation,
  rpc,
  scValToNative,
  TransactionBuilder,
  type FeeBumpTransaction,
  type Transaction,
  type xdr,
} from '@stellar/stellar-sdk';
import {
  decodeTournament,
  poolErrorFrom,
  poolOps,
  rpcFor,
  simulateView,
  submitOps,
} from '@und3r/contracts';
import { decimalToStroops } from '@und3r/core';
import type { StellarSettings } from '@/config';
import {
  poolErrorToDomain,
  tokenErrorToDomain,
  type ChainCall,
  type ChainGateway,
  type ChainInfo,
  type ChainTournament,
  type CreateTournamentCall,
  type PreparedTx,
  type SubmitResult,
  type WalletBalance,
} from '@/chain/gateway';
import { parseSignedTx } from '@/chain/signed-tx';
import { chainError, conflict, DomainError, forbidden } from '@/lib/errors';

/** Pool functions a user's transaction may call through `POST /v1/tx`. */
const USER_FUNCTIONS = new Set(['enter', 'claim', 'refund', 'cancel']);
const USER_TX_TIMEOUT = 300;

/** The begin/end pair around a sponsored trustline (checked by parseSignedTx). */
function isSponsorshipBracket(op: Transaction['operations'][number]): boolean {
  return op.type === 'beginSponsoringFutureReserves' || op.type === 'endSponsoringFutureReserves';
}

/**
 * The most a user transaction may bid when the sponsor pays its fee: ten times the base fee per
 * operation, plus twice the resource fee its simulation needs (contract calls). The API prepares
 * transactions well under it; a higher bid would let anyone spend the sponsor's XLM.
 */
export function sponsoredFeeCeiling(operations: number, minResourceFee: bigint | null): bigint {
  return BigInt(BASE_FEE) * 10n * BigInt(operations) + (minResourceFee ?? 0n) * 2n;
}

/**
 * The result codes of a failed transaction, readable: `change_trust: low_reserve`,
 * `tx_bad_seq`... (stellar-sdk 17's XDR objects serialise to plain JSON).
 */
export function describeResult(result: unknown): string {
  if (!result) return '';
  const found: string[] = [];
  const skip = new Set(['ext', 'fee_charged', 'transaction_hash', 'feeCharged']);
  const walk = (value: unknown, key: string) => {
    if (typeof value === 'string' && key && !skip.has(key)) found.push(`${key}: ${value}`);
    else if (value === null && key.startsWith('tx_')) found.push(key);
    else if (Array.isArray(value)) value.forEach((v) => walk(v, key));
    else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) walk(v, k);
    }
  };
  try {
    walk(
      JSON.parse(JSON.stringify(result, (_k, v) => (typeof v === 'bigint' ? String(v) : v))),
      '',
    );
  } catch {
    return '';
  }
  return [...new Set(found)].join(', ');
}

/**
 * The pool contract on a Stellar network: Soroban RPC for the contract,
 * Horizon for balances, Friendbot and the dev asset's issuer for the testnet
 * faucet. Admin calls are signed with the admin key and serialised (one
 * sequence number at a time); user calls come back prepared (simulated and
 * assembled) for the user's wallet.
 */
export class StellarGateway implements ChainGateway {
  private readonly horizon: Horizon.Server;
  private readonly admin: Keypair;
  private readonly sponsor: Keypair | null;
  private readonly issuer: Keypair | null;
  private readonly asset: Asset;
  private adminQueue: Promise<unknown> = Promise.resolve();
  private faucetQueue: Promise<unknown> = Promise.resolve();

  private constructor(
    private readonly settings: StellarSettings,
    private readonly server: rpc.Server,
  ) {
    this.horizon = new Horizon.Server(settings.horizonUrl, {
      allowHttp: settings.horizonUrl.startsWith('http://'),
    });
    this.admin = Keypair.fromSecret(settings.adminSecret);
    this.sponsor = settings.sponsorSecret ? Keypair.fromSecret(settings.sponsorSecret) : null;
    this.issuer = settings.faucetSecret ? Keypair.fromSecret(settings.faucetSecret) : null;
    this.asset = new Asset(settings.token.code, settings.token.issuer);
  }

  /** Connects to the RPC node (checking its passphrase). */
  static async connect(settings: StellarSettings): Promise<StellarGateway> {
    const server = await rpcFor(settings.rpcUrl, settings.networkPassphrase);
    return new StellarGateway(settings, server);
  }

  info(): ChainInfo {
    return {
      mode: 'stellar',
      network: this.settings.network,
      networkPassphrase: this.settings.networkPassphrase,
      rpcUrl: this.settings.rpcUrl,
      contractId: this.settings.contractId,
      token: this.settings.token,
      faucet: this.settings.network === 'testnet' && this.issuer !== null,
    };
  }

  private get passphrase(): string {
    return this.settings.networkPassphrase;
  }

  private get contractId(): string {
    return this.settings.contractId;
  }

  // --- admin ------------------------------------------------------------------------

  async createTournament(call: CreateTournamentCall): Promise<string> {
    return this.adminCall(poolOps.create(this.contractId, call));
  }

  async settleTournament(call: { id: bigint; root: Buffer }): Promise<string> {
    return this.adminCall(poolOps.settle(this.contractId, call));
  }

  async cancelTournament(call: { id: bigint }): Promise<string> {
    return this.adminCall(poolOps.cancel(this.contractId, call));
  }

  async closeRegistration(call: { id: bigint }): Promise<string> {
    return this.adminCall(poolOps.close(this.contractId, call));
  }

  private adminCall(op: xdr.Operation): Promise<string> {
    const run = this.adminQueue.then(async () => {
      try {
        const result = await submitOps(this.server, this.passphrase, this.admin, [op]);
        return result.hash;
      } catch (err) {
        throw this.toDomain(err, 'admin transaction failed');
      }
    });
    this.adminQueue = run.catch(() => undefined);
    return run;
  }

  // --- views ------------------------------------------------------------------------

  async getTournament(id: bigint): Promise<ChainTournament | null> {
    try {
      const value = await this.view(poolOps.tournament(this.contractId, { id }));
      const t = decodeTournament(value);
      return { ...t, root: t.root.toString('hex') };
    } catch (err) {
      if (poolErrorFrom(err)?.name === 'NotFound') return null;
      throw this.toDomain(err, 'reading the tournament failed');
    }
  }

  async entriesOf(id: bigint, user: string): Promise<number> {
    return Number(await this.viewNative(poolOps.entriesOf(this.contractId, { id, user })));
  }

  async isClaimed(id: bigint, user: string): Promise<boolean> {
    return Boolean(await this.viewNative(poolOps.isClaimed(this.contractId, { id, user })));
  }

  async isRefunded(id: bigint, user: string): Promise<boolean> {
    return Boolean(await this.viewNative(poolOps.isRefunded(this.contractId, { id, user })));
  }

  private view(op: xdr.Operation): Promise<xdr.ScVal> {
    return simulateView(this.server, this.passphrase, op, this.admin.publicKey());
  }

  private async viewNative(op: xdr.Operation): Promise<unknown> {
    try {
      return scValToNative(await this.view(op));
    } catch (err) {
      throw this.toDomain(err, 'reading the contract failed');
    }
  }

  // --- user transactions ---------------------------------------------------------------

  prepareEnter(call: { user: string; id: bigint; count: number }): Promise<PreparedTx> {
    return this.prepareUserCall(call.user, poolOps.enter(this.contractId, call));
  }

  prepareClaim(call: {
    user: string;
    id: bigint;
    amount: bigint;
    proof: Buffer[];
  }): Promise<PreparedTx> {
    return this.prepareUserCall(call.user, poolOps.claim(this.contractId, call));
  }

  prepareRefund(call: { user: string; id: bigint }): Promise<PreparedTx> {
    return this.prepareUserCall(call.user, poolOps.refund(this.contractId, call));
  }

  private async prepareUserCall(user: string, op: xdr.Operation): Promise<PreparedTx> {
    const account = await this.loadRpcAccount(user);
    const tx = new TransactionBuilder(account, {
      fee: BASE_FEE,
      networkPassphrase: this.passphrase,
    })
      .addOperation(op)
      .setTimeout(USER_TX_TIMEOUT)
      .build();
    let prepared: Transaction;
    try {
      prepared = await this.server.prepareTransaction(tx);
    } catch (err) {
      throw this.toDomain(err, 'simulation failed');
    }
    return { xdr: prepared.toXdr(), networkPassphrase: this.passphrase };
  }

  async submit(signedXdr: string, caller: string): Promise<SubmitResult> {
    const tx = parseSignedTx(signedXdr, this.passphrase, caller, this.sponsor?.publicKey());
    if (tx.operations.length === 0) throw forbidden('the transaction has no operations');
    const calls = tx.operations
      .filter((op) => !isSponsorshipBracket(op))
      .map((op) => this.allowedCall(op));
    let envelope: Transaction | FeeBumpTransaction = tx;
    if (this.sponsor) {
      await this.checkSponsoredFee(tx);
      const baseFee = BigInt(tx.fee) / BigInt(tx.operations.length);
      envelope = TransactionBuilder.buildFeeBumpTransaction(
        this.sponsor,
        (baseFee > BigInt(BASE_FEE) ? baseFee : BigInt(BASE_FEE)).toString(),
        tx,
        this.passphrase,
      );
      envelope.sign(this.sponsor);
    }
    const hash = await this.send(envelope);
    return { hash, calls };
  }

  /** Refuses a fee the sponsor would overpay (see `sponsoredFeeCeiling`). */
  private async checkSponsoredFee(tx: Transaction): Promise<void> {
    let minResourceFee: bigint | null = null;
    if (tx.operations.some((op) => op.type === 'invokeHostFunction')) {
      let simulation: rpc.Api.SimulateTransactionResponse;
      try {
        simulation = await this.server.simulateTransaction(tx);
      } catch (err) {
        throw this.toDomain(err, 'simulation failed');
      }
      if (!rpc.Api.isSimulationSuccess(simulation)) {
        throw conflict('the transaction fails in simulation');
      }
      minResourceFee = BigInt(simulation.minResourceFee);
    }
    const ceiling = sponsoredFeeCeiling(tx.operations.length, minResourceFee);
    if (BigInt(tx.fee) > ceiling) {
      throw forbidden(`the fee is above what this transaction needs (at most ${ceiling} stroops)`);
    }
  }

  /** Checks one operation of a user transaction and says what it does. */
  private allowedCall(op: Transaction['operations'][number]): ChainCall {
    if (op.type === 'changeTrust') {
      if (!(op.line instanceof Asset) || !op.line.equals(this.asset)) {
        throw forbidden('only a trustline to the tournament token is accepted');
      }
      return { fn: 'trustline' };
    }
    if (op.type !== 'invokeHostFunction') {
      throw forbidden(`${op.type} operations are not accepted`);
    }
    if (op.func.type !== 'hostFunctionTypeInvokeContract') {
      throw forbidden('only pool contract calls are accepted');
    }
    const invoke = op.func.invokeContract;
    if (Address.fromScAddress(invoke.contractAddress).toString() !== this.contractId) {
      throw forbidden('only calls to the pool contract are accepted');
    }
    // Every authorization must come from the transaction's source (the caller).
    for (const entry of op.auth ?? []) {
      if (entry.credentials.type !== 'sorobanCredentialsSourceAccount') {
        throw forbidden('only the source account may authorize the call');
      }
    }
    const fn = invoke.functionName.toString();
    if (!USER_FUNCTIONS.has(fn)) throw forbidden(`${fn} cannot be called through the API`);
    const args = invoke.args.map((a) => scValToNative(a) as unknown);
    switch (fn) {
      case 'enter':
        return { fn, user: String(args[0]), id: BigInt(args[1] as bigint), count: Number(args[2]) };
      case 'claim':
        return {
          fn,
          user: String(args[0]),
          id: BigInt(args[1] as bigint),
          amount: BigInt(args[2] as bigint),
        };
      case 'refund':
        return { fn, user: String(args[0]), id: BigInt(args[1] as bigint) };
      default:
        return { fn: 'cancel', id: BigInt(args[0] as bigint) };
    }
  }

  /** Sends a transaction and waits for its result. */
  private async send(envelope: Transaction | FeeBumpTransaction): Promise<string> {
    try {
      let sent = await this.server.sendTransaction(envelope);
      for (let attempt = 0; sent.status === 'TRY_AGAIN_LATER' && attempt < 10; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 2_000));
        sent = await this.server.sendTransaction(envelope);
      }
      if (sent.status === 'ERROR' || sent.status === 'TRY_AGAIN_LATER') {
        const code = sent.errorResult?.result.type ?? sent.status;
        throw Object.assign(new Error(`transaction refused (${code})`), { cause: sent });
      }
      const got = await this.server.pollTransaction(sent.hash, {
        attempts: 60,
        sleepStrategy: () => 1_000,
      });
      if (got.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
        const why =
          got.status === rpc.Api.GetTransactionStatus.FAILED ? describeResult(got.resultXdr) : '';
        throw Object.assign(
          new Error(`transaction ${got.status.toLowerCase()}${why ? ` (${why})` : ''}`),
          { cause: got },
        );
      }
      return sent.hash;
    } catch (err) {
      throw this.toDomain(err, 'transaction failed');
    }
  }

  // --- wallet ------------------------------------------------------------------------------

  async balance(address: string): Promise<WalletBalance> {
    const account = await this.loadHorizonAccount(address);
    if (!account) return { accountExists: false, hasTrustline: false, usdc: 0n, xlm: 0n };
    const native = account.balances.find((b) => b.asset_type === 'native');
    const line = this.trustlineOf(account);
    return {
      accountExists: true,
      hasTrustline: line !== undefined,
      usdc: line ? decimalToStroops(line.balance) : 0n,
      xlm: native ? decimalToStroops(native.balance) : 0n,
    };
  }

  /**
   * The trustline to the token. With a sponsor, its 0.5 XLM reserve is
   * sponsored (CAP-33): embedded wallets such as Pollar's hold no XLM of their
   * own, so a plain changeTrust fails with `low_reserve`. The sponsor signs
   * here; the person's wallet adds its signature.
   */
  async prepareTrustline(address: string): Promise<PreparedTx | null> {
    await this.ensureFunded(address);
    const account = await this.loadHorizonAccount(address);
    if (!account) throw chainError('the account could not be created');
    if (this.trustlineOf(account)) return null;
    const builder = new TransactionBuilder(await this.loadRpcAccount(address), {
      fee: BASE_FEE,
      networkPassphrase: this.passphrase,
    }).setTimeout(USER_TX_TIMEOUT);
    const sponsor = this.sponsor;
    if (sponsor) {
      builder
        .addOperation(
          Operation.beginSponsoringFutureReserves({
            sponsoredId: address,
            source: sponsor.publicKey(),
          }),
        )
        .addOperation(Operation.changeTrust({ asset: this.asset }))
        .addOperation(Operation.endSponsoringFutureReserves({}));
    } else {
      builder.addOperation(Operation.changeTrust({ asset: this.asset }));
    }
    const tx = builder.build();
    if (sponsor) tx.sign(sponsor);
    return { xdr: tx.toXdr(), networkPassphrase: this.passphrase };
  }

  async faucet(address: string): Promise<string> {
    const issuer = this.issuer;
    if (!issuer || this.settings.network !== 'testnet') {
      throw forbidden('the faucet only runs on testnet');
    }
    await this.ensureFunded(address);
    const account = await this.loadHorizonAccount(address);
    if (!account || !this.trustlineOf(account)) {
      throw conflict('add the USDC trustline first (POST /v1/faucet/trustline)');
    }
    const amount = this.settings.faucetAmountUsd.toString();
    const run = this.faucetQueue.then(async () => {
      try {
        const op = Operation.payment({ destination: address, asset: this.asset, amount });
        return (await submitOps(this.server, this.passphrase, issuer, [op])).hash;
      } catch (err) {
        throw this.toDomain(err, 'the faucet payment failed');
      }
    });
    this.faucetQueue = run.catch(() => undefined);
    return run;
  }

  private trustlineOf(account: Horizon.AccountResponse) {
    return account.balances.find(
      (b): b is Horizon.HorizonApi.BalanceLineAsset =>
        (b.asset_type === 'credit_alphanum4' || b.asset_type === 'credit_alphanum12') &&
        b.asset_code === this.settings.token.code &&
        b.asset_issuer === this.settings.token.issuer,
    );
  }

  private async loadHorizonAccount(address: string): Promise<Horizon.AccountResponse | null> {
    try {
      return await this.horizon.loadAccount(address);
    } catch (err) {
      if ((err as { response?: { status?: number } }).response?.status === 404) return null;
      if ((err as Error).name === 'NotFoundError') return null;
      throw chainError(`horizon: ${(err as Error).message}`);
    }
  }

  private async loadRpcAccount(address: string) {
    try {
      return await this.server.getAccount(address);
    } catch {
      throw conflict('your account does not exist on the network yet; fund it first');
    }
  }

  /** Testnet: creates the account with Friendbot when it does not exist. */
  private async ensureFunded(address: string): Promise<void> {
    if (await this.loadHorizonAccount(address)) return;
    const friendbot = this.settings.friendbotUrl;
    if (!friendbot) throw conflict('the account does not exist; fund it with XLM first');
    const res = await fetch(`${friendbot}?addr=${encodeURIComponent(address)}`);
    if (!res.ok && !(await this.loadHorizonAccount(address))) {
      throw chainError(`friendbot answered ${res.status}`);
    }
  }

  /** A failure as a domain error: pool and token errors by name, the rest `chain_error`. */
  private toDomain(err: unknown, context: string): DomainError {
    if (err instanceof DomainError) return err;
    const found = poolErrorFrom(err);
    if (found) {
      return found.name.startsWith('Token')
        ? tokenErrorToDomain(found.name)
        : poolErrorToDomain(found.name);
    }
    const message = err instanceof Error ? err.message : String(err);
    return chainError(`${context}: ${message}`);
  }
}
