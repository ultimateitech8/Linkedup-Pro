import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { WorkspaceSection } from '../../../../dashboard-page';
import { requireWorkspace } from '../../../../workspace-access';
import { positiveRouteId } from '../../../../workspace-routes';

export const metadata: Metadata = { title:'Learning | Linkedup Pro',robots:{ index:false } };

export default async function LearningPage({ params }: { params:Promise<{ kind:string;id:string }> }) {
  const { kind,id } = await params;
  const valid = kind==='certificates' ? /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id) :
    (kind==='courses' || kind==='paths') && positiveRouteId(id);
  if (!valid) notFound();
  await requireWorkspace('/learning/'+kind+'/'+id);
  return <WorkspaceSection view="learning" />;
}
