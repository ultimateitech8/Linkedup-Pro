'use client';

import { BadgeCheck } from 'lucide-react';
import { useApiMutation, useApiResource } from './api-resource';
import { day } from './data';

type Verification = { domain: string|null; record: string|null; value: string|null; expiresAt: string|null; verifiedAt: string|null };
export function CompanyVerification({ id,changed }: { id: number; changed: () => void }) {
  const path = `companies/${id}/verification`;
  const { snapshot,refresh } = useApiResource<Verification>(path);
  const mutation = useApiMutation();
  const entry = snapshot && 'data' in snapshot ? snapshot.data : undefined;
  return <section className="card content-card" id="company-verification" tabIndex={-1}>
    <div className="section-heading"><div><h2>Company verification</h2>
      <p className="muted">Verify control of the domain listed on this page.</p></div><span className="tile-icon"><BadgeCheck size={20} /></span></div>
    {entry?.verifiedAt ? <p className="form-status">Verified {entry.domain} on {day(entry.verifiedAt)}.</p> :
      !entry ? <p className="muted" role="status">Checking verification…</p> :
      !entry.domain ? <p className="muted">Add a website with a public domain in Edit company.</p> :
      entry.record && entry.value ? <div className="field-form">
        <p>Add this TXT record at your DNS provider. The challenge expires {day(entry.expiresAt ?? '')}.</p>
        <label>TXT name<input readOnly aria-label="TXT name" value={entry.record} onFocus={(event) => event.currentTarget.select()} /></label>
        <label>TXT value<input readOnly aria-label="TXT value" value={entry.value} onFocus={(event) => event.currentTarget.select()} /></label>
        <button className="button primary compact" disabled={mutation.busy} onClick={async () => {
          if (await mutation.save(path+'/confirm',{})) { refresh(); changed(); }
        }}>Verify DNS record</button>
      </div> :
      <button className="button secondary compact" disabled={mutation.busy} onClick={async () => {
        if (await mutation.save(path,{})) refresh();
      }}>Generate DNS record</button>}
    {(mutation.error || (snapshot && 'error' in snapshot && snapshot.error)) && <p className="form-error" role="alert">
      {mutation.error || (snapshot && 'error' in snapshot && snapshot.error)}</p>}
  </section>;
}
