export const adminSections = {
  overview: 'Overview',
  review: 'Operations queue',
  moderation: 'Posts and messages',
  members: 'Members',
  companies: 'Company verification',
  jobs: 'Job listings',
  learning: 'Learning',
  campaigns: 'Campaigns',
  subscriptions: 'Plans and subscriptions',
  announcements: 'Announcements',
  audit: 'Audit log',
  staff: 'Management team',
  search: 'Search results'
} as const;

export type AdminSection = keyof typeof adminSections;
export type AdminPermission = Exclude<AdminSection,'search'>;
export const adminNavGroups:{ label:string; sections:AdminPermission[] }[] = [
  { label:'Operations',sections:['overview','review','moderation'] },
  { label:'Platform',sections:['members','companies','jobs','learning','campaigns'] },
  { label:'Management',sections:['subscriptions','announcements','staff','audit'] }
];
export const staffRoleLabels = { owner:'Platform owner',operations:'Operations admin',moderator:'Moderator',finance:'Finance admin' } as const;
export type StaffRole = keyof typeof staffRoleLabels;

export function allowedAdminSections(permissions:readonly AdminPermission[]) {
  return adminNavGroups.flatMap(({ sections }) => sections.filter((section) => permissions.includes(section)));
}

export function isAdminSection(value: string): value is AdminSection {
  return Object.hasOwn(adminSections,value);
}

export function adminHref(section?: AdminSection, search = '') {
  const query = new URLSearchParams();
  if (section && section!=='overview') query.set('tab',section);
  if (search) query.set('q',search);
  return '/admin'+(query.size ? '?'+query : '');
}

export const adminSignInHref = (destination = '/admin') => '/admin/login?'+new URLSearchParams({ next:destination });
