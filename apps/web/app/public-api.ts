import { cache } from 'react';
import { headers } from 'next/headers';
import { guestAccess, type PublicAccess } from './public-data';

export async function loadPublic<T>(path: string, session = false): Promise<T | null> {
  const api = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000';
  const cookie = session ? (await headers()).get('cookie') : null;
  const response = await fetch(`${api}/api/public/${path}`, {
    cache: 'no-store',
    headers: cookie ? { cookie } : undefined,
    signal: AbortSignal.timeout(5000)
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('The public directory is temporarily unavailable.');
  return response.json() as Promise<T>;
}

export const publicAccess = cache(async () => {
  try { return await loadPublic<PublicAccess>('access', true) ?? guestAccess; }
  catch { return guestAccess; }
});
