'use client';

import { useState } from 'react';
import { Download } from 'lucide-react';
import { useApiMutation } from './api-resource';
import { Dialog } from './components';

export function AccountDataSettings({ demo }: { demo: boolean }) {
  const [confirm,setConfirm] = useState(false);
  const [sent,setSent] = useState(false);
  const mutation = useApiMutation();
  return <section className="card content-card">
    <h2>Account data</h2>
    <p className="muted">Download your profile and account activity as JSON. File metadata is included. Download files from their original pages.</p>
    <div className="button-row">
      <a className="button secondary" href="/api/account/export" download><Download size={17} /> Download my data</a>
      {!demo && <button className="button secondary" onClick={() => setConfirm(true)}>Delete account</button>}
    </div>
    {sent && <p className="form-status" role="status">Check your email for the confirmation link.</p>}
    {confirm && <Dialog title="Permanently delete your account?" close={() => setConfirm(false)} error={mutation.error}>
      <p className="body-copy">Your profile, posts, messages, applications and linked activity will be deleted. Download anything you want to keep first.</p>
      <form className="field-form" onSubmit={async (event) => {
        event.preventDefault();
        const password = new FormData(event.currentTarget).get('password');
        const result = await mutation.save<{ confirmationRequired: boolean }>('account/deletion',{ password });
        if (result?.confirmationRequired) { setConfirm(false); setSent(true); }
        else if (result) window.location.replace('/');
      }}><label>Current password<input type="password" name="password" autoComplete="current-password" required maxLength={128} /></label>
        <div className="dialog-footer"><button className="button secondary" type="button" onClick={() => setConfirm(false)}>Cancel</button>
          <button className="button primary" disabled={mutation.busy}>Continue with deletion</button></div>
      </form>
    </Dialog>}
  </section>;
}
