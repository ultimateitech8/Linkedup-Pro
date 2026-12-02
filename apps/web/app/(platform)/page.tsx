import { redirect } from 'next/navigation';
import { LegacyWorkspaceRedirect } from '../legacy-workspace-redirect';
import { PublicHome } from '../public-directory';
import { publicAccess } from '../public-api';
import { publicQuery, safeReturn, single, type SearchParams } from '../public-data';

export default async function Page({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const query = await searchParams;
  if (query.auth === 'verify' || query.auth === 'reset') {
    redirect('/sign-in' + publicQuery({ auth: query.auth, token: single(query.token),
      next: query.next === undefined ? '' : safeReturn(single(query.next)), error: query.error === undefined ? '' : single(query.error) || 'invalid' }));
  }
  const access = await publicAccess();
  return <>
    <LegacyWorkspaceRedirect member={Boolean(access.memberId)} onboarding={access.onboardingStatus === 'pending'} />
    {!access.memberId && <PublicHome access={access} />}
  </>;
}
