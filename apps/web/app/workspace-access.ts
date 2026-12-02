import { redirect } from 'next/navigation';
import { publicAccess } from './public-api';
import { onboardingHref, signInHref, type SearchParams } from './public-data';

export function workspaceDestination(path: string, query: SearchParams) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (typeof value === 'string') params.set(key, value);
    else value?.forEach((entry) => params.append(key, entry));
  }
  return params.size ? path + '?' + params.toString() : path;
}

export async function requireWorkspace(destination: string) {
  const access = await publicAccess();
  if (!access.memberId) redirect(signInHref(destination));
  if (access.onboardingStatus === 'pending') redirect(onboardingHref(destination));
  return access;
}
