import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { WorkspaceSection } from '../../dashboard-page';
import type { SearchParams } from '../../public-data';
import { requireWorkspace, workspaceDestination } from '../../workspace-access';
import { isWorkspaceSection, workspaceTitles, workspaceView } from '../../workspace-routes';

type Props = { params: Promise<{ section: string }>; searchParams: Promise<SearchParams> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { section } = await params;
  return {
    title: isWorkspaceSection(section) ? workspaceTitles[section] + ' | Linkedup Pro' : 'Linkedup Pro',
    robots: { index: false }
  };
}

export default async function WorkspacePage({ params, searchParams }: Props) {
  const [{ section }, query] = await Promise.all([params, searchParams]);
  if (!isWorkspaceSection(section)) notFound();
  await requireWorkspace(workspaceDestination('/' + section, query));
  return <WorkspaceSection view={workspaceView('/' + section)!} />;
}
