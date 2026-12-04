import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { publicAccess } from '../../../public-api';
import { signInHref } from '../../../public-data';
import { Brand } from '../../../components';
import { AcceptInvitation } from './accept-invitation';

export const metadata:Metadata = { title:'Staff invitation | Linkedup Pro',robots:{ index:false,follow:false },referrer:'no-referrer' };

export default async function StaffInvitation({ params }: { params:Promise<{ token:string }> }) {
  const { token } = await params;
  if (!/^[\w-]{43}$/.test(token)) notFound();
  const access = await publicAccess();
  return <main className="auth-page admin-auth-page"><section className="card auth-card">
    <Brand /><h1>Staff invitation</h1><p>Use the Linkedup Pro account that received this invitation.</p>
    {access.memberId ? <AcceptInvitation token={token} /> :
      <Link className="button primary full" href={signInHref('/admin/invite/'+token)}>Sign in to continue</Link>}
  </section></main>;
}
