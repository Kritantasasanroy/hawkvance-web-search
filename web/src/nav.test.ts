import { describe, expect, it } from 'vitest';
import { routeFrom } from './nav.js';
import { SignInWords } from './session.js';

describe('routeFrom', () => {
  it('reads every page from the hash', () => {
    expect(routeFrom('')).toEqual({ page: 'home' });
    expect(routeFrom('#/docs')).toEqual({ page: 'docs' });
    expect(routeFrom('#/register')).toEqual({ page: 'auth', mode: 'register', email: '' });
    expect(routeFrom('#/verify?email=a%40b.test')).toEqual({ page: 'auth', mode: 'verify', email: 'a@b.test' });
    expect(routeFrom('#/console/keys')).toEqual({ page: 'console', tab: 'keys' });
    expect(routeFrom('#/console/admin')).toEqual({ page: 'console', tab: 'admin' });
  });

  it('falls back safely on anything unknown', () => {
    expect(routeFrom('#/console/<script>')).toEqual({ page: 'console', tab: 'overview' });
    expect(routeFrom('#/nowhere')).toEqual({ page: 'home' });
  });
});

describe('SignInWords', () => {
  it('blames the password only when signing in', () => {
    expect(SignInWords.explain('NotAuthorizedException', undefined, 'InitiateAuth')).toBe('That email and password do not match.');
    expect(SignInWords.explain('NotAuthorizedException', 'A client attempted to write unauthorized attribute', 'SignUp')).not.toMatch(/password/);
  });

  it('says plainly what went wrong', () => {
    expect(SignInWords.explain('UsernameExistsException')).toMatch(/already an account/);
    expect(SignInWords.explain('CodeMismatchException')).toMatch(/code is not right/);
    expect(SignInWords.explain('InvalidPasswordException')).toMatch(/10 characters/);
  });
});
