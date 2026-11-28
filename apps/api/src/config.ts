import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Keypair, Networks, StrKey } from '@stellar/stellar-sdk';
import { z } from 'zod';

/**
 * The API's configuration: environment variables (see `.env.example`), with
 * the chain settings falling back to `.data/chain.json` (written by
 * `npm run chain:setup`). Secrets the developer did not set (the JWT secret,
 * the SEP-10 signing key) are generated once and kept in `.data/`, so a
 * restart never logs anyone out.
 */

/** `apps/api`, from `src/config.ts` (tsx, vitest) and `dist/config.js` (node). */
export const API_ROOT = fileURLToPath(new URL('..', import.meta.url));

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== '' ? v.trim() : undefined));
const list = z
  .string()
  .optional()
  .transform((v) =>
    (v ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
const bool = (fallback: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? fallback : /^(1|true|yes|on)$/i.test(v)));

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(0).max(65535).default(4320),
  LOG_LEVEL: z.string().default('info'),
  DATA_DIR: optionalString,
  WEB_DIR: optionalString,
  DATABASE_URL: optionalString,
  CORS_ORIGINS: list,
  TRUST_PROXY: bool(false),
  JWT_SECRET: optionalString,
  WEB_AUTH_SECRET: optionalString,
  HOME_DOMAIN: z.string().default('und3r.app'),
  WEB_AUTH_DOMAIN: optionalString,
  ADMIN_ADDRESSES: list,
  CHAIN: z.enum(['stellar', 'fake']).optional(),
  STELLAR_NETWORK: z.enum(['testnet', 'public']).optional(),
  NETWORK_PASSPHRASE: optionalString,
  RPC_URL: optionalString,
  HORIZON_URL: optionalString,
  FRIENDBOT_URL: optionalString,
  CONTRACT_ID: optionalString,
  TOKEN_CONTRACT_ID: optionalString,
  TOKEN_CODE: optionalString,
  TOKEN_ISSUER: optionalString,
  ADMIN_SECRET: optionalString,
  SPONSOR_SECRET: optionalString,
  FAUCET_SECRET: optionalString,
  FAUCET_AMOUNT: z.coerce.number().int().min(1).max(1_000_000).default(1000),
  SCHEDULER_INTERVAL_MS: z.coerce.number().int().min(250).default(10_000),
  SCHEDULER_ENABLED: bool(true),
  RATE_LIMIT_AUTH_PER_MINUTE: z.coerce.number().int().min(1).default(30),
  RATE_LIMIT_FAUCET_PER_HOUR: z.coerce.number().int().min(1).default(10),
  RATE_LIMIT_TX_PER_MINUTE: z.coerce.number().int().min(1).default(30),
});

/** `.data/chain.json`, written by `scripts/chain-setup.ts`. */
export const chainFileSchema = z.object({
  network: z.enum(['testnet', 'public']),
  networkPassphrase: z.string(),
  rpcUrl: z.string(),
  horizonUrl: z.string(),
  contractId: z.string(),
  wasmHash: z.string().optional(),
  token: z.object({ contractId: z.string(), code: z.string(), issuer: z.string() }),
  accounts: z.object({
    admin: z.object({ publicKey: z.string(), secret: z.string() }),
    treasury: z.object({ publicKey: z.string(), secret: z.string() }),
    sponsor: z.object({ publicKey: z.string(), secret: z.string() }).optional(),
    issuer: z.object({ publicKey: z.string(), secret: z.string() }),
  }),
});
export type ChainFile = z.infer<typeof chainFileSchema>;

export interface StellarSettings {
  network: 'testnet' | 'public';
  networkPassphrase: string;
  rpcUrl: string;
  horizonUrl: string;
  /** Friendbot (testnet only); null disables account funding. */
  friendbotUrl: string | null;
  contractId: string;
  token: { contractId: string; code: string; issuer: string };
  adminSecret: string;
  sponsorSecret: string | null;
  /** Issuer of the dev token: pays the faucet (testnet only). */
  faucetSecret: string | null;
  /** Whole tokens the faucet sends. */
  faucetAmountUsd: number;
}

export interface Config {
  env: 'development' | 'production' | 'test';
  host: string;
  port: number;
  logLevel: string;
  trustProxy: boolean;
  dataDir: string;
  /** The web app's build, served on the API's origin (production); null in development. */
  webDir: string | null;
  /** Postgres URL; PGlite in `dataDir/pglite` when null. */
  databaseUrl: string | null;
  /** Allowed origins; `true` reflects any origin (development default). */
  corsOrigins: string[] | true;
  jwtSecret: Uint8Array;
  webAuthSecret: string;
  homeDomain: string;
  webAuthDomain: string;
  adminAddresses: string[];
  chain: { mode: 'fake'; networkPassphrase: string } | ({ mode: 'stellar' } & StellarSettings);
  faucetAmountUsd: number;
  schedulerIntervalMs: number;
  schedulerEnabled: boolean;
  rateLimits: { authPerMinute: number; faucetPerHour: number; txPerMinute: number };
}

