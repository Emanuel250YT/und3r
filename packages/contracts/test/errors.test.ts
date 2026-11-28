import { StrKey, xdr } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { POOL_ERRORS, poolErrorFrom, poolErrorName } from '@/index';

const POOL = StrKey.encodeContract(Buffer.alloc(32, 1));
const TOKEN = StrKey.encodeContract(Buffer.alloc(32, 2));

/** A diagnostic event from `contract` with these topics and data. */
function event(contract: string, topics: xdr.ScVal[], data: xdr.ScVal = xdr.ScVal.scvVoid()) {
  return new xdr.DiagnosticEvent({
    inSuccessfulContractCall: false,
    event: new xdr.ContractEvent({
      ext: xdr.ExtensionPoint.v0(),
      contractId: new xdr.ContractId(StrKey.decodeContract(contract)),
      type: xdr.ContractEventType.diagnostic,
      body: xdr.ContractEventBody.v0(new xdr.ContractEventV0({ topics, data })),
    }),
  });
}

const sym = (s: string) => xdr.ScVal.scvSymbol(s);
const contractError = (code: number) => xdr.ScVal.scvError(xdr.ScError.sceContract(code));
const call = (contract: string, fn: string) =>
  event(contract, [sym('fn_call'), xdr.ScVal.scvBytes(StrKey.decodeContract(contract)), sym(fn)]);

describe('pool errors', () => {
  it('names every code of the contract', () => {
    for (const [code, name] of Object.entries(POOL_ERRORS)) {
      expect(poolErrorName(Number(code))).toBe(name);
    }
    expect(poolErrorName(10)).toBe('UserCapExceeded');
    expect(poolErrorName(999)).toBeUndefined();
  });

  it('finds the code in an error text, an Error and its cause', () => {
    expect(poolErrorFrom('HostError: Error(Contract, #10)')).toEqual({
      code: 10,
      name: 'UserCapExceeded',
    });
    const err = new Error('simulation failed', {
      cause: { error: 'HostError: Error(Contract, #14)\n\nEvent log (newest first): ...' },
    });
    expect(poolErrorFrom(err)).toEqual({ code: 14, name: 'InvalidProof' });
    expect(poolErrorFrom(new Error('timeout'))).toBeUndefined();
    expect(poolErrorFrom('Error(Auth, InvalidAction)')).toBeUndefined();
    expect(poolErrorFrom(undefined)).toBeUndefined();
  });

  it('finds the code in diagnostic events and ScVal errors', () => {
    const events = [
      call(POOL, 'enter'),
      event(POOL, [sym('error'), contractError(7)], sym('failing')),
    ];
    expect(poolErrorFrom({ events })).toEqual({ code: 7, name: 'DeadlinePassed' });
    expect(poolErrorFrom(contractError(13))).toEqual({ code: 13, name: 'AlreadyClaimed' });
    expect(poolErrorFrom(xdr.ScVal.scvU32(13))).toBeUndefined();
  });

  it('names an error the token raised under the pool’s call as the token’s', () => {
    const events = [
      call(POOL, 'enter'),
      call(TOKEN, 'transfer'),
      event(TOKEN, [sym('error'), contractError(10)]),
      event(POOL, [sym('error'), contractError(10)]),
    ];
    expect(poolErrorFrom({ diagnosticEventsXdr: events })).toEqual({
      code: 10,
      name: 'TokenBalance',
    });
  });
});
