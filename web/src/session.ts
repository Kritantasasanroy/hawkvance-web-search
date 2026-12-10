/// Signing in: an Amazon Cognito user pool's own JSON API, called from the page, with an app
/// client that has no secret (so nothing here needs hiding). The ID token lives only in memory;
/// the refresh token is kept in this browser so a reload does not sign the person out, and is
/// revoked on sign-out.

const region = import.meta.env.VITE_COGNITO_REGION ?? 'us-east-1';
const clientId = import.meta.env.VITE_COGNITO_CLIENT_ID ?? '';
const endpoint = `https://cognito-idp.${region}.amazonaws.com/`;
const remembered = 'web-search-refresh-token';

/// Cognito refused, in words the page can show.
export class SignInProblem extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'SignInProblem';
    this.code = code;
  }
}

type Tokens = { IdToken: string; RefreshToken?: string; ExpiresIn: number };

async function cognito<T>(action: string, body: Record<string, unknown>): Promise<T> {
  if (clientId === '') {
    throw new SignInProblem('NotConfigured', 'Sign-in is not set up on this site yet.');
  }
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-amz-json-1.1',
        'x-amz-target': `AWSCognitoIdentityProviderService.${action}`,
      },
      body: JSON.stringify({ ClientId: clientId, ...body }),
    });
  } catch {
    throw new SignInProblem('Network', 'Could not reach the sign-in service. Check your connection and try again.');
  }
  const payload = (await response.json().catch(() => ({}))) as T & { __type?: string; message?: string };
  if (!response.ok) {
    const code = (payload.__type ?? 'Unknown').split('#').pop() ?? 'Unknown';
    throw new SignInProblem(code, SignInWords.explain(code, payload.message, action));
  }
  return payload;
}

/// Cognito's error codes, said plainly.
export const SignInWords = {
  explain(code: string, fallback?: string, action = 'InitiateAuth'): string {
    switch (code) {
      case 'NotAuthorizedException':
      case 'UserNotFoundException':
        // Only a sign-in can fail on the password; anywhere else this means the site's sign-in
        // set-up refused, and saying "do not match" would send the person the wrong way.
        return action === 'InitiateAuth'
          ? 'That email and password do not match.'
          : 'This step could not be completed. Try again, and tell the site’s operator if it keeps happening.';
      case 'UsernameExistsException':
        return 'There is already an account with that email. Sign in instead, or reset the password.';
      case 'InvalidPasswordException':
        return 'Choose a password of at least 10 characters.';
      case 'CodeMismatchException':
        return 'That code is not right. Check the latest email and try again.';
      case 'ExpiredCodeException':
        return 'That code has expired. Ask for a new one.';
      case 'LimitExceededException':
      case 'TooManyRequestsException':
      case 'TooManyFailedAttemptsException':
        return 'Too many attempts. Wait a few minutes and try again.';
      case 'UserNotConfirmedException':
        return 'Confirm your email first: enter the code we sent you.';
      case 'InvalidParameterException':
        return fallback !== undefined && /email/i.test(fallback) ? 'Enter a valid email address.' : 'Check what you entered and try again.';
      case 'CodeDeliveryFailureException':
        return 'We could not send the email. Check the address and try again.';
      default:
        return fallback ?? 'Something went wrong. Try again.';
    }
  },
};

/// The signed-in person, as far as the page needs to know.
export type Person = { email: string };

function claimsOf(idToken: string): { email: string; exp: number } {
  const part = idToken.split('.')[1] ?? '';
  const bytes = Uint8Array.from(atob(part.replace(/-/g, '+').replace(/_/g, '/')), (character) => character.charCodeAt(0));
  const claims = JSON.parse(new TextDecoder().decode(bytes)) as { email?: string; exp?: number };
  return { email: claims.email ?? '', exp: claims.exp ?? 0 };
}

class SessionStore {
  private idToken: string | null = null;
  private expiresAt = 0;
  private listeners = new Set<(person: Person | null) => void>();

  get person(): Person | null {
    return this.idToken === null ? null : { email: claimsOf(this.idToken).email };
  }

  subscribe(listener: (person: Person | null) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private keep(tokens: Tokens): void {
    this.idToken = tokens.IdToken;
    this.expiresAt = Date.now() + (tokens.ExpiresIn - 60) * 1000;
    if (tokens.RefreshToken !== undefined) {
      localStorage.setItem(remembered, tokens.RefreshToken);
    }
    this.tell();
  }

  private tell(): void {
    for (const listener of this.listeners) {
      listener(this.person);
    }
  }

  async signIn(email: string, password: string): Promise<void> {
    const answer = await cognito<{ AuthenticationResult?: Tokens; ChallengeName?: string }>('InitiateAuth', {
      AuthFlow: 'USER_PASSWORD_AUTH',
      AuthParameters: { USERNAME: email.trim().toLowerCase(), PASSWORD: password },
    });
    if (answer.AuthenticationResult === undefined) {
      throw new SignInProblem(answer.ChallengeName ?? 'Challenge', 'This account needs a sign-in step this page does not support.');
    }
    this.keep(answer.AuthenticationResult);
  }

  async register(email: string, password: string): Promise<void> {
    await cognito('SignUp', {
      Username: email.trim().toLowerCase(),
      Password: password,
      UserAttributes: [{ Name: 'email', Value: email.trim().toLowerCase() }],
    });
  }

  async confirm(email: string, code: string): Promise<void> {
    await cognito('ConfirmSignUp', { Username: email.trim().toLowerCase(), ConfirmationCode: code.trim() });
  }

  async resendCode(email: string): Promise<void> {
    await cognito('ResendConfirmationCode', { Username: email.trim().toLowerCase() });
  }

  async forgotPassword(email: string): Promise<void> {
    await cognito('ForgotPassword', { Username: email.trim().toLowerCase() });
  }

  async resetPassword(email: string, code: string, password: string): Promise<void> {
    await cognito('ConfirmForgotPassword', { Username: email.trim().toLowerCase(), ConfirmationCode: code.trim(), Password: password });
  }

  /// A fresh ID token, refreshing it when it is about to run out; null when signed out.
  async token(): Promise<string | null> {
    if (this.idToken !== null && Date.now() < this.expiresAt) {
      return this.idToken;
    }
    const refreshToken = localStorage.getItem(remembered);
    if (refreshToken === null) {
      this.clear();
      return null;
    }
    try {
      const answer = await cognito<{ AuthenticationResult: Tokens }>('InitiateAuth', {
        AuthFlow: 'REFRESH_TOKEN_AUTH',
        AuthParameters: { REFRESH_TOKEN: refreshToken },
      });
      this.keep(answer.AuthenticationResult);
      return this.idToken;
    } catch (cause) {
      if (cause instanceof SignInProblem && cause.code === 'Network') {
        throw cause;
      }
      this.clear();
      return null;
    }
  }

  async signOut(): Promise<void> {
    const refreshToken = localStorage.getItem(remembered);
    this.clear();
    if (refreshToken !== null) {
      await cognito('RevokeToken', { Token: refreshToken }).catch(() => undefined);
    }
  }

  private clear(): void {
    localStorage.removeItem(remembered);
    const was = this.idToken;
    this.idToken = null;
    this.expiresAt = 0;
    if (was !== null) {
      this.tell();
    }
  }
}

export const session = new SessionStore();

/// False when the site was built without a Cognito app client.
export const signInConfigured = clientId !== '';