const NETWORK_DEFAULTS = {
  testnet: {
    passphrase: Networks.TESTNET,
    rpcUrl: 'https://soroban-testnet.stellar.org',
    horizonUrl: 'https://horizon-testnet.stellar.org',
    friendbotUrl: 'https://friendbot.stellar.org',
  },
  public: {
    passphrase: Networks.PUBLIC,
    rpcUrl: 'https://mainnet.sorobanrpc.com',
    horizonUrl: 'https://horizon.stellar.org',
    friendbotUrl: null,
  },
} as const;

export function loadConfig(environment: NodeJS.ProcessEnv = process.env): Config {
  const env = envSchema.parse(environment);
  const dataDir = env.DATA_DIR ?? join(API_ROOT, '.data');
  mkdirSync(dataDir, { recursive: true });

  const jwtSecret =
    env.JWT_SECRET ??
    persistedSecret(join(dataDir, 'jwt-secret'), () => randomBytes(32).toString('hex'));
  const webAuthSecret =
    env.WEB_AUTH_SECRET ??
    persistedSecret(join(dataDir, 'web-auth-secret'), () => Keypair.random().secret());
  if (!StrKey.isValidEd25519SecretSeed(webAuthSecret)) {
    throw new Error('WEB_AUTH_SECRET: not a Stellar secret key (S...)');
  }

  const chainFile = readChainFile(join(dataDir, 'chain.json'));
  const mode = env.CHAIN ?? (env.CONTRACT_ID || chainFile ? 'stellar' : 'fake');
  const network = env.STELLAR_NETWORK ?? chainFile?.network ?? 'testnet';
  const defaults = NETWORK_DEFAULTS[network];
  const networkPassphrase =
    env.NETWORK_PASSPHRASE ?? chainFile?.networkPassphrase ?? defaults.passphrase;

  let chain: Config['chain'];
  if (mode === 'fake') {
    chain = { mode: 'fake', networkPassphrase };
  } else {
    const contractId = env.CONTRACT_ID ?? chainFile?.contractId;
    const tokenContractId = env.TOKEN_CONTRACT_ID ?? chainFile?.token.contractId;
    const tokenIssuer = env.TOKEN_ISSUER ?? chainFile?.token.issuer;
    const adminSecret = env.ADMIN_SECRET ?? chainFile?.accounts.admin.secret;
    const missing = Object.entries({
      CONTRACT_ID: contractId,
      TOKEN_CONTRACT_ID: tokenContractId,
      TOKEN_ISSUER: tokenIssuer,
      ADMIN_SECRET: adminSecret,
    })
      .filter(([, v]) => !v)
      .map(([k]) => k);
    if (missing.length > 0) {
      throw new Error(
        `CHAIN=stellar needs ${missing.join(', ')} (or run \`npm run chain:setup\`), or use CHAIN=fake`,
      );
    }
    chain = {
      mode: 'stellar',
      network,
      networkPassphrase,
      rpcUrl: env.RPC_URL ?? chainFile?.rpcUrl ?? defaults.rpcUrl,
      horizonUrl: env.HORIZON_URL ?? chainFile?.horizonUrl ?? defaults.horizonUrl,
      friendbotUrl: env.FRIENDBOT_URL ?? defaults.friendbotUrl,
      contractId: contractId!,
      token: {
        contractId: tokenContractId!,
        code: env.TOKEN_CODE ?? chainFile?.token.code ?? 'USDC',
        issuer: tokenIssuer!,
      },
      adminSecret: adminSecret!,
      sponsorSecret: env.SPONSOR_SECRET ?? chainFile?.accounts.sponsor?.secret ?? null,
      faucetSecret:
        network === 'testnet'
          ? (env.FAUCET_SECRET ?? chainFile?.accounts.issuer.secret ?? null)
          : null,
      faucetAmountUsd: env.FAUCET_AMOUNT,
    };
  }

  return {
    env: env.NODE_ENV,
    host: env.HOST,
    port: env.PORT,
    logLevel: env.LOG_LEVEL,
    trustProxy: env.TRUST_PROXY,
    dataDir,
    webDir: env.WEB_DIR ?? null,
    databaseUrl: env.DATABASE_URL ?? null,
    corsOrigins: env.CORS_ORIGINS.length > 0 ? env.CORS_ORIGINS : true,
    jwtSecret: new TextEncoder().encode(jwtSecret),
    webAuthSecret,
    homeDomain: env.HOME_DOMAIN,
    webAuthDomain: env.WEB_AUTH_DOMAIN ?? env.HOME_DOMAIN,
    adminAddresses: env.ADMIN_ADDRESSES,
    chain,
    faucetAmountUsd: env.FAUCET_AMOUNT,
    schedulerIntervalMs: env.SCHEDULER_INTERVAL_MS,
    schedulerEnabled: env.SCHEDULER_ENABLED,
    rateLimits: {
      authPerMinute: env.RATE_LIMIT_AUTH_PER_MINUTE,
      faucetPerHour: env.RATE_LIMIT_FAUCET_PER_HOUR,
      txPerMinute: env.RATE_LIMIT_TX_PER_MINUTE,
    },
  };
}

export function readChainFile(path: string): ChainFile | null {
  if (!existsSync(path)) return null;
  return chainFileSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
}

function persistedSecret(path: string, generate: () => string): string {
  if (existsSync(path)) {
    const value = readFileSync(path, 'utf8').trim();
    if (value) return value;
  }
  const value = generate();
  writeFileSync(path, `${value}\n`, { mode: 0o600 });
  return value;
}
