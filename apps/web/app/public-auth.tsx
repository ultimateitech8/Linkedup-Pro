'use client';

import { useEffect, useRef, useState } from 'react';
import { AuthScreen, takeAuthLink, type AuthLink } from './auth-screen';
import { Brand } from './components';
import { api, type AccessOptions } from './data';
import { onboardingHref } from './public-data';

export function PublicAuth({ options, join, returnTo, callback, oauthError, twoFactorPending }: {
  options: AccessOptions; join: boolean; returnTo: string; callback: boolean; oauthError?: boolean; twoFactorPending?: boolean;
}) {
  const initial = useRef<AuthLink | null | undefined>(undefined);
  const admin = returnTo.split('?')[0] === '/admin';
  const [link, setLink] = useState<AuthLink | null | undefined>(callback ? undefined : null);
  useEffect(() => {
    if (!callback) return;
    if (initial.current === undefined) initial.current = takeAuthLink();
    setLink(initial.current);
  }, [callback]);
  if (link === undefined) return <main className="initial-screen"><Brand /><p role="status">Opening your account link…</p></main>;
  return <AuthScreen options={options} join={join} link={link} returnTo={returnTo} oauthError={oauthError} admin={admin} twoFactorPending={twoFactorPending}
    loginDemo={() => api(`demo/${admin ? 'admin' : 'alex'}`, { method: 'POST' })}
    signedIn={() => window.location.replace(admin ? returnTo : onboardingHref(returnTo))} />;
}
