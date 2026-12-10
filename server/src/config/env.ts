import { z } from 'zod';

/**
 * Environment validation. Parsed once at boot; any problem stops the process
 * with a list of the offending variable names (never their values).
 * Local values go in server/.env.local (git-ignored). See server/.env.example.
 */

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
/** Headers a trusted edge sets to the visitor's IP, overwriting any value the client sent. */
const CLIENT_IP_HEADERS = ['cf-connecting-ip'] as const;
export type ClientIpHeader = (typeof CLIENT_IP_HEADERS)[number];

const origin = z.url({ protocol: /^https?$/ }).refine((value) => new URL(value).origin === value, {
  error: 'Each origin must look like https://example.com (no path or trailing slash).',
});

/** Cloudflare R2 (profile photos). All five together, or none (photos switched off). */
const R2_KEYS = [
  'R2_ACCOUNT_ID',
  'R2_ACCESS_KEY_ID',
  'R2_SECRET_ACCESS_KEY',
  'R2_BUCKET',
  'R2_PUBLIC_BASE_URL',
] as const;

const r2Shape = {
  /** Cloudflare Dashboard > R2 > Account ID (32 hex characters). Not a secret. */
  R2_ACCOUNT_ID: z
    .string()
    .regex(/^[0-9a-f]{32}$/, { error: 'Must be the 32-character Cloudflare account ID.' })
    .optional(),
  /** SECRET pair from an R2 API token scoped to the bucket (Object Read & Write). */
  R2_ACCESS_KEY_ID: z.string().min(16).optional(),
  R2_SECRET_ACCESS_KEY: z.string().min(32).optional(),
  R2_BUCKET: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/, { error: 'Must be an R2 bucket name.' })
    .optional(),
  /** The bucket's public URL (r2.dev or a custom domain), e.g. https://pub-….r2.dev. */
  R2_PUBLIC_BASE_URL: z
    .url({ protocol: /^https$/, error: 'Must be an https:// URL.' })
    .transform((value) => value.replace(/\/+$/, ''))
    .optional(),
};

const databaseShape = {
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/, error: 'Must be a postgres:// URL.' }),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  DATABASE_SSL_CA_PATH: z.string().optional(),
};

/** Database rules that span variables; shared by both schemas. */
function checkDatabaseEnv(
  env: { NODE_ENV: string; DATABASE_URL: string; DATABASE_SSL_CA_PATH?: string | undefined },
  ctx: z.RefinementCtx,
): void {
  if (env.DATABASE_SSL_CA_PATH !== undefined && /[?&]sslmode=/.test(env.DATABASE_URL)) {
    ctx.addIssue({
      code: 'custom',
      path: ['DATABASE_URL'],
      message: 'Remove sslmode from DATABASE_URL when DATABASE_SSL_CA_PATH is set.',
    });
  }
  if (env.NODE_ENV === 'production' && env.DATABASE_SSL_CA_PATH === undefined) {
    ctx.addIssue({
      code: 'custom',
      path: ['DATABASE_SSL_CA_PATH'],
      message: 'Required in production so the database certificate is verified.',
    });
  }
}

const databaseSchema = z.object(databaseShape).superRefine(checkDatabaseEnv);

