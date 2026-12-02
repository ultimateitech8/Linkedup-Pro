import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { WorkspaceSection } from '../../../dashboard-page';
import { requireWorkspace } from '../../../workspace-access';

export const metadata: Metadata = { title: 'Member profile | Linkedup Pro', robots: { index: false } };

export default async function MemberPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[\w-]{1,128}$/.test(id)) notFound();
  await requireWorkspace('/members/' + id);
  return <WorkspaceSection view="member" />;
}
