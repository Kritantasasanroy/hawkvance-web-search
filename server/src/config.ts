import { z } from 'zod';

const list = z
  .string()
  .default('')
  .transform((value) =>
    value
      .split(',')
      .map((entry) => entry.trim().toLowerCase())
      .filter((entry) => entry.length > 0),
  );

const whole = (fallback: number, least = 0) => z.coerce.number().int().min(least).default(fallback);

/// Everything the server reads from its environment, checked once at start. See
/// docs/configuration.md for what each one does.
const environmentSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().default('0.0.0.0'),
    PORT: whole(3000, 1),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    DATABASE_URL: z.string().url(),
    DATABASE_POOL_SIZE: whole(10, 1),
    SEARXNG_URL: z.string().url().default('http://localhost:8888'),

    OIDC_ISSUER: z.string().url().optional(),
    OIDC_AUDIENCE: z.string().min(1).optional(),
    OIDC_JWKS_URL: z.string().url().optional(),

    ADMIN_EMAILS: list,
    UNLIMITED_EMAILS: list,
    DAILY_CREDITS: whole(1_000, 1),
    MONTHLY_CREDITS: whole(30_000, 1),
    MAX_KEYS_PER_ACCOUNT: whole(10, 1),
    NEW_ACCOUNTS_PER_ADDRESS_PER_DAY: whole(3, 1),
    REQUESTS_PER_MINUTE: whole(60, 1),
    ADDRESS_HASH_SECRET: z.string().min(16, 'set ADDRESS_HASH_SECRET to at least 16 random characters'),
    TRUSTED_PROXY_HOPS: whole(0),
    CONTACT_EMAIL: z.string().email().optional(),
  })
  .refine((environment) => (environment.OIDC_ISSUER === undefined) === (environment.OIDC_AUDIENCE === undefined), {
    message: 'set OIDC_ISSUER and OIDC_AUDIENCE together, or neither',
    path: ['OIDC_ISSUER'],
  });

export type Environment = z.infer<typeof environmentSchema>;

/// The credits policy: how much each account may spend, and who has no limit.
export type AllowancePolicy = {
  readonly daily: number;
  readonly monthly: number;
  readonly unlimitedEmails: ReadonlyArray<string>;
  readonly keysPerAccount: number;
  readonly newAccountsPerAddressPerDay: number;
};

export class Configuration {
  private constructor(readonly environment: Environment) {}

  static from(source: Record<string, string | undefined>): Configuration {
    // An empty value means unset: Docker Compose passes `${NAME:-}` through as ''.
    const given = Object.fromEntries(Object.entries(source).filter(([, value]) => value !== undefined && value.trim() !== ''));
    const parsed = environmentSchema.safeParse(given);
    if (!parsed.success) {
      const problems = parsed.error.issues.map((issue) => `  ${issue.path.join('.')}: ${issue.message}`).join('\n');
      throw new Error(`The configuration is not valid:\n${problems}`);
    }
    return new Configuration(parsed.data);
  }

  /// Sign-in (the console) is on only when an OpenID Connect provider is configured. Without
  /// one, the API still works with keys made by `pnpm keys:create`.
  get signIn(): { issuer: string; audience: string; jwksUrl: string } | null {
    const { OIDC_ISSUER, OIDC_AUDIENCE, OIDC_JWKS_URL } = this.environment;
    if (OIDC_ISSUER === undefined || OIDC_AUDIENCE === undefined) {
      return null;
    }
    return {
      issuer: OIDC_ISSUER.replace(/\/+$/, ''),
      audience: OIDC_AUDIENCE,
      jwksUrl: OIDC_JWKS_URL ?? `${OIDC_ISSUER.replace(/\/+$/, '')}/.well-known/jwks.json`,
    };
  }

  get allowance(): AllowancePolicy {
    const environment = this.environment;
    return {
      daily: environment.DAILY_CREDITS,
      monthly: environment.MONTHLY_CREDITS,
      unlimitedEmails: environment.UNLIMITED_EMAILS,
      keysPerAccount: environment.MAX_KEYS_PER_ACCOUNT,
      newAccountsPerAddressPerDay: environment.NEW_ACCOUNTS_PER_ADDRESS_PER_DAY,
    };
  }
}
