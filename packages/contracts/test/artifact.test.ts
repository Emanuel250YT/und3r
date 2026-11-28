import { contract, xdr } from '@stellar/stellar-sdk';
import { beforeAll, describe, expect, it } from 'vitest';
import { POOL_BUILD, POOL_ERRORS, POOL_SPEC, POOL_WASM_BASE64, POOL_WASM_HASH } from '@/index';
import {
  buildWasm,
  customSection,
  errorsOf,
  hostPaths,
  sha256Hex,
  specBase64,
  specEntries,
} from '@scripts/compile';

/** The committed artifact is what the pipeline builds from the committed source. */

const committed = Buffer.from(POOL_WASM_BASE64, 'base64');
const entries = POOL_SPEC.map((b64) => xdr.ScSpecEntry.fromXdr(b64, 'base64'));

describe('the committed artifact', () => {
  let fresh: Buffer;
  beforeAll(() => {
    fresh = buildWasm();
  });

  it('is a fresh build of the contract', () => {
    expect(sha256Hex(fresh)).toBe(POOL_WASM_HASH);
    expect(fresh.equals(committed)).toBe(true);
    expect(POOL_BUILD.bytes).toBe(committed.length);
  });

  it('records the hash of its own wasm, with no host path in it', () => {
    expect(sha256Hex(committed)).toBe(POOL_WASM_HASH);
    expect(hostPaths(committed)).toEqual([]);
  });

  it('has as POOL_SPEC the wasm spec section, one entry per item', () => {
    expect(specBase64(fresh)).toEqual(POOL_SPEC);
    const section = customSection(committed, 'contractspecv0');
    expect(Buffer.concat(POOL_SPEC.map((b64) => Buffer.from(b64, 'base64')))).toEqual(section);
    expect(specEntries(section)).toHaveLength(POOL_SPEC.length);
  });

  it('has as POOL_ERRORS the spec error enum', () => {
    expect(errorsOf(POOL_SPEC)).toEqual(POOL_ERRORS);
  });
});

