import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { publicAccess } from '../public-api';
import { safeReturn, signInHref, single, type SearchParams } from '../public-data';
import { OnboardingScreen } from '../onboarding-screen';

export const metadata: Metadata = { title: 'Set up your profile | Linkedup Pro', robots: { index: false, follow: false } };

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const [query, access] = await Promise.all([searchParams, publicAccess()]);
  const returnTo = safeReturn(single(query.next));
  if (!access.memberId) redirect(signInHref(returnTo));
  if (access.onboardingStatus !== 'pending' && !(access.onboardingStatus === 'deferred' && query.resume === '1')) redirect(returnTo === '/' ? '/feed' : returnTo);
  return <OnboardingScreen returnTo={returnTo} />;
}
