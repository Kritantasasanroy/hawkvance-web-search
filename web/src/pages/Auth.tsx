import { useEffect, useState, type FormEvent } from 'react';
import { go } from '../nav.js';
import { Notice, Problem } from '../components.js';
import { session, signInConfigured, SignInProblem } from '../session.js';
import { useMeta } from '../site.js';

export type AuthMode = 'signin' | 'register' | 'verify' | 'reset';

const passwordLength = 10;

/// Sign in, register, confirm the emailed code, and reset a forgotten password.
export function AuthPage({ mode, email: givenEmail }: { mode: AuthMode; email: string }): JSX.Element {
  const meta = useMeta();
  const [email, setEmail] = useState(givenEmail);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  // For a reset: first ask for the code, then set the new password with it.
  const [codeSent, setCodeSent] = useState(false);

  useEffect(() => {
    setProblem(null);
    setNote(null);
    setCodeSent(false);
    setPassword('');
    setCode('');
    if (givenEmail !== '') {
      setEmail(givenEmail);
    }
  }, [mode, givenEmail]);

  const withEmail = (target: string) => `${target}?${new URLSearchParams({ email: email.trim() }).toString()}`;

  const act = async (work: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setProblem(null);
    setNote(null);
    try {
      await work();
    } catch (cause) {
      if (cause instanceof SignInProblem && cause.code === 'UserNotConfirmedException') {
        await session.resendCode(email).catch(() => undefined);
        go(withEmail('#/verify'));
        return;
      }
      setProblem(cause instanceof Error ? cause.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    switch (mode) {
      case 'signin':
        void act(async () => {
          await session.signIn(email, password);
          go('#/console/overview');
        });
        return;
      case 'register':
        void act(async () => {
          await session.register(email, password);
          go(withEmail('#/verify'));
        });
        return;
      case 'verify':
        void act(async () => {
          await session.confirm(email, code);
          go(withEmail('#/signin'));
        });
        return;
      case 'reset':
        void act(async () => {
          if (!codeSent) {
            await session.forgotPassword(email);
            setCodeSent(true);
            setNote('If there is an account with that email, a code is on its way. Enter it with your new password.');
            return;
          }
          await session.resetPassword(email, code, password);
          go(withEmail('#/signin'));
        });
        return;
    }
  };

  const titles: Record<AuthMode, { title: string; lead: string; action: string }> = {
    signin: { title: 'Sign in', lead: 'Sign in to manage your API keys and see your usage.', action: 'Sign in' },
    register: { title: 'Register', lead: `${meta.allowance.daily} credits a day and ${meta.allowance.monthly} a month, free. We will email you a code to confirm the address.`, action: 'Register' },
    verify: { title: 'Confirm your email', lead: `Enter the 6-digit code we sent to ${email.trim() === '' ? 'your email' : email.trim()}. It can take a minute to arrive; check spam too.`, action: 'Confirm' },
    reset: { title: 'Reset your password', lead: 'We will email you a code to set a new password.', action: codeSent ? 'Set new password' : 'Send the code' },
  };
  const words = titles[mode];
  const passwordShort = (mode === 'signin' ? password.length === 0 : password.length < passwordLength);
  const missing =
    email.trim().length === 0 ||
    (mode === 'signin' && password.length === 0) ||
    (mode === 'register' && passwordShort) ||
    (mode === 'verify' && code.trim().length < 6) ||
    (mode === 'reset' && codeSent && (code.trim().length < 6 || passwordShort));

  if (!signInConfigured) {
    return (
      <section className="auth">
        <div className="auth__card">
          <h1>Sign-in is not set up</h1>
          <p className="muted">
            This server runs without an identity provider. Its operator makes API keys with <code>pnpm keys:create</code>; see the
            self-hosting guide in the repository.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="auth">
      <form className="auth__card" onSubmit={submit} noValidate>
        <h1>{words.title}</h1>
        <p className="muted">{words.lead}</p>

        <label className="field">
          <span>Email</span>
          <input
            className="input"
            type="email"
            autoComplete="email"
            value={email}
            maxLength={254}
            onChange={(event) => setEmail(event.target.value)}
            readOnly={mode === 'verify' && givenEmail !== ''}
            required
          />
        </label>

        {(mode === 'verify' || (mode === 'reset' && codeSent)) && (
          <label className="field">
            <span>Code from the email</span>
            <input
              className="input input--code"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              maxLength={8}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
              required
            />
          </label>
        )}

        {(mode === 'signin' || mode === 'register' || (mode === 'reset' && codeSent)) && (
          <label className="field">
            <span>{mode === 'reset' ? 'New password' : 'Password'}</span>
            <input
              className="input"
              type="password"
              autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
              value={password}
              maxLength={256}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
            {mode !== 'signin' && <small className="muted">At least {passwordLength} characters. A short phrase is easy to remember.</small>}
          </label>
        )}

        {note !== null && <Notice tone="ok">{note}</Notice>}
        <Problem message={problem} />

        <button type="submit" className="btn btn--primary btn--wide" disabled={busy || missing}>
          {busy ? 'One moment…' : words.action}
        </button>

        <div className="auth__links">
          {mode === 'signin' && (
            <>
              <a href={withEmail('#/register')}>Create an account</a>
              <a href={withEmail('#/reset')}>Forgot your password?</a>
            </>
          )}
          {mode === 'register' && <a href={withEmail('#/signin')}>Already registered? Sign in</a>}
          {mode === 'verify' && (
            <>
              <button
                type="button"
                className="link"
                disabled={busy || email.trim() === ''}
                onClick={() =>
                  void act(async () => {
                    await session.resendCode(email);
                    setNote('A new code is on its way.');
                  })
                }
              >
                Send a new code
              </button>
              <a href={withEmail('#/signin')}>Back to sign in</a>
            </>
          )}
          {mode === 'reset' && <a href={withEmail('#/signin')}>Back to sign in</a>}
        </div>
        {mode === 'register' && (
          <p className="tiny muted">
            By registering you agree to use the API lawfully and not to resell it or overload it. We count your requests to enforce the
            allowance and never store what you search for.
          </p>
        )}
      </form>
    </section>
  );
}
