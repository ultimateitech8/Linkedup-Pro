export const adminSections = {
  overview: 'Overview',
  review: 'Review queue',
  moderation: 'Posts and messages',
  members: 'Members',
  jobs: 'Job listings',
  campaigns: 'Campaigns',
  subscriptions: 'Subscriptions',
  audit: 'Audit log'
} as const;

export type AdminSection = keyof typeof adminSections;
const fullSections: AdminSection[] = ['overview','review','moderation','members','jobs','campaigns','subscriptions','audit'];
const reviewSections: AdminSection[] = ['review','moderation','jobs','campaigns'];

export function allowedAdminSections(full: boolean) {
  return full ? fullSections : reviewSections;
}

export function isAdminSection(value: string): value is AdminSection {
  return Object.hasOwn(adminSections,value);
}

export function adminHref(section?: AdminSection) {
  return !section || section==='overview' ? '/admin' : '/admin?tab='+section;
}
