import { createRemoteJWKSet, errors as joseErrors, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { z } from 'zod';

/// The token could not be trusted, and why (for the logs; the caller sees only a 401).
export class IdentityRejected extends Error {
  constructor(readonly reason: string) {
    super('Sign in again.');
    this.name = 'IdentityRejected';
  }
}

/// Who a verified ID token says the caller is.
export type Identity = { readonly subject: string; readonly email: string };

const claimsSchema = z.object({
  sub: z.string().min(1),
  email: z.string().email(),
  // Cognito writes this as a boolean or as the string "true".
  email_verified: z.union([z.boolean(), z.enum(['true', 'false'])]),
  token_use: z.string().optional(),
});

/// Verifies OpenID Connect ID tokens: the signature against the provider's published keys, the
/// issuer, the audience (this app's client), the expiry, and that the email was verified. An
/// unverified email is refused outright, since accounts, unlimited credits and admin rights all
/// follow from it.
export class IdentityVerifier {
  constructor(
    private readonly keys: JWTVerifyGetKey,
    private readonly issuer: string,
    private readonly audience: string,
  ) {}

  static remote(jwksUrl: string, issuer: string, audience: string): IdentityVerifier {
    return new IdentityVerifier(createRemoteJWKSet(new URL(jwksUrl)), issuer, audience);
  }

  async verify(token: string): Promise<Identity> {
    if (token.length === 0 || token.length > 8_192) {
      throw new IdentityRejected('no token');
    }
    let payload: unknown;
    try {
      ({ payload } = await jwtVerify(token, this.keys, {
        issuer: this.issuer,
        audience: this.audience,
        algorithms: ['RS256', 'ES256'],
        clockTolerance: 30,
      }));
    } catch (cause) {
      throw new IdentityRejected(cause instanceof joseErrors.JOSEError ? cause.code : 'unreadable token');
    }
    const claims = claimsSchema.safeParse(payload);
    if (!claims.success) {
      throw new IdentityRejected('missing claims');
    }
    if (claims.data.token_use !== undefined && claims.data.token_use !== 'id') {
      throw new IdentityRejected('not an ID token');
    }
    if (claims.data.email_verified !== true && claims.data.email_verified !== 'true') {
      throw new IdentityRejected('unverified email');
    }
    return { subject: claims.data.sub, email: claims.data.email.trim().toLowerCase() };
  }
}

/// The token in an `Authorization: Bearer …` header, or ''.
export function bearerToken(header: string | undefined): string {
  if (header === undefined) {
    return '';
  }
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match?.[1] ?? '';
}
