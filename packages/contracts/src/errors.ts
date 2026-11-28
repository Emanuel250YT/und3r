import { StrKey, xdr } from '@stellar/stellar-sdk';
import { POOL_ERRORS } from '@/pool.artifact';

/**
 * Naming the errors of failed pool calls. A contract error reaches a client
 * as `Error(Contract, #n)`: in a simulation's error text, in the diagnostic
 * events of a simulation or a failed transaction, or as an `ScVal` error.
 */

/** The pool error with code `code`, by its name in the contract. */
export function poolErrorName(code: number): string | undefined {
  return (POOL_ERRORS as Readonly<Record<number, string>>)[code];
}

/**
 * The Stellar Asset Contract's own errors (soroban-env-host `ContractError`),
 * named with a `Token` prefix so they never read as the pool's: code 10 from
 * the token is a short balance, not the pool's `UserCapExceeded`.
 */
export const TOKEN_ERRORS: Readonly<Record<number, string>> = {
  1: 'TokenInternalError',
  2: 'TokenOperationNotSupported',
  3: 'TokenAlreadyInitialized',
  4: 'TokenUnauthorized',
  5: 'TokenAuthentication',
  6: 'TokenAccountMissing',
  7: 'TokenAccountIsNotClassic',
  8: 'TokenNegativeAmount',
  9: 'TokenAllowance',
  10: 'TokenBalance',
  11: 'TokenBalanceDeauthorized',
  12: 'TokenOverflow',
  13: 'TokenTrustlineMissing',
};

export interface PoolError {
  code: number;
  /** The pool's error name, or a `Token...` name when the token raised it. */
  name: string;
}

const CONTRACT_ERROR = /Error\(Contract, #(\d+)\)/;
/** A diagnostic event line of an RPC error text. */
const EVENT_LINE =
  /contract:(C[A-Z2-7]{55}), topics:\[(?:error|"error"), Error\(Contract, #(\d+)\)\]/g;
const CALL_LINE = /topics:\[(?:fn_call|"fn_call"), (?:Bytes\()?([0-9a-f]{64}|C[A-Z2-7]{55})/g;

interface Found {
  /** Contract errors in the order they were raised, with the contract that raised each. */
  raised: { code: number; contract?: string }[];
  /** Contracts called, in call order (the first is the one the transaction invoked). */
  called: string[];
  /** A bare `Error(Contract, #n)` with no event around it. */
  bare?: number;
}

function contractOf(bytes: Uint8Array | string): string {
  return typeof bytes === 'string' && bytes.startsWith('C')
    ? bytes
    : StrKey.encodeContract(Buffer.from(bytes as string, 'hex'));
}

function fromText(text: string, found: Found): void {
  // an event log is printed newest first
  const lines = [...text.matchAll(EVENT_LINE)].reverse();
  for (const m of lines) found.raised.push({ code: Number(m[2]), contract: m[1] });
  const calls = [...text.matchAll(CALL_LINE)].reverse();
  for (const m of calls) found.called.push(contractOf(m[1]));
  const bare = CONTRACT_ERROR.exec(text);
  if (bare && found.bare === undefined) found.bare = Number(bare[1]);
}

function contractCode(v: xdr.ScVal | undefined): number | undefined {
  if (v?.type !== 'scvError') return undefined;
  return v.error.type === 'sceContract' ? v.error.contractCode : undefined;
}

function fromEvent(event: xdr.DiagnosticEvent, found: Found): void {
  const body = event.event.body;
  if (body.type !== 'v0') return;
  const [first, second] = body.v0.topics;
  const name = first?.type === 'scvSymbol' ? first.sym.toString() : undefined;
  const id = event.event.contractId;
  const contract = id ? StrKey.encodeContract(Buffer.from(id.toBytes())) : undefined;
  if (name === 'fn_call' && second?.type === 'scvBytes') {
    found.called.push(contractOf(Buffer.from(second.bytes.toBytes()).toString('hex')));
  }
  if (name === 'error') {
    const code = contractCode(second) ?? contractCode(body.v0.data);
    if (code !== undefined) found.raised.push({ code, contract });
  }
}

function walk(value: unknown, found: Found, depth: number, seen: Set<object>): void {
  if (depth > 10 || value === null || value === undefined) return;
  if (typeof value === 'string') return fromText(value, found);
  if (typeof value !== 'object' || ArrayBuffer.isView(value)) return;
  if (seen.has(value)) return;
  seen.add(value);
  if (value instanceof xdr.DiagnosticEvent) return fromEvent(value, found);
  if (xdr.ScVal.is(value)) {
    const code = contractCode(value);
    if (code !== undefined && found.bare === undefined) found.bare = code;
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) walk(item, found, depth + 1, seen);
    return;
  }
  if (value instanceof Error) {
    walk(value.message, found, depth + 1, seen);
    walk(value.cause, found, depth + 1, seen);
  }
  for (const item of Object.values(value)) walk(item, found, depth + 1, seen);
}

/**
 * Finds `Error(Contract, #n)` in an RPC simulation or submission error (an
 * `Error` and its `cause`, a simulation response, a failed transaction
 * response, diagnostic events or plain text) and names it. An error the
 * token raised under the pool's call is named from `TOKEN_ERRORS`. Answers
 * undefined when there is no contract error.
 */
export function poolErrorFrom(err: unknown): PoolError | undefined {
  const found: Found = { raised: [], called: [] };
  walk(err, found, 0, new Set());
  const origin = found.raised[0];
  if (origin) {
    const top = found.called[0];
    const foreign = origin.contract !== undefined && top !== undefined && origin.contract !== top;
    const name = foreign ? TOKEN_ERRORS[origin.code] : poolErrorName(origin.code);
    return { code: origin.code, name: name ?? `ContractError${origin.code}` };
  }
  if (found.bare === undefined) return undefined;
  return {
    code: found.bare,
    name: poolErrorName(found.bare) ?? `ContractError${found.bare}`,
  };
}
