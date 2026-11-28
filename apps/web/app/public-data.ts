import type { AccessOptions, OnboardingStatus } from './data';
import { adminHref, isAdminSection } from './admin-navigation';

export type PublicAccess = AccessOptions & { memberId: string | null; onboardingStatus?: OnboardingStatus };
export const guestAccess: PublicAccess = { memberId: null, demoMode: false, emailEnabled: false, inviteOnly: true };

export type PublicJob = {
  id: number; title: string; company: string; companyId: number | null; hasLogo: boolean; location: string;
  workMode: string; employmentType: string; createdAt: string;
};
export type PublicJobDetail = PublicJob & {
  description: string; salary: string; requiredSkills: string[]; responseDate: string | null;
  canManage: boolean; saved: boolean; applied: boolean;
  applyUrl: string | null; screeningQuestions: string[]; experienceLevel: string | null;
};
export type PublicCompany = {
  id: number; name: string; industry: string; headquarters: string; workplace: string; hasLogo: boolean; openRoles: number; verified: boolean;
};
export type PublicCompanyDetail = {
  company: PublicCompany & {
    description: string; size: string; locations: string[]; website: string | null; culture: string;
    hasBanner: boolean; bannerAlt: string; following: boolean;
  };
  jobs: PublicJob[];
};
export type PublicResults<T> = { items: T[]; hasMore: boolean };
export type SearchParams = Record<string, string | string[] | undefined>;

export const workModes = ['Remote', 'Hybrid', 'On-site'];
export const employmentTypes = ['Full-time', 'Part-time', 'Internship', 'Contract'];

export function single(value: SearchParams[string]) {
  return typeof value === 'string' ? value : '';
}

export function publicFilters(query: SearchParams, jobs: boolean) {
  const parsed = Number(single(query.page));
  const workMode = single(query.workMode);
  const employmentType = single(query.employmentType);
  return {
    q: single(query.q).trim().slice(0, 120),
    location: single(query.location).trim().slice(0, 120),
    workMode: jobs && workModes.includes(workMode) ? workMode : '',
    employmentType: jobs && employmentTypes.includes(employmentType) ? employmentType : '',
    page: Number.isInteger(parsed) && parsed >= 1 && parsed <= 10000 ? parsed : 1
  };
}
export type PublicFilters = ReturnType<typeof publicFilters>;

export function publicQuery(values: Record<string, string | number>) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value && !(key === 'page' && value === 1)) query.set(key, String(value));
  }
  return query.size ? '?' + query.toString() : '';
}

export function positivePublicId(value: string) {
  return /^\d{1,10}$/.test(value) && Number(value) > 0 && Number(value) <= 2147483647;
}

export function publicBrandPath(id: number, kind: 'logo' | 'banner') {
  return `/api/public/companies/${id}/media/${kind}`;
}

export function signInHref(next = '/', join = false) {
  return '/sign-in' + publicQuery({ next: next === '/' ? '' : next, mode: join ? 'join' : '' });
}

export function onboardingHref(next = '/', resume = false) {
  return '/onboarding' + publicQuery({ next: next === '/' ? '' : next, resume: resume ? '1' : '' });
}

export function safeReturn(value: string) {
  // Return destinations are limited to guest pages and their supported continuation actions.
  if (!value || !value.startsWith('/') || value.startsWith('//') || /[\\\u0000-\u0020]/.test(value)) return '/';
  let target: URL;
  const origin = 'https://linkedup.invalid';
  try { target = new URL(value, origin); } catch { return '/'; }
  if (target.origin !== origin) return '/';
  if (target.pathname==='/admin' && !target.hash) {
    const tab = target.searchParams.get('tab') ?? '';
    return adminHref(isAdminSection(tab) ? tab : undefined);
  }
  if (target.pathname==='/account/deletion' && !target.search && /^#[A-Za-z0-9_-]{43}$/.test(target.hash)) {
    return target.pathname+target.hash;
  }
  if (target.pathname === '/' && !target.search && /^#games(?:\?game=(?:handoff-order|portfolio-mix))?$/.test(target.hash)) {
    return '/' + target.hash;
  }
  if (target.pathname === '/' && !target.search) {
    if (target.hash === '#profile') return '/#profile';
    const shared = /^#(?:home\?post|publications\?article)=(\d{1,10})$/.exec(target.hash);
    if (shared && positivePublicId(shared[1])) return '/' + target.hash;
  }
  const [section, id, extra] = target.pathname.slice(1).split('/');
  if (extra !== undefined) return '/';
  if (section === 'jobs' || section === 'companies') {
    if (id === undefined) return target.pathname + target.search;
    if (!positivePublicId(id)) return '/';
    const action = target.searchParams.get('intent');
    const allowed = section === 'jobs' ? action === 'apply' || action === 'save' : action === 'follow';
    return target.pathname + (allowed ? publicQuery({ intent: action! }) : '');
  }
  if (section === 'people' && id && /^[\w-]{1,128}$/.test(id)) {
    const intent = target.searchParams.get('intent');
    return target.pathname + (intent === 'message' ? '?intent=message' : '');
  }
  return '/';
}
