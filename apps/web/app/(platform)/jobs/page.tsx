import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { WorkspaceSection } from '../../dashboard-page';
import { publicAccess } from '../../public-api';
import { positivePublicId, publicFilters, single, type SearchParams } from '../../public-data';
import { Directory } from '../../public-directory';
import { requireWorkspace, workspaceDestination } from '../../workspace-access';

export const metadata: Metadata = { title: 'Find jobs | Linkedup Pro' };

export default async function JobsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const [query, access] = await Promise.all([searchParams, publicAccess()]);
  const { job, ...filters } = query;
  if (positivePublicId(single(job))) redirect(workspaceDestination(`/jobs/${single(job)}`, filters));
  if (access.memberId) {
    await requireWorkspace(workspaceDestination('/jobs', query));
    return <WorkspaceSection view="jobs" />;
  }
  return <Directory jobs access={access} filters={publicFilters(query, true)} />;
}
