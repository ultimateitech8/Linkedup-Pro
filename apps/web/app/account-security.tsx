'use client';

import { useEffect, useState } from 'react';
import { KeyRound, Monitor, ShieldCheck } from 'lucide-react';
import { useApiMutation, useApiResource } from './api-resource';
import { openProvider, providerLabels } from './auth-screen';
import { Dialog } from './components';
import { day, type Dashboard, type LoginProvider } from './data';

type Session = { id: string; device: string|null; createdAt: string; lastActive: string; current: boolean };
type Setup = { totpURI: string; backupCodes: string[] };
function deviceName(agent: string|null) {
  if (!agent) return 'Unknown device';
  const device = /Android/.test(agent) ? 'Android' : /iPhone|iPad/.test(agent) ? 'iOS' :
    /Windows/.test(agent) ? 'Windows' : /Macintosh/.test(agent) ? 'Mac' : /Linux/.test(agent) ? 'Linux' : '';
  const browser = /Edg\//.test(agent) ? 'Edge' : /Firefox\//.test(agent) ? 'Firefox' :
    /Chrome\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : 'Browser';
  return device ? `${browser} on ${device}` : browser;
}

export function AccountSecurity({ dashboard,reload }: { dashboard: Dashboard; reload: () => Promise<unknown> }) {
  const [modal,setModal] = useState<'enable'|'disable'>();
  const [setup,setSetup] = useState<Setup>();
  const [verified,setVerified] = useState(false);
  const [linking,setLinking] = useState(false);
  const [status,setStatus] = useState('');
  const mutation = useApiMutation();
  const { snapshot,refresh } = useApiResource<{ sessions: Session[]; providers: LoginProvider[] }>('account/security');
  const data = snapshot && 'data' in snapshot ? snapshot.data : undefined;
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get('oauth')!=='link-failed') return;
    setStatus('Could not link the account. Choose a provider account with the same email address.');
    url.searchParams.delete('oauth');
    window.history.replaceState(window.history.state,'',url);
  }, []);
  function close() { setModal(undefined); setSetup(undefined); setVerified(false); }
  const linked = new Set(data?.providers ?? []);
  return <section className="card content-card">
    <div className="section-heading"><div><h2>Sign-in and devices</h2><p className="muted">Manage two-step verification, linked providers and active sign-ins.</p></div>
      <span className="tile-icon"><ShieldCheck size={20} /></span></div>
    {(status || mutation.error && !modal || (snapshot && 'error' in snapshot && snapshot.error)) &&
      <p className="form-error" role="alert">{status || (mutation.error && !modal ? mutation.error : snapshot && 'error' in snapshot && snapshot.error)}</p>}
    <article className="admin-row">
      <header><div><h3>Authenticator app</h3></div><span className="status violet">{dashboard.me.twoFactorEnabled ? 'On' : 'Off'}</span></header>
      {dashboard.me.twoFactorEnabled && dashboard.me.isPlatformStaff
        ? <a className="button secondary compact" href="/admin">Open Administration</a>
        : <button className="button secondary compact" onClick={() => setModal(dashboard.me.twoFactorEnabled ? 'disable' : 'enable')}>
          {dashboard.me.twoFactorEnabled ? 'Turn off two-step verification' : 'Set up two-step verification'}</button>}
    </article>
    {!!dashboard.loginProviders?.length && (dashboard.me.twoFactorEnabled || dashboard.me.isPlatformStaff) &&
      <p className="muted">This account uses its Linkedup Pro password for sign-in.</p>}
    {dashboard.loginProviders?.map((provider) => <article className="admin-row" key={provider}>
      <header><div><h3>{providerLabels[provider]}</h3></div><span className="status">{linked.has(provider) ? 'Linked' : 'Available'}</span></header>
      <div className="button-row">
        {linked.has(provider) ? <button className="button secondary compact" disabled={mutation.busy || !data}
          onClick={async () => { if (await mutation.save('auth/unlink-account',{ providerId: provider })) refresh(); }}>
          Disconnect {providerLabels[provider]}</button> :
          <button className="button secondary compact" disabled={!data || linking || dashboard.me.twoFactorEnabled || dashboard.me.isPlatformStaff}
            onClick={async () => {
              setStatus(''); setLinking(true);
              const address = window.location.origin;
              try { await openProvider(provider,address+'/settings',address+'/settings?oauth=link-failed',true); }
              catch (error) { setStatus((error as Error).message); setLinking(false); }
            }}>Link {providerLabels[provider]}</button>}
      </div>
    </article>)}
    <h3 className="security-session-heading">Active sessions</h3>
    {data?.sessions.map((session) => <article className="admin-row security-session" key={session.id}><header>
      <div><h3><Monitor size={16} /> {deviceName(session.device)}</h3>
        <small>Started {day(session.createdAt)} · Last refreshed {day(session.lastActive)}</small></div>
      {session.current ? <span className="status violet">This session</span> : <button className="button secondary compact" disabled={mutation.busy}
        onClick={async () => { if (await mutation.save(`account/sessions/${encodeURIComponent(session.id)}`,{},'DELETE')) refresh(); }}>End session</button>}
    </header></article>)}
    {modal && <Dialog title={modal==='disable' ? 'Turn off two-step verification' : 'Set up two-step verification'} close={close} error={mutation.error}>
      {verified && setup ? <div className="field-form">
        <p className="body-copy">Save these recovery codes. Each code works once if you lose access to your authenticator.</p>
        <pre className="security-codes">{setup.backupCodes.join('\n')}</pre>
        <button className="button primary" onClick={close}>Done</button>
      </div> : setup ? <form className="field-form" onSubmit={async (event) => {
        event.preventDefault();
        const code = new FormData(event.currentTarget).get('code');
        if (await mutation.save('auth/two-factor/verify-totp',{ code })) { setVerified(true); await reload(); }
      }}>
        <p className="body-copy">Add Linkedup Pro to your authenticator app using the setup key.</p>
        <label>Setup key<input aria-label="Setup key" readOnly value={new URL(setup.totpURI).searchParams.get('secret') ?? ''}
          onFocus={(event) => event.target.select()} /></label>
        <label>Authenticator code<input name="code" inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code" required /></label>
        <button className="button primary" disabled={mutation.busy}><KeyRound size={17} /> Enable verification</button>
      </form> : <form className="field-form" onSubmit={async (event) => {
        event.preventDefault();
        const password = new FormData(event.currentTarget).get('password');
        if (modal==='enable') {
          const result = await mutation.save<Setup>('auth/two-factor/enable',{ password });
          if (result) setSetup(result);
        } else if (await mutation.save('auth/two-factor/disable',{ password })) {
          close(); await reload();
        }
      }}>
        <label>Current password<input type="password" name="password" autoComplete="current-password" required /></label>
        <button className="button primary" disabled={mutation.busy}>{modal==='enable' ? 'Continue' : 'Turn off verification'}</button>
      </form>}
    </Dialog>}
  </section>;
}
