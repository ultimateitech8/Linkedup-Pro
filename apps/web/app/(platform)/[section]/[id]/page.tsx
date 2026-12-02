import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { WorkspaceSection } from '../../../dashboard-page';
import type { SearchParams } from '../../../public-data';
import { requireWorkspace, workspaceDestination } from '../../../workspace-access';
import { positiveRouteId } from '../../../workspace-routes';

type Props = { params: Promise<{ section: string; id: string }>; searchParams: Promise<SearchParams> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { section } = await params;
  return { title: (section === 'events' ? 'Event' : section === 'groups' ? 'Group' : 'Page') + ' | Linkedup Pro', robots: { index: false } };
}

export default async function WorkspaceDetailPage({ params, searchParams }: Props) {
  const [{ section, id }, query] = await Promise.all([params, searchParams]);
  if ((section !== 'events' && section !== 'groups') || !positiveRouteId(id)) notFound();
  await requireWorkspace(workspaceDestination('/' + section + '/' + id, query));
  return <WorkspaceSection view={section} id={Number(id)} />;
}
