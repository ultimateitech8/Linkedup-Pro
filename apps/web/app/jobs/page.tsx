import type { Metadata } from 'next';
import { publicAccess } from '../public-api';
import { publicFilters, type SearchParams } from '../public-data';
import { Directory } from '../public-directory';

export const metadata: Metadata = { title: 'Find jobs | Linkedup Pro' };

export default async function JobsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const [query, access] = await Promise.all([searchParams, publicAccess()]);
  return <Directory jobs access={access} filters={publicFilters(query, true)} />;
}
