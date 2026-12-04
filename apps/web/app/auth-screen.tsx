'use client';

import { useEffect, useId, useState, type FormEvent } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Brand } from './components';
import { api, RequestError, type AccessOptions, type LoginProvider } from './data';

export const providerLabels = { google: 'Google',apple: 'Apple' } as const;

export async function openProvider(provider: LoginProvider, callbackURL: string, errorCallbackURL: string, link = false) {
  const result = await api<{ url: string }>(link ? 'auth/link-social' : 'auth/sign-in/social', {
    method: 'POST', body: JSON.stringify({ provider,callbackURL,errorCallbackURL,disableRedirect: true })
  });
  window.location.assign(result.url);
}

export type AuthLink = { kind: 'verify' | 'reset'; token: string | null; error: boolean; pending?: boolean };
type PendingRegistration = { email: string; registrationKey: string; returnTo: string };
const registrationStorage = 'linkedup.pending-registration';

export function takeAuthLink(): AuthLink | null {
  const url = new URL(window.location.href);
  const kind = url.searchParams.get('auth');
  if (kind !== 'verify' && kind !== 'reset') return null;
  const result: AuthLink = { kind, token: url.searchParams.get('token'), error: url.searchParams.has('error'),
    pending: kind === 'verify' && url.searchParams.get('pending') === '1' };
  url.searchParams.delete('token');
  if (kind !== 'verify' || (!result.error && !result.pending)) {
    for (const name of ['auth', 'error', 'pending']) url.searchParams.delete(name);
  }
  window.history.replaceState(window.history.state, '', url);
  return result;
}

const screens = {
  signIn: { title: 'Welcome to Linkedup Pro', submit: 'Sign in' },
  signUp: { title: 'Create your account', submit: 'Create account' },
  forgot: { title: 'Reset your password', submit: 'Send reset link' },
  reset: { title: 'Choose a new password', submit: 'Update password' },
  verify: { title: 'Check your email', submit: 'Resend verification email' },
  editEmail: { title: 'Change your email', submit: 'Send verification link' },
  secondFactor: { title: 'Two-step verification',submit: 'Verify and sign in' }
};
type Screen = keyof typeof screens;

function callback(kind: AuthLink['kind'], returnTo: string) {
  const url = new URL('/sign-in', window.location.origin);
  url.searchParams.set('auth', kind);
  if (returnTo !== '/') url.searchParams.set('next', returnTo);
  return url.href;
}

function PasswordField({ label, name = 'password', autoComplete, minLength }: {
  label: string; name?: 'password' | 'confirmation'; autoComplete: 'current-password' | 'new-password'; minLength?: number;
}) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const target = name === 'confirmation' ? 'password confirmation' : 'password';
  const toggleLabel = `${visible ? 'Hide' : 'Show'} ${target}`;
  const Icon = visible ? EyeOff : Eye;
  return <div className="auth-password-field">
    <div className="auth-password-label">
      <label htmlFor={id}>{label}</label>
      {minLength && <small id={`${id}-hint`}>At least {minLength} characters</small>}
    </div>
    <div className="auth-password-input">
      <input id={id} name={name} type={visible ? 'text' : 'password'} minLength={minLength} maxLength={128}
        autoComplete={autoComplete} aria-describedby={minLength ? `${id}-hint` : undefined}
        autoCapitalize="none" spellCheck={false} required />
      <button type="button" className="icon-btn auth-password-toggle" aria-label={toggleLabel}
        aria-controls={id} title={toggleLabel} onClick={() => setVisible(!visible)}><Icon size={19} aria-hidden="true" /></button>
    </div>
  </div>;
}

