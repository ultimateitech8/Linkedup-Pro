'use client';

import { useState } from 'react';
import { Flag } from 'lucide-react';
import { useApiMutation } from './api-resource';
import { Dialog } from './components';

export function ReportAction({ label, path, nested = false }: { label: string; path: string; nested?: boolean }) {
  const [opened,setOpened] = useState(false);
  const [reported,setReported] = useState(false);
  const mutation = useApiMutation();
  const form = <form className="field-form report-inline" onSubmit={async (event) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    if (await mutation.save(path,Object.fromEntries(fields))) { setOpened(false); setReported(true); }
  }}>
    {nested && <h3>{label}</h3>}
    <label>Reason<select name="reason" required defaultValue="" aria-label="Reason">
      <option value="" disabled>Select a reason</option>
      {['Spam','Fraud or impersonation','Misleading listing','Harassment','Policy violation','Other'].map((reason) => <option key={reason}>{reason}</option>)}
    </select></label>
    <label>Details <small>Optional</small><textarea name="detail" maxLength={1000} rows={2} /></label>
    {nested && mutation.error && <p className="form-error" role="alert">{mutation.error}</p>}
    <div className="button-row"><button className="button secondary compact" type="button" onClick={() => setOpened(false)}>Cancel</button>
      <button className="button primary compact" disabled={mutation.busy}>Submit report</button></div>
  </form>;
  return <>
    {reported ? <small className="form-status" role="status">Report submitted.</small> : !opened &&
      <button className="button secondary compact" onClick={() => setOpened(true)}><Flag size={15} /> {label}</button>}
    {opened && (nested ? form : <Dialog title={label} close={() => setOpened(false)} error={mutation.error}>{form}</Dialog>)}
  </>;
}
