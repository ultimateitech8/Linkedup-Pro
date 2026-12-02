import type { ReactNode } from 'react';
import DashboardPage from '../dashboard-page';
import { publicAccess } from '../public-api';

export default async function PlatformLayout({ children }: { children: ReactNode }) {
  const access = await publicAccess();
  return access.memberId && access.onboardingStatus !== 'pending' ? <DashboardPage>{children}</DashboardPage> : children;
}
