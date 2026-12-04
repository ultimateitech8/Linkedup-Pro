'use client';

import { useState } from 'react';
import { api } from '../data';
import { adminSignInHref } from '../admin-navigation';

export function AdminSessionAction({ label,destination }: { label: string; destination?: string }) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  return <div className="admin-session-action">
    <button className={destination ? 'button primary' : 'button secondary compact'} disabled={busy} onClick={async () => {
      setBusy(true); setError('');
      try {
        const result = await api<{ ok?: boolean }>('admin/reauthenticate',{ method: 'POST' });
        if (!result.ok) throw new Error('Could not sign out. Try again.');
        window.location.replace(adminSignInHref(destination));
      } catch (failure) {
        setError((failure as Error).message);
        setBusy(false);
      }
    }}>{label}</button>
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}
