import { FeeBumpTransaction, Keypair, Transaction, TransactionBuilder } from '@stellar/stellar-sdk';
import { forbidden, invalid } from '@/lib/errors';

/**
 * Parses a transaction the caller's wallet signed and checks the parts every
 * gateway relies on: a plain transaction (the API adds any fee bump), the
 * caller as source and a valid signature of the caller. Every operation runs
 * as the caller, except a `beginSponsoringFutureReserves` of the API's
 * `sponsor` for the caller (the sponsored trustline, which the sponsor signed
 * when the API prepared it).
 */
export function parseSignedTx(
  xdr: string,
  networkPassphrase: string,
  caller: string,
  sponsor?: string,
): Transaction {
  let parsed: Transaction | FeeBumpTransaction;
  try {
    parsed = TransactionBuilder.fromXDR(xdr, networkPassphrase);
  } catch {
    throw invalid('xdr: not a transaction envelope');
  }
  if (parsed instanceof FeeBumpTransaction)
    throw invalid('xdr: fee bump transactions are not accepted');
  const tx = parsed;
  if (tx.source !== caller) throw forbidden('the transaction source must be your account');
  if (!isSignedBy(tx, caller)) throw forbidden('the transaction is not signed by your account');
  for (const op of tx.operations) {
    const sponsoring =
      sponsor !== undefined &&
      op.type === 'beginSponsoringFutureReserves' &&
      op.source === sponsor &&
      op.sponsoredId === caller;
    if (op.source && op.source !== caller && !sponsoring) {
      throw forbidden('operations must run as your account');
    }
  }
  return tx;
}

export function isSignedBy(tx: Transaction, address: string): boolean {
  const keypair = Keypair.fromPublicKey(address);
  const hint = keypair.signatureHint();
  const hash = tx.hash();
  return tx.signatures.some(
    (s) =>
      Buffer.from(s.hint.toBytes()).equals(Buffer.from(hint)) &&
      keypair.verify(hash, s.signature.toBytes()),
  );
}
