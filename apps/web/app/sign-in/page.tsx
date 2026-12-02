import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { publicAccess } from '../public-api';
import { PublicAuth } from '../public-auth';
import { onboardingHref, safeReturn, single, type SearchParams } from '../public-data';

export const metadata: Metadata = { title: 'Sign in | Linkedup Pro', robots: { index: false, follow: false } };

export default async function SignInPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const [query, access] = await Promise.all([searchParams, publicAccess()]);
  const callback = query.auth === 'verify' || query.auth === 'reset';
  const returnTo = safeReturn(single(query.next));
  if (access.memberId && !callback) {
    redirect(access.onboardingStatus === 'pending' ? onboardingHref(returnTo) : returnTo === '/' ? '/feed' : returnTo);
  }
  return <PublicAuth options={access} join={query.mode === 'join'} returnTo={returnTo} callback={callback}
    oauthError={query.oauth==='failed'} twoFactorPending={access.demoMode && query.challenge==='two-step'} />;
}
