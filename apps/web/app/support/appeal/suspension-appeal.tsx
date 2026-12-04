'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '../../data';
import { useApiMutation } from '../../api-resource';

type Appeal = { submitted:boolean;response:string|null };

export function SuspensionAppeal() {
  const mutation = useApiMutation();
  const [token,setToken] = useState('');
  const [record,setRecord] = useState<Appeal>();
  const [message,setMessage] = useState('');
  const [linkError,setLinkError] = useState('');
  useEffect(() => {
    const key = window.location.hash.slice(1);
    if (!/^[a-f0-9]{64}$/.test(key)) return;
    const controller = new AbortController();
    setToken(key);
    void api<Appeal>('support/suspension-status',{ method:'POST',body:JSON.stringify({ token:key }),signal:controller.signal })
      .then(setRecord).catch((failure:Error) => { if (!controller.signal.aborted) setLinkError(failure.message); });
    return () => controller.abort();
  },[]);
  function resetLink() {
    window.history.replaceState(null,'',window.location.pathname);
    setToken('');setRecord(undefined);setLinkError('');setMessage('');
  }
  return <div className="column-stack">
    {!token && <form className="field-form" onSubmit={async (event) => {
      event.preventDefault();
      const email = new FormData(event.currentTarget).get('email');
      if (await mutation.save('support/suspension-link',{ email }))
        setMessage('If the account is eligible, check your email for an appeal link.');
    }}>
      <label>Account email<input type="email" name="email" autoComplete="email" maxLength={254} required /></label>
      <button className="button primary" disabled={mutation.busy}>Email appeal link</button>
    </form>}
    {token && !record && !linkError && <p role="status">Opening your appeal…</p>}
    {linkError && <div><p className="form-error" role="alert">{linkError}</p>
      <button className="button secondary" onClick={resetLink}>Request a new link</button></div>}
    {record?.submitted && <div className="admin-case-evidence"><strong>{record.response ? 'Support response' : 'Appeal awaiting review'}</strong>
      {record.response && <p className="body-copy">{record.response}</p>}</div>}
    {record && !record.submitted && <form className="field-form" onSubmit={async (event) => {
      event.preventDefault();
      const body = new FormData(event.currentTarget).get('body');
      if (await mutation.save('support/suspension-appeal',{ token,body })) setRecord({ submitted:true,response:null });
    }}>
      <label>Why should we review the suspension?<textarea name="body" minLength={10} maxLength={2000} required rows={5} /></label>
      <button className="button primary" disabled={mutation.busy}>Submit appeal</button>
    </form>}
    {message && <p className="form-status" role="status">{message}</p>}
    {mutation.error && <p className="form-error" role="alert">{mutation.error}</p>}
    <Link className="text-link" href="/sign-in">Back to sign in</Link>
  </div>;
}
