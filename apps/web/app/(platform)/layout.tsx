import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import DashboardPage from '../dashboard-page';
import { publicAccess } from '../public-api';

export default async function PlatformLayout({ children }: { children: ReactNode }) {
  const access = await publicAccess();
  if (access.adminOnly) redirect('/admin');
  return access.memberId && access.onboardingStatus !== 'pending' ? <DashboardPage>{children}</DashboardPage> : children;
}
