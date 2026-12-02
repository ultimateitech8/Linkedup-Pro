'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useApiMutation, useApiResource } from '../../api-resource';
import { Brand } from '../../components';
import { signInHref, type PublicAccess } from '../../public-data';

export function DeleteConfirmation() {
  const [token,setToken] = useState<string>();
  const { snapshot } = useApiResource<PublicAccess>('public/access');
  const mutation = useApiMutation();
  useEffect(() => { setToken(window.location.hash.slice(1)); },[]);
  const valid = Boolean(token && /^[A-Za-z0-9_-]{43}$/.test(token));
  return <main className="auth-page"><section className="card auth-card">
    <a className="brand-home-link" href="/"><Brand /></a><h1>Confirm account deletion</h1>
    {token!==undefined && !valid && <p className="form-error" role="alert">This confirmation link is unavailable.</p>}
    {valid && !snapshot && <p className="muted" role="status">Checking your sign-in…</p>}
    {valid && snapshot && 'error' in snapshot && <p className="form-error" role="alert">{snapshot.error}</p>}
    {valid && snapshot && 'data' in snapshot && (snapshot.data.memberId ? <>
      <p className="body-copy">Confirm to permanently delete your signed-in account.</p>
      {mutation.error && <p className="form-error" role="alert">{mutation.error}</p>}
      <button className="button primary full" disabled={mutation.busy} onClick={async () => {
        if (await mutation.save('account/deletion/confirm',{ token })) window.location.replace('/');
      }}>Permanently delete my account</button>
    </> : <a className="button primary full" href={signInHref('/account/deletion#'+token)}>Sign in to confirm</a>)}
    <Link className="text-link" href="/settings">Return to settings</Link>
  </section></main>;
}