const serverSchema = z
  .object({
    ...databaseShape,
    HOST: z.string().min(1).default('127.0.0.1'),
    PORT: z.coerce.number().int().min(1).max(65_535).default(3001),
    LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
    /** Number of reverse proxies in front of the API (for client IPs and rate limits). */
    TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
    /**
     * Behind Cloudflare (Render is): read the visitor's IP from this header for rate limits,
     * because the proxy chain in X-Forwarded-For has no fixed length there.
     */
    CLIENT_IP_HEADER: z.enum(CLIENT_IP_HEADERS).optional(),
    CORS_ORIGINS: z
      .string()
      .default('')
      .transform((value) =>
        value
          .split(',')
          .map((part) => part.trim())
          .filter(Boolean),
      )
      .pipe(z.array(origin)),
    SUPABASE_URL: z.url({ protocol: /^https?$/ }).transform((value) => value.replace(/\/+$/, '')),
    SUPABASE_SECRET_KEY: z
      .string()
      .min(20)
      .refine((key) => !key.startsWith('sb_publishable_'), {
        error: 'This is the publishable key. The server needs the secret key (sb_secret_...).',
      }),
    ...r2Shape,
  })
  .superRefine((env, ctx) => {
    checkDatabaseEnv(env, ctx);
    // Half a configuration would fail on the first upload; say so at boot instead.
    const missing = R2_KEYS.filter((key) => env[key] === undefined);
    if (missing.length > 0 && missing.length < R2_KEYS.length) {
      for (const key of missing) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: 'Set all five R2_* variables, or none (profile photos are then off).',
        });
      }
    }
    if (env.NODE_ENV === 'production' && !env.SUPABASE_URL.startsWith('https://')) {
      ctx.addIssue({ code: 'custom', path: ['SUPABASE_URL'], message: 'Must be https.' });
    }
    // In production the site (Vercel) calls the API (Render) from another origin.
    if (env.NODE_ENV === 'production' && env.CORS_ORIGINS.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['CORS_ORIGINS'],
        message:
          'Required in production: the site origin(s), e.g. https://the-blue-bridge.vercel.app.',
      });
    }
    if (env.NODE_ENV === 'production' && env.CORS_ORIGINS.some((o) => !o.startsWith('https://'))) {
      ctx.addIssue({
        code: 'custom',
        path: ['CORS_ORIGINS'],
        message: 'Must be https in production.',
      });
    }
  });

export interface DatabaseConfig {
  url: string;
  poolMax: number;
  sslCaPath?: string;
}

export interface ServerConfig {
  env: 'development' | 'test' | 'production';
  host: string;
  port: number;
  logLevel: (typeof LOG_LEVELS)[number];
  trustProxy: number;
  clientIpHeader: ClientIpHeader | null;
  corsOrigins: string[];
  database: DatabaseConfig;
  supabase: { url: string; secretKey: string };
  /** Null when the R2_* variables are unset: profile photos are then switched off. */
  r2: R2Config | null;
}

export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  /** No trailing slash. */
  publicBaseUrl: string;
}

type Env = Record<string, string | undefined>;

export function loadServerConfig(env: Env = process.env): ServerConfig {
  const parsed = parseOrThrow(serverSchema, env);
  return {
    env: parsed.NODE_ENV,
    host: parsed.HOST,
    port: parsed.PORT,
    logLevel: parsed.LOG_LEVEL,
    trustProxy: parsed.TRUST_PROXY,
    clientIpHeader: parsed.CLIENT_IP_HEADER ?? null,
    corsOrigins: parsed.CORS_ORIGINS,
    database: toDatabaseConfig(parsed),
    supabase: { url: parsed.SUPABASE_URL, secretKey: parsed.SUPABASE_SECRET_KEY },
    r2: toR2Config(parsed),
  };
}

function toR2Config(parsed: z.output<typeof serverSchema>): R2Config | null {
  const {
    R2_ACCOUNT_ID: accountId,
    R2_ACCESS_KEY_ID: accessKeyId,
    R2_SECRET_ACCESS_KEY: secretAccessKey,
    R2_BUCKET: bucket,
    R2_PUBLIC_BASE_URL: publicBaseUrl,
  } = parsed;
  if (
    accountId === undefined ||
    accessKeyId === undefined ||
    secretAccessKey === undefined ||
    bucket === undefined ||
    publicBaseUrl === undefined
  ) {
    return null;
  }
  return { accountId, accessKeyId, secretAccessKey, bucket, publicBaseUrl };
}

/** For the migrate and seed scripts, which need only the database. */
export function loadDatabaseConfig(env: Env = process.env): DatabaseConfig {
  return toDatabaseConfig(parseOrThrow(databaseSchema, env));
}

function toDatabaseConfig(parsed: z.output<typeof databaseSchema>): DatabaseConfig {
  return {
    url: parsed.DATABASE_URL,
    poolMax: parsed.DATABASE_POOL_MAX,
    ...(parsed.DATABASE_SSL_CA_PATH !== undefined && { sslCaPath: parsed.DATABASE_SSL_CA_PATH }),
  };
}

function parseOrThrow<T extends z.ZodType>(schema: T, env: Env): z.output<T> {
  // Treat `NAME=` (empty) the same as unset, so .env.example placeholders behave.
  const present = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ''));
  const result = schema.safeParse(present);
  if (result.success) return result.data;
  const lines = result.error.issues.map(
    (issue) => `  ${issue.path.map(String).join('.') || '(env)'}: ${issue.message}`,
  );
  throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
}
