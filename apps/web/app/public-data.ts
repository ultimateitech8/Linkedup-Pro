import type { JobPublication } from './data';
import type { AccessOptions, OnboardingStatus } from './data';
import type { CompanyResponse, TeamProject } from './company-data';
import { adminHref, isAdminSection } from './admin-navigation';
import { isWorkspaceSection, legacyWorkspaceHref, positiveRouteId } from './workspace-routes';

export type PublicAccess = AccessOptions & { memberId: string | null; onboardingStatus?: OnboardingStatus; adminOnly?:boolean };
export const guestAccess: PublicAccess = { memberId: null, demoMode: false, emailEnabled: false, inviteOnly: true };

export type PublicJob = {
  id: number; title: string; company: string; companyId: number | null; companySlug?: string | null; hasLogo: boolean; location: string;
  workMode: string; employmentType: string; createdAt: string; applicationDeadline?: string | null;
};
export type PublicJobDetail = PublicJob & {
  description: string; salary: string; requiredSkills: string[]; responseDate: string | null;
  canManage: boolean; saved: boolean; applied: boolean;
  applyUrl: string | null; screeningQuestions: string[]; experienceLevel: string | null;
  companyVerified: boolean; similarJobs: SimilarJob[]; teamProjects?: TeamProject[];
  interviewStages: string[]; listingUpdatedAt: string; deadlinePassed: boolean; companyResponse: CompanyResponse | null;
};
export type SimilarJob = Pick<PublicJob, 'id' | 'title' | 'company' | 'companyId' | 'hasLogo' | 'location' | 'workMode' | 'employmentType'> & {
  salary: string; reason: 'Shared skills' | 'Similar role' | 'Same company';
};
export type MemberJobDetail = PublicJobDetail & JobPublication & { closed: boolean; hiddenByModeration: boolean; publiclyListed: boolean; teamProjects: TeamProject[] };
export type PublicCompany = {
  id: number; slug: string; name: string; industry: string; headquarters: string; workplace: string; hasLogo: boolean; openRoles: number; verified: boolean;
};
export type PublicCompanyDetail = {
  company: PublicCompany & {
    tagline: string; description: string; size: string; locations: string[]; website: string | null; culture: string;
    hasBanner: boolean; bannerAlt: string; following: boolean;
  };
  jobs: PublicJob[]; teamProjects: TeamProject[]; companyResponse: CompanyResponse | null;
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

export const positivePublicId = positiveRouteId;

export type JobPageSource = 'saved' | 'applications' | 'manage';
export const jobPageHref = (id: number, from?: JobPageSource) => `/jobs/${id}${from ? `?from=${from}` : ''}`;
export const companyPath = (id: number, slug?: string | null) => `/companies/${encodeURIComponent(slug || id)}`;
export const validCompanyKey = (value: string) => value.length<=100 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
export type CompanyJobAttribution = { source: 'overview' | 'jobs' } | { source: 'update' | 'project'; itemId: number };
export function companyAttribution(query: SearchParams): CompanyJobAttribution | undefined {
  const source = single(query.companySource);
  const item = single(query.companyItem);
  if ((source === 'overview' || source === 'jobs') && !item) return { source };
  if ((source === 'update' || source === 'project') && positiveRouteId(item)) return { source, itemId: Number(item) };
}
export function companyJobQuery(link: CompanyJobAttribution) {
  const params = new URLSearchParams({ companySource: link.source });
  if ('itemId' in link) params.set('companyItem',String(link.itemId));
  return params;
}
export const companyJobHref = (id: number, link: CompanyJobAttribution) => `/jobs/${id}?${companyJobQuery(link)}`;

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
  // Only known application routes can receive sign-in and onboarding continuations.
  if (!value || !value.startsWith('/') || value.startsWith('//') || /[\\\u0000-\u0020]/.test(value)) return '/';
  let target: URL;
  const origin = 'https://linkedup.invalid';
  try { target = new URL(value, origin); } catch { return '/'; }
  if (target.origin !== origin) return '/';
  if (target.pathname==='/admin' && !target.hash) {
    const tab = target.searchParams.get('tab') ?? '';
    return adminHref(isAdminSection(tab) ? tab : undefined,target.searchParams.get('q')?.trim().slice(0,120));
  }
  if (/^\/admin\/invite\/[\w-]{43}$/.test(target.pathname) && !target.search && !target.hash) return target.pathname;
  if (target.pathname==='/account/deletion' && !target.search && /^#[A-Za-z0-9_-]{43}$/.test(target.hash)) {
    return target.pathname+target.hash;
  }
  if (target.pathname === '/' && target.hash) return safeReturn(legacyWorkspaceHref(target.hash, target.search) ?? '/');
  const [section, id, extra] = target.pathname.slice(1).split('/');
  if (extra !== undefined) return '/';
  if (isWorkspaceSection(section)) {
    const detail = section === 'jobs' || section === 'companies' || section === 'events' || section === 'groups';
    if (id === undefined || (detail && positiveRouteId(id)) || (section==='companies' && validCompanyKey(id))) return target.pathname + target.search;
  }
  if (section === 'people' && id && /^[\w-]{1,128}$/.test(id)) {
    const intent = target.searchParams.get('intent');
    return target.pathname + (intent === 'message' ? '?intent=message' : '');
  }
  if (section === 'members' && id && /^[\w-]{1,128}$/.test(id)) return target.pathname;
  return '/';
}
