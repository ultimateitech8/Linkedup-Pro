import { cache } from 'react';
import { headers } from 'next/headers';
import { guestAccess, type MemberJobDetail, type PublicAccess } from './public-data';
import type { CaseStudyDetail,Certificate } from './learning-data';

async function loadDirectory<T>(path: string, session: boolean): Promise<T | null> {
  const api = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000';
  const cookie = session ? (await headers()).get('cookie') : null;
  const response = await fetch(`${api}/api/${path}`, {
    cache: 'no-store',
    headers: cookie ? { cookie } : undefined,
    signal: AbortSignal.timeout(5000)
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('The public directory is temporarily unavailable.');
  return response.json() as Promise<T>;
}

export function loadPublic<T>(path: string, session = false) {
  return loadDirectory<T>(`public/${path}`, session);
}

export function loadMemberJob(id: string) {
  return loadDirectory<MemberJobDetail>(`jobs/${id}`, true);
}

export function loadLearningVerification(id: string) {
  return loadDirectory<Certificate>(`learning/verification/${id}`,false);
}

export function loadLearningCaseStudy(id:string,member:boolean) {
  return loadDirectory<CaseStudyDetail>(`learning/${member ? '' : 'public/'}case-studies/${id}`,member);
}

export const publicAccess = cache(async () => {
  try { return await loadPublic<PublicAccess>('access', true) ?? guestAccess; }
  catch { return guestAccess; }
});
