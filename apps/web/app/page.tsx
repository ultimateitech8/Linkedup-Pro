import { redirect } from 'next/navigation';
import DashboardPage from './dashboard-page';
import { PublicHome } from './public-directory';
import { publicAccess } from './public-api';
import { onboardingHref, publicQuery, safeReturn, single, type SearchParams } from './public-data';

export default async function Page({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const query = await searchParams;
  if (query.auth === 'verify' || query.auth === 'reset') {
    redirect('/sign-in' + publicQuery({ auth: query.auth, token: single(query.token),
      next: query.next === undefined ? '' : safeReturn(single(query.next)), error: query.error === undefined ? '' : single(query.error) || 'invalid' }));
  }
  const access = await publicAccess();
  if (access.memberId && access.onboardingStatus === 'pending' && query.view !== 'welcome') redirect(onboardingHref());
  return access.memberId && query.view !== 'welcome' ? <DashboardPage /> : <PublicHome access={access} />;
}
