'use client';

import { useState, type FormEvent } from 'react';
import { Copy, KeyRound, Link2 } from 'lucide-react';
import { useApiMutation, useApiResource } from './api-resource';
import { Dialog } from './components';
import { day } from './data';

type Company = { id: number; name: string };
type Connection = {
  id: number; kind: 'ats'|'crm'; name: string; company: string|null; owner: string; hint: string;
  active: boolean; expiresAt: string; lastUsedAt: string|null; revokedAt: string|null;
};
type Token = { id: number; token: string; expiresAt: string };

export function ConnectedApps() {
  const [creating,setCreating] = useState(false);
  const [revoke,setRevoke] = useState<Connection>();
  const { snapshot,refresh } = useApiResource<{ companies: Company[]; connections: Connection[] }>('integrations');
  const mutation = useApiMutation();
  const workspace = snapshot && 'data' in snapshot ? snapshot.data : undefined;
  return <section className="card content-card" id="connected-apps">
    <div className="section-heading"><div><h2>Connected apps</h2><p className="muted">Manage access for your ATS and CRM tools.</p></div>
      <button className="button secondary compact" disabled={!workspace} onClick={() => setCreating(true)}><Link2 size={17} /> Add connection</button></div>
    {!snapshot && <p className="muted" role="status">Loading connections…</p>}
    {snapshot && 'error' in snapshot && <p className="form-error" role="alert">{snapshot.error}</p>}
    {workspace && !workspace.connections.length && <p className="muted">No connected apps.</p>}
    {workspace?.connections.map((entry) => <article className="admin-row" key={entry.id}>
      <header><div><h3>{entry.name}</h3><small>{entry.kind.toUpperCase()} · {entry.company ?? 'Personal Sales workspace'} · Token ending in {entry.hint}</small></div>
        <span className="status violet">{entry.revokedAt ? 'Revoked' : entry.active ? 'Active' : 'Expired'}</span></header>
      <p className="muted">Expires {day(entry.expiresAt)}{entry.lastUsedAt ? ` · Last used ${day(entry.lastUsedAt)}` : ' · Never used'}</p>
      {entry.active && <button className="button secondary compact" onClick={() => setRevoke(entry)}>Revoke connection</button>}
    </article>)}
    {creating && workspace && <ConnectionForm companies={workspace.companies} update={refresh} close={() => setCreating(false)} />}
    {revoke && <Dialog title="Revoke connection" close={() => setRevoke(undefined)} error={mutation.error}>
      <p className="body-copy">This ends integration access for {revoke.name}.</p>
      <div className="dialog-footer">
        <button className="button secondary" type="button" onClick={() => setRevoke(undefined)}>Cancel</button>
        <button className="button primary" disabled={mutation.busy} onClick={async () => {
          if (await mutation.save(`integrations/${revoke.id}`,{},'DELETE')) { setRevoke(undefined); refresh(); }
        }}>Revoke access</button></div>
    </Dialog>}
  </section>;
}

function ConnectionForm({ companies,close,update }: { companies: Company[]; close: () => void; update: () => void }) {
  const [kind,setKind] = useState<'ats'|'crm'>(companies.length ? 'ats' : 'crm');
  const [token,setToken] = useState<Token>();
  const [copied,setCopied] = useState('');
  const mutation = useApiMutation();
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const entry = await mutation.save<Token>('integrations',{
      name: fields.get('name'),kind,company: kind==='ats' ? Number(fields.get('company')) : undefined,lifetime:Number(fields.get('lifetime'))
    });
    if (entry) { setToken(entry); update(); }
  }
  const route = kind==='ats' ? '/api/integrations/v1/ats/applications' : '/api/integrations/v1/crm/leads';
  return <Dialog title={token ? 'Connection token' : 'Add connection'} close={close} error={mutation.error}>
    {token ? <div className="field-form">
      <div className="detail-callout"><KeyRound size={19} /><div><strong>Copy this token now</strong>
        <small>It is shown once and expires {day(token.expiresAt)}.</small></div></div>
      <label>Connection token<input aria-label="Connection token" readOnly value={token.token} onFocus={(event) => event.target.select()} /></label>
      <button className="button secondary" onClick={async () => {
        try { await navigator.clipboard.writeText(token.token); setCopied('Token copied.'); }
        catch { setCopied('Select the token and copy it manually.'); }
      }}><Copy size={17} /> Copy token</button>
      {copied && <p role="status" className="muted">{copied}</p>}
      <p>Use the token in the <code>Authorization: Bearer</code> header.</p>
      <code className="integration-endpoint">{window.location.origin + route}</code>
      {kind==='crm' && <code className="integration-endpoint">{window.location.origin}/api/integrations/v1/crm/accounts</code>}
      <button className="button primary" onClick={close}>Done</button>
    </div> : <form className="field-form" onSubmit={create}>
      <label>Connection name<input name="name" required minLength={2} maxLength={80} placeholder="e.g. Recruiting automation" /></label>
      <label>Type<select aria-label="Type" value={kind} onChange={(event) => setKind(event.target.value==='ats' ? 'ats' : 'crm')}>
        <option value="crm">CRM · Saved leads and accounts</option><option value="ats" disabled={!companies.length}>ATS · Company applications</option></select></label>
      {kind==='ats' ? <>
        <label>Company<select name="company" aria-label="Company" required>{companies.map((company) =>
          <option value={company.id} key={company.id}>{company.name}</option>)}</select></label>
        <p className="muted">This connection can read application summaries and update hiring stages for the selected company.</p>
      </> : <p className="muted">This connection can read saved leads and accounts in your Sales workspace.</p>}
      <label>Expires after<select name="lifetime" aria-label="Expires after" defaultValue="90">
        <option value="30">30 days</option><option value="90">90 days</option><option value="365">365 days</option></select></label>
      <div className="dialog-footer"><button type="button" className="button secondary" onClick={close}>Cancel</button>
        <button className="button primary" disabled={mutation.busy}>Create token</button></div>
    </form>}
  </Dialog>;
}
