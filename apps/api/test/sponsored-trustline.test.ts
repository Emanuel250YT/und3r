import {
  Account,
  Asset,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  xdr,
} from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { parseSignedTx } from '@/chain/signed-tx';
import { describeResult, sponsoredFeeCeiling } from '@/chain/stellar-gateway';

const PASSPHRASE = Networks.TESTNET;
const user = Keypair.random();
const sponsor = Keypair.random();
const stranger = Keypair.random();
const asset = new Asset('USDC', Keypair.random().publicKey());

function sponsoredTrustline(sponsorKey: string) {
  const tx = new TransactionBuilder(new Account(user.publicKey(), '1'), {
    fee: '100',
    networkPassphrase: PASSPHRASE,
  })
    .addOperation(
      Operation.beginSponsoringFutureReserves({
        sponsoredId: user.publicKey(),
        source: sponsorKey,
      }),
    )
    .addOperation(Operation.changeTrust({ asset }))
    .addOperation(Operation.endSponsoringFutureReserves({}))
    .setTimeout(300)
    .build();
  tx.sign(user);
  return tx.toXdr();
}

describe('sponsored trustline', () => {
  it('accepts the API sponsor opening a sponsorship for the caller', () => {
    const tx = parseSignedTx(
      sponsoredTrustline(sponsor.publicKey()),
      PASSPHRASE,
      user.publicKey(),
      sponsor.publicKey(),
    );
    expect(tx.operations.map((op) => op.type)).toEqual([
      'beginSponsoringFutureReserves',
      'changeTrust',
      'endSponsoringFutureReserves',
    ]);
  });

  it('refuses a sponsorship opened by anyone else', () => {
    expect(() =>
      parseSignedTx(
        sponsoredTrustline(stranger.publicKey()),
        PASSPHRASE,
        user.publicKey(),
        sponsor.publicKey(),
      ),
    ).toThrow(/run as your account/);
  });

  it('refuses foreign operation sources when there is no sponsor', () => {
    expect(() =>
      parseSignedTx(sponsoredTrustline(sponsor.publicKey()), PASSPHRASE, user.publicKey()),
    ).toThrow(/run as your account/);
  });
});

describe('describeResult', () => {
  it('names the failing operation code', () => {
    const failed = xdr.TransactionResult.fromXDR(
      // the low_reserve refusal Stellar gave a Pollar wallet with no XLM of its own
      'AAAAAAAAAMj////zxSx12l4xhFi85OMGLTcv0tNDtq7E9bDlpHW8Pw+nZHoAAAAAAAAAAP////8AAAABAAAAAAAAAAb////8AAAAAAAAAAA=',
      'base64',
    );
    expect(describeResult(failed)).toBe('change_trust: low_reserve');
  });

  it('is empty for nothing', () => {
    expect(describeResult(undefined)).toBe('');
  });
});

describe('sponsored fee ceiling', () => {
  it('covers what the API prepares and refuses inflated bids', () => {
    // a sponsored trustline: three classic operations at the base fee
    expect(sponsoredFeeCeiling(3, null)).toBeGreaterThanOrEqual(300n);
    expect(1_000_000n > sponsoredFeeCeiling(3, null)).toBe(true);
    // a pool call simulated at 785,000 stroops of resources, prepared at 785,100
    expect(sponsoredFeeCeiling(1, 785_000n)).toBeGreaterThanOrEqual(785_100n);
    expect(100_000_000n > sponsoredFeeCeiling(1, 785_000n)).toBe(true);
  });
});