describe('the interface', () => {
  it('has the error codes the API relies on', () => {
    expect(POOL_ERRORS).toEqual({
      1: 'NotFound',
      2: 'AlreadyExists',
      3: 'InvalidSlots',
      4: 'InvalidFee',
      5: 'InvalidDeadline',
      6: 'NotOpen',
      7: 'DeadlinePassed',
      8: 'InvalidCount',
      9: 'SlotsExceeded',
      10: 'UserCapExceeded',
      11: 'NotFull',
      12: 'NotSettled',
      13: 'AlreadyClaimed',
      14: 'InvalidProof',
      15: 'PoolExceeded',
      16: 'NotCancelled',
      17: 'NothingToRefund',
      18: 'AlreadyRefunded',
      19: 'CannotCancel',
      20: 'InvalidAmount',
      21: 'InvalidRoot',
      22: 'InvalidDecimals',
      23: 'NoEntries',
      24: 'BelowMinimum',
    });
  });

  it('has exactly these functions, arguments in order, and outputs', () => {
    const spec = new contract.Spec([...POOL_SPEC]);
    const signature = (f: xdr.ScSpecFunctionV0) =>
      `${f.name.toString()}(${f.inputs.map((i) => `${i.name.toString()}: ${typeName(i.type)}`).join(', ')})${
        f.outputs.length === 0 ? '' : ` -> ${f.outputs.map((o) => typeName(o)).join(', ')}`
      }`;
    expect(spec.funcs().map(signature).sort()).toEqual(
      [
        '__constructor(admin: Address, token: Address, treasury: Address)',
        'set_admin(new_admin: Address)',
        'set_treasury(treasury: Address)',
        'upgrade(wasm_hash: BytesN<32>)',
        'create(id: u64, slots: u32, entry_fee: i128, deadline: u64)',
        'enter(user: Address, id: u64, count: u32)',
        'close(id: u64)',
        'settle(id: u64, root: BytesN<32>)',
        'claim(user: Address, id: u64, amount: i128, proof: Vec<BytesN<32>>)',
        'cancel(id: u64)',
        'refund(user: Address, id: u64)',
        'tournament(id: u64) -> Tournament',
        'entries_of(id: u64, user: Address) -> u32',
        'is_claimed(id: u64, user: Address) -> bool',
        'is_refunded(id: u64, user: Address) -> bool',
        'config() -> Config',
      ].sort(),
    );
  });

  it('has these types', () => {
    const struct = (name: string) => {
      const found = entries.find(
        (e) => e.type === 'scSpecEntryUdtStructV0' && e.udtStructV0.name.toString() === name,
      );
      if (found?.type !== 'scSpecEntryUdtStructV0') throw new Error(`no struct ${name}`);
      return found.udtStructV0.fields.map((f) => `${f.name.toString()}: ${typeName(f.type)}`);
    };
    // a struct is a map on-chain, so the spec lists its fields sorted by name
    expect(struct('Tournament')).toEqual(
      [
        'slots: u32',
        'entry_fee: i128',
        'deadline: u64',
        'entries: u32',
        'status: Status',
        'prize_pool: i128',
        'claimed: i128',
        'root: BytesN<32>',
      ].sort(),
    );
    expect(struct('Config')).toEqual(
      ['admin: Address', 'token: Address', 'treasury: Address', 'decimals: u32'].sort(),
    );
    const status = entries.find((e) => e.type === 'scSpecEntryUdtEnumV0');
    if (status?.type !== 'scSpecEntryUdtEnumV0') throw new Error('no Status enum');
    expect(status.udtEnumV0.cases.map((c) => `${c.name.toString()}=${c.value}`)).toEqual([
      'Open=0',
      'Full=1',
      'Settled=2',
      'Cancelled=3',
    ]);
  });

  it('has these events: name topic, topics, then a data map', () => {
    const events = entries.flatMap((e) => {
      if (e.type !== 'scSpecEntryEventV0') return [];
      const ev = e.eventV0;
      const params = (topic: boolean) =>
        ev.params
          .filter((p) => (p.location.value === 1) === topic)
          .map((p) => `${p.name.toString()}: ${typeName(p.type)}`)
          .join(', ');
      return [`${ev.prefixTopics.map(String).join(',')} [${params(true)}] {${params(false)}}`];
    });
    expect(events.sort()).toEqual(
      [
        'created [id: u64] {slots: u32, entry_fee: i128, deadline: u64}',
        'entered [id: u64, user: Address] {count: u32, entries: u32}',
        'filled [id: u64] {entries: u32}',
        'closed [id: u64] {entries: u32}',
        'settled [id: u64] {root: BytesN<32>, prize_pool: i128, fee: i128}',
        'claimed [id: u64, user: Address] {amount: i128}',
        'cancelled [id: u64] {entries: u32, expired: bool}',
        'refunded [id: u64, user: Address] {entries: u32, amount: i128}',
        'admin_set [] {admin: Address}',
        'treasury_set [] {treasury: Address}',
        'upgraded [] {wasm_hash: BytesN<32>}',
      ].sort(),
    );
  });
});

/** A spec type as Rust writes it. */
function typeName(t: xdr.ScSpecTypeDef): string {
  switch (t.type) {
    case 'scSpecTypeVec':
      return `Vec<${typeName(t.vec.elementType)}>`;
    case 'scSpecTypeBytesN':
      return `BytesN<${t.bytesN.n}>`;
    case 'scSpecTypeUdt':
      return t.udt.name.toString();
    default:
      return (
        (
          {
            scSpecTypeAddress: 'Address',
            scSpecTypeBool: 'bool',
            scSpecTypeU32: 'u32',
            scSpecTypeU64: 'u64',
            scSpecTypeI128: 'i128',
          } as Record<string, string>
        )[t.type] ?? t.type
      );
  }
}
