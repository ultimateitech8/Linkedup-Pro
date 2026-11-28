import type { Metadata } from 'next';
import { publicAccess } from '../public-api';
import { publicFilters, type SearchParams } from '../public-data';
import { Directory } from '../public-directory';

export const metadata: Metadata = { title: 'Explore companies | Linkedup Pro' };

export default async function CompaniesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const [query, access] = await Promise.all([searchParams, publicAccess()]);
  return <Directory jobs={false} access={access} filters={publicFilters(query, false)} />;
}
