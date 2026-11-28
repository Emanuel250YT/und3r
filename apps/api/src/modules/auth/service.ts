import { Keypair, StrKey, WebAuth } from '@stellar/stellar-sdk';
import type { Challenge, Session } from '@und3r/core';
import { jwtVerify, SignJWT } from 'jose';
import type { Db } from '@/db/client';
import type { UserRow } from '@/db/schema';
import type { Clock } from '@/lib/clock';
import { invalid, unauthorized } from '@/lib/errors';
import { newId } from '@/lib/ids';
import { toMe } from '@/modules/dto';
import {
  findUserByAddress,
  findUserById,
  insertUser,
  updateUser,
} from '@/modules/users/repository';

const SESSION_SECONDS = 30 * 24 * 3600;
const CHALLENGE_SECONDS = 300;

export interface AuthSettings {
  jwtSecret: Uint8Array;
  webAuthSecret: string;
  homeDomain: string;
  webAuthDomain: string;
  networkPassphrase: string;
  adminAddresses: readonly string[];
}

/** SEP-10 sign-in and the API's session tokens. */
export class AuthService {
  private readonly serverKeypair: Keypair;
  private readonly admins: Set<string>;

  constructor(
    private readonly db: Db,
    private readonly settings: AuthSettings,
    private readonly clock: Clock,
  ) {
    this.serverKeypair = Keypair.fromSecret(settings.webAuthSecret);
    this.admins = new Set(settings.adminAddresses);
  }

  /** The SEP-10 server account (the challenge's source). */
  get serverAccount(): string {
    return this.serverKeypair.publicKey();
  }

  challenge(address: string): Challenge {
    if (!StrKey.isValidEd25519PublicKey(address)) throw invalid('address: not a Stellar account');
    const transaction = WebAuth.buildChallengeTx(
      this.serverKeypair,
      address,
      this.settings.homeDomain,
      CHALLENGE_SECONDS,
      this.settings.networkPassphrase,
      this.settings.webAuthDomain,
    );
    return { transaction, networkPassphrase: this.settings.networkPassphrase };
  }

  async verify(transaction: string): Promise<Session> {
    const { homeDomain, webAuthDomain, networkPassphrase } = this.settings;
    let address: string;
    try {
      const read = WebAuth.readChallengeTx(
        transaction,
        this.serverAccount,
        networkPassphrase,
        homeDomain,
        webAuthDomain,
      );
      address = read.clientAccountID;
      WebAuth.verifyChallengeTxSigners(
        transaction,
        this.serverAccount,
        networkPassphrase,
        [address],
        homeDomain,
        webAuthDomain,
      );
    } catch (err) {
      throw unauthorized(`invalid challenge: ${(err as Error).message}`);
    }
    if (!StrKey.isValidEd25519PublicKey(address)) {
      throw unauthorized('sign in with a regular (G...) account');
    }
    const user = await this.upsertUser(address);
    return { token: await this.issueToken(user), user: toMe(user) };
  }

  /** The user behind a session token, or null when the token is invalid or expired. */
  async authenticate(token: string): Promise<UserRow | null> {
    try {
      const { payload } = await jwtVerify(token, this.settings.jwtSecret, {
        algorithms: ['HS256'],
        currentDate: this.clock.now(),
      });
      if (typeof payload.sub !== 'string') return null;
      const user = await findUserById(this.db, payload.sub);
      // ADMIN_ADDRESSES is the source of truth: a removed admin loses the role on the next request.
      const role = this.roleOf(user?.address ?? '');
      if (!user || user.role === role) return user;
      return await updateUser(this.db, user.id, { role });
    } catch {
      return null;
    }
  }

  async issueToken(user: UserRow): Promise<string> {
    const now = Math.floor(this.clock.now().getTime() / 1000);
    return new SignJWT({ addr: user.address })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.id)
      .setIssuedAt(now)
      .setExpirationTime(now + SESSION_SECONDS)
      .sign(this.settings.jwtSecret);
  }

  private roleOf(address: string): UserRow['role'] {
    return this.admins.has(address) ? 'admin' : 'user';
  }

  private async upsertUser(address: string): Promise<UserRow> {
    const role = this.roleOf(address);
    const existing = await findUserByAddress(this.db, address);
    if (existing) {
      return existing.role === role ? existing : updateUser(this.db, existing.id, { role });
    }
    const created = await insertUser(this.db, {
      id: newId(),
      address,
      role,
      createdAt: this.clock.now(),
    });
    // A concurrent first sign-in may have created it in between.
    return created ?? (await findUserByAddress(this.db, address))!;
  }
}