export function AuthScreen({ options, link, loginDemo, signedIn, join, returnTo, oauthError, admin, twoFactorPending }: {
  options: AccessOptions; link: AuthLink | null;
  loginDemo: () => Promise<{ twoFactorRedirect?: boolean }>; signedIn: () => void; join: boolean; returnTo: string; oauthError?: boolean;
  admin?: boolean;
  twoFactorPending?: boolean;
}) {
  const initialScreen = link?.kind === 'reset' ? link.token && !link.error ? 'reset' : 'forgot' :
    link?.kind === 'verify' && (link.error || link.pending) ? 'verify' : twoFactorPending && !link ? 'secondFactor' : join && !link ? 'signUp' : 'signIn';
  const [mode, setMode] = useState<Screen>(initialScreen);
  const [email, setEmail] = useState('');
  const [registration, setRegistration] = useState<PendingRegistration | null>(null);
  const [resendWait, setResendWait] = useState(0);
  const [verifyError, setVerifyError] = useState(link?.kind === 'verify' && link.error);
  const [busy, setBusy] = useState(false);
  const [backup, setBackup] = useState(false);
  const [status, setStatus] = useState(
    link?.kind === 'verify' && !link.error && !link.pending ? 'Email verified. Sign in to continue.' : ''
  );
  const [error, setError] = useState(
    link?.kind === 'reset' && initialScreen !== 'reset'
      ? 'This link has expired or is invalid. Request a new email.' : oauthError ? 'Provider sign-in failed. Use your password or check the linked account in Settings.' : ''
  );
  const screen = screens[mode];
  const waitingToResend = resendWait > 0;
  const fixedVerificationAddress = mode === 'verify' && Boolean(registration && email === registration.email);

  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(registrationStorage) ?? 'null') as PendingRegistration | null;
      if (saved?.returnTo === returnTo && typeof saved.email === 'string' && /^[a-f0-9]{64}$/.test(saved.registrationKey)) {
        setRegistration(saved);
        if (link?.kind === 'verify') setEmail(saved.email);
      }
    } catch { /* Verification can still be recovered with an email address. */ }
  }, [link, returnTo]);

  useEffect(() => {
    if (!waitingToResend) return;
    const timer = window.setInterval(() => setResendWait((remaining) => Math.max(0, remaining - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [waitingToResend]);

  function rememberRegistration(value: PendingRegistration | null) {
    setRegistration(value);
    try {
      if (value) sessionStorage.setItem(registrationStorage, JSON.stringify(value));
      else sessionStorage.removeItem(registrationStorage);
    } catch { /* The current form keeps the registration in memory. */ }
  }

  function change(next: Screen, message = '') {
    setError('');
    setStatus(message);
    setMode(next);
    setVerifyError(false);
    const url = new URL(window.location.href);
    if (next === 'verify') {
      url.searchParams.set('auth', 'verify');
      url.searchParams.set('pending', '1');
      url.searchParams.delete('error');
    } else if (next !== 'editEmail' && url.searchParams.get('auth') === 'verify') {
      for (const name of ['auth', 'pending', 'error']) url.searchParams.delete(name);
    }
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || (mode === 'verify' && waitingToResend)) return;
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password') ?? '');
    if (mode === 'reset' && password !== form.get('confirmation')) {
      setError('The passwords do not match.');
      return;
    }
    const address = email.trim().toLowerCase();
    const registrationKey = mode === 'signUp' && options.emailEnabled ?
      Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, '0')).join('') : undefined;
    let path: string;
    let fields: object;
    switch (mode) {
      case 'signUp':
        path = 'sign-up/email';
        fields = { email: address, name: String(form.get('name')).trim(), password,
          registrationKey, callbackURL: callback('verify', returnTo) };
        break;
      case 'forgot':
        path = 'request-password-reset';
        fields = { email: address, redirectTo: callback('reset', returnTo) };
        break;
      case 'reset':
        path = 'reset-password';
        fields = { token: link?.token, newPassword: password };
        break;
      case 'verify':
        path = 'send-verification-email';
        fields = { email: address, callbackURL: callback('verify', returnTo) };
        break;
      case 'editEmail':
        if (!registration) return;
        path = 'send-verification-email';
        fields = { email: address, callbackURL: callback('verify', returnTo) };
        break;
      case 'secondFactor':
        path = backup ? 'two-factor/verify-backup-code' : 'two-factor/verify-totp';
        fields = { code: String(form.get('code') ?? '').trim() };
        break;
      default:
        path = 'sign-in/email';
        fields = { email: address, password };
    }

    setBusy(true);
    setError('');
    setStatus('');
    try {
      if (mode === 'editEmail' && registration) {
        const updated = await api<{ email: string }>('registration/email', {
          method: 'PATCH', body: JSON.stringify({ email: address, registrationKey: registration.registrationKey })
        });
        rememberRegistration({ ...registration, email: updated.email });
        setEmail(updated.email);
        setResendWait(0);
        change('verify');
      }
      const result = await api<{ twoFactorRedirect?: boolean }>(`auth/${path}`, { method: 'POST', body: JSON.stringify(fields) });
      if (result?.twoFactorRedirect) {
        change('secondFactor'); setBackup(false);
      } else if (mode === 'signUp' && registrationKey) {
        rememberRegistration({ email: address, registrationKey, returnTo });
        setEmail(address);
        setResendWait(30);
        change('verify', 'Check your inbox for a link to verify your email.');
      } else if (mode === 'verify' || mode === 'editEmail') {
        setResendWait(30);
        change('verify', 'If this email still needs verification, you’ll receive a new link.');
      } else if (mode === 'forgot') {
        setStatus('If there’s an account for this email, you’ll receive a password reset link.');
      } else if (mode === 'reset') {
        change('signIn', 'Password updated. Sign in with your new password.');
      } else {
        rememberRegistration(null);
        signedIn();
      }
    } catch (failure) {
      if (mode === 'signIn' && failure instanceof RequestError && failure.code === 'EMAIL_NOT_VERIFIED') {
        change('verify', 'Verify your email before signing in.');
      } else {
        setError((failure as Error).message);
      }
    } finally {
      setBusy(false);
    }
  }

  const needsPassword = mode === 'signUp' || mode === 'signIn' || mode === 'reset';
  return <main className={admin ? 'auth-page admin-auth-page' : 'auth-page'}><section className="card auth-card">
    <a href={admin ? '/admin' : '/'} className="brand-home-link" aria-label={admin ? 'Linkedup Pro Administration' : 'Linkedup Pro home'}><Brand /></a>
    <h1>{mode === 'verify' && verifyError ? 'Verification link expired or invalid' : admin && mode==='signIn' ? 'Staff sign in' : screen.title}</h1>
    {mode === 'signUp' && <p className="auth-step">Account · Step 1 of 3</p>}
    {mode === 'signIn' && !admin && /suspend/i.test(error) && <a className="text-link" href="/support/appeal">Appeal account suspension</a>}
    {mode === 'signIn' && admin && <p className="muted">Sign in to Administration with your Linkedup Pro password.</p>}
    {mode === 'signIn' && /^\/games(?:\?|$)/.test(returnTo) && <p className="muted">Sign in to play today’s puzzle.</p>}
    {mode === 'signUp' && options.inviteOnly && <p className="muted">Use the email address that received the beta invitation.</p>}
    {mode === 'verify' && verifyError && <p className="muted">Request a new verification link to continue.</p>}
    {fixedVerificationAddress && <p className="auth-verification-address">Verification email for <strong>{email}</strong></p>}
    {mode === 'editEmail' && <p className="muted">We’ll send a verification link to the new address.</p>}
    <form className="field-form" onSubmit={submit} key={mode}>
      {mode === 'signUp' && <label>Full name<input name="name" autoComplete="name" required maxLength={100} /></label>}
      {mode !== 'reset' && mode !== 'secondFactor' && !fixedVerificationAddress && <label>{mode === 'editEmail' ? 'New email address' : 'Email'}
        <input name="email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} />
      </label>}
      {needsPassword && <PasswordField label={mode === 'reset' ? 'New password' : 'Password'}
        minLength={mode === 'signIn' ? undefined : 12} autoComplete={mode === 'signIn' ? 'current-password' : 'new-password'} />}
      {mode === 'reset' && <PasswordField label="Confirm new password" name="confirmation" autoComplete="new-password" />}
      {mode === 'secondFactor' && <label>{backup ? 'Backup code' : 'Authenticator code'}<input name="code" key={String(backup)}
        autoComplete="one-time-code" inputMode={backup ? 'text' : 'numeric'} pattern={backup ? undefined : '[0-9]{6}'} maxLength={32} required /></label>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {status && <p className="form-status" role="status">{status}</p>}
      <button className="button primary full" disabled={busy || (mode === 'verify' && waitingToResend)}>
        {busy ? 'Please wait…' : mode === 'verify' && waitingToResend ? `Resend in ${resendWait}s` : screen.submit}
      </button>
    </form>
    {mode === 'verify' && <button type="button" className="text-link auth-switch" disabled={busy} onClick={() => {
      if (fixedVerificationAddress) change('editEmail');
      else { setEmail(''); change('signUp'); }
    }}>{fixedVerificationAddress ? 'Change email' : 'Use a different email'}</button>}
    {mode === 'editEmail' && <div className="auth-links">
      <button type="button" className="text-link" disabled={busy} onClick={() => { setEmail(registration?.email ?? ''); change('verify'); }}>Back to verification</button>
      <button type="button" className="text-link" disabled={busy} onClick={() => change('signUp')}>Start a new registration</button>
    </div>}
    {mode === 'secondFactor' && <button className="text-link auth-switch" disabled={busy}
      onClick={() => { setBackup(!backup); setError(''); }}>{backup ? 'Use authenticator code' : 'Use a backup code'}</button>}
    {mode === 'signIn' ? <div className="auth-links">
      {options.emailEnabled && <button className="text-link" onClick={() => change('forgot')} disabled={busy}>Forgot password?</button>}
      {!admin && <button className="text-link" onClick={() => change('signUp')} disabled={busy}>Create an account</button>}
    </div> : <button className="text-link auth-switch" onClick={() => change('signIn')} disabled={busy}>Back to sign in</button>}
    {mode === 'signIn' && !admin && !!options.loginProviders?.length && <div className="auth-providers">
      {options.loginProviders.map((provider) => <button className="button secondary full" key={provider} disabled={busy} onClick={async () => {
        setBusy(true); setError('');
        const retry = new URL('/sign-in',window.location.origin);
        retry.searchParams.set('oauth','failed');
        if (returnTo!=='/') retry.searchParams.set('next',returnTo);
        try { await openProvider(provider,new URL(returnTo,window.location.origin).href,retry.href); }
        catch (failure) { setError((failure as Error).message); setBusy(false); }
      }}>Continue with {providerLabels[provider]}</button>)}
    </div>}
    {(admin ? options.adminDemoMode : options.demoMode) && mode === 'signIn' && <button className="button secondary full" onClick={async () => {
      setBusy(true);
      setError('');
      try {
        const result = await loginDemo();
        if (result?.twoFactorRedirect) { change('secondFactor'); setBackup(false); }
        else signedIn();
      }
      catch (failure) { setError((failure as Error).message); }
      finally { setBusy(false); }
    }} disabled={busy}>{admin ? 'Open demo admin account' : 'Open demo workspace'}</button>}
  </section></main>;
}
