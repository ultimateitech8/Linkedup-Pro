import type { Metadata } from 'next';
import { WorkspaceSection } from '../../dashboard-page';
import { publicAccess } from '../../public-api';
import { publicFilters, type SearchParams } from '../../public-data';
import { Directory } from '../../public-directory';
import { requireWorkspace, workspaceDestination } from '../../workspace-access';

export const metadata: Metadata = { title: 'Explore companies | Linkedup Pro' };

export default async function CompaniesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const [query, access] = await Promise.all([searchParams, publicAccess()]);
  if (access.memberId) {
    await requireWorkspace(workspaceDestination('/companies', query));
    return <WorkspaceSection view="companies" />;
  }
  return <Directory jobs={false} access={access} filters={publicFilters(query, false)} />;
}
