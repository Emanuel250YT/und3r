import { Address, Keypair, StrKey, scValToNative, xdr } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import {
  POOL_STATUSES,
  decodeConfig,
  decodeTournament,
  poolOps,
  poolSpec,
  type PoolTournament,
} from '@/index';

const CONTRACT = StrKey.encodeContract(Buffer.alloc(32, 9));
const USER = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 1)).publicKey();

/** The invoked contract, function and arguments of an `invokeContract` operation. */
function invocation(op: xdr.Operation) {
  if (op.body.type !== 'invokeHostFunction') throw new Error(op.body.type);
  const fn = op.body.invokeHostFunctionOp.hostFunction;
  if (fn.type !== 'hostFunctionTypeInvokeContract') throw new Error(fn.type);
  const call = fn.invokeContract;
  return {
    contract: Address.fromScAddress(call.contractAddress).toString(),
    fn: call.functionName.toString(),
    args: call.args,
  };
}

const xdrOf = (vals: xdr.ScVal[]) => vals.map((v) => v.toXdr('base64'));

/** Bytes (a Buffer or a Uint8Array) as hex, through arrays. */
const hex = (v: unknown): unknown =>
  v instanceof Uint8Array ? Buffer.from(v).toString('hex') : Array.isArray(v) ? v.map(hex) : v;

/** Each builder, its function and its arguments by the contract's parameter names. */
const CASES: [xdr.Operation, string, Record<string, unknown>][] = [
  [
    poolOps.create(CONTRACT, {
      id: 7n,
      slots: 50,
      entryFee: 10_000_000n,
      deadline: 1_900_000_000n,
    }),
    'create',
    { id: 7n, slots: 50, entry_fee: 10_000_000n, deadline: 1_900_000_000n },
  ],
  [
    poolOps.enter(CONTRACT, { user: USER, id: 7n, count: 3 }),
    'enter',
    { user: USER, id: 7n, count: 3 },
  ],
  [
    poolOps.settle(CONTRACT, { id: 7n, root: Buffer.alloc(32, 5) }),
    'settle',
    { id: 7n, root: Buffer.alloc(32, 5) },
  ],
  [
    poolOps.claim(CONTRACT, {
      user: USER,
      id: 7n,
      amount: 94_400_000n,
      proof: [Buffer.alloc(32, 1), Buffer.alloc(32, 2)],
    }),
    'claim',
    { user: USER, id: 7n, amount: 94_400_000n, proof: [Buffer.alloc(32, 1), Buffer.alloc(32, 2)] },
  ],
  [poolOps.close(CONTRACT, { id: 7n }), 'close', { id: 7n }],
  [poolOps.cancel(CONTRACT, { id: 7n }), 'cancel', { id: 7n }],
  [poolOps.refund(CONTRACT, { user: USER, id: 7n }), 'refund', { user: USER, id: 7n }],
  [poolOps.tournament(CONTRACT, { id: 7n }), 'tournament', { id: 7n }],
  [poolOps.entriesOf(CONTRACT, { id: 7n, user: USER }), 'entries_of', { id: 7n, user: USER }],
  [poolOps.isClaimed(CONTRACT, { id: 7n, user: USER }), 'is_claimed', { id: 7n, user: USER }],
  [poolOps.isRefunded(CONTRACT, { id: 7n, user: USER }), 'is_refunded', { id: 7n, user: USER }],
  [poolOps.config(CONTRACT), 'config', {}],
  [poolOps.setAdmin(CONTRACT, { newAdmin: USER }), 'set_admin', { new_admin: USER }],
  [poolOps.setTreasury(CONTRACT, { treasury: USER }), 'set_treasury', { treasury: USER }],
  [
    poolOps.upgrade(CONTRACT, { wasmHash: Buffer.alloc(32, 3) }),
    'upgrade',
    { wasm_hash: Buffer.alloc(32, 3) },
  ],
];

describe('poolOps', () => {
  it.each(CASES.map(([op, fn, args]) => ({ op, fn, args })))(
    'encodes $fn as the spec does',
    ({ op, fn, args }) => {
      const call = invocation(op);
      expect(call.contract).toBe(CONTRACT);
      expect(call.fn).toBe(fn);
      expect(xdrOf(call.args)).toEqual(xdrOf(poolSpec.funcArgsToScVals(fn, args)));
      // and the values read back as what went in, in the spec's order
      const names = poolSpec.getFunc(fn).inputs.map((i) => i.name.toString());
      expect(names).toEqual(Object.keys(args));
      call.args.forEach((arg, i) => {
        const native = scValToNative(arg) as unknown;
        const expected = args[names[i]];
        if (typeof expected === 'string') expect(String(native)).toBe(expected);
        else if (typeof expected === 'number') expect(Number(native)).toBe(expected);
        else expect(hex(native)).toEqual(hex(expected));
      });
    },
  );

  it('covers every function of the contract but the constructor', () => {
    const covered = CASES.map(([, fn]) => fn).sort();
    const all = poolSpec
      .funcs()
      .map((f) => f.name.toString())
      .filter((name) => name !== '__constructor')
      .sort();
    expect(covered).toEqual(all);
  });

  it('refuses arguments the spec does not take', () => {
    expect(() => poolOps.enter(CONTRACT, { user: 'nope', id: 1n, count: 1 })).toThrow();
    expect(() => poolOps.settle(CONTRACT, { id: 1n, root: Buffer.alloc(31) })).toThrow();
  });
});

describe('decoders', () => {
  const outputOf = (fn: string) => poolSpec.getFunc(fn).outputs[0];

  it('round-trips a tournament in every status', () => {
    POOL_STATUSES.forEach((status, value) => {
      const raw = {
        slots: 1000,
        entry_fee: 250_000_000n,
        deadline: value === 0 ? 0n : 1_900_000_123n,
        entries: 999,
        status: value,
        prize_pool: 2_250_000_000_000n,
        claimed: 12_345n,
        root: Buffer.alloc(32, value),
      };
      const scVal = poolSpec.nativeToScVal(raw, outputOf('tournament'));
      expect(decodeTournament(scVal)).toEqual<PoolTournament>({
        slots: 1000,
        entryFee: 250_000_000n,
        deadline: raw.deadline,
        entries: 999,
        status,
        prizePool: 2_250_000_000_000n,
        claimed: 12_345n,
        root: Buffer.alloc(32, value),
      });
    });
  });

  it('refuses an unknown status', () => {
    const raw = {
      slots: 50,
      entry_fee: 1n,
      deadline: 0n,
      entries: 0,
      status: 4,
      prize_pool: 0n,
      claimed: 0n,
      root: Buffer.alloc(32),
    };
    expect(() => decodeTournament(poolSpec.nativeToScVal(raw, outputOf('tournament')))).toThrow();
  });

  it('round-trips the config', () => {
    const admin = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 2)).publicKey();
    const treasury = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 3)).publicKey();
    const scVal = poolSpec.nativeToScVal(
      { admin, token: CONTRACT, treasury, decimals: 7 },
      outputOf('config'),
    );
    expect(decodeConfig(scVal)).toEqual({ admin, token: CONTRACT, treasury, decimals: 7 });
  });
});
