import type { Metadata } from 'next';
import { PublicAuth } from '../../public-auth';
import { publicAccess } from '../../public-api';
import { safeReturn, single, type SearchParams } from '../../public-data';

export const metadata:Metadata = { title:'Staff sign in | Linkedup Pro',robots:{ index:false,follow:false } };

export default async function AdminLogin({ searchParams }: { searchParams:Promise<SearchParams> }) {
  const [query,access] = await Promise.all([searchParams,publicAccess()]);
  const next = safeReturn(single(query.next));
  const destination = next.split('?')[0]==='/admin' ? next : '/admin';
  return <PublicAuth options={access} join={false} returnTo={destination} callback={false} />;
}
