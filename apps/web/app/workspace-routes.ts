import { adminHref } from './admin-navigation';
import type { View } from './data';

export const workspaceTitles = {
  feed: 'Home feed', network: 'My network', jobs: 'Jobs', companies: 'Companies', groups: 'Groups',
  events: 'Events', publications: 'Articles', learning: 'Learning', services: 'Services', sales: 'Sales',
  advertising: 'Campaigns', analytics: 'Analytics', ai: 'AI Assistant', billing: 'Premium', games: 'Daily Games',
  messages: 'Messages', saved: 'Saved', profile: 'My profile', settings: 'Settings'
} as const;

export function isWorkspaceSection(section: string): section is keyof typeof workspaceTitles {
  return Object.hasOwn(workspaceTitles, section);
}

export function workspaceHref(view: View) {
  if (view === 'admin' || view === 'moderation') return adminHref(view === 'moderation' ? 'moderation' : undefined);
  if (view === 'member') return '/network';
  return view === 'home' ? '/feed' : '/' + view;
}

export function workspaceView(pathname: string): View | undefined {
  const section = pathname.split('/')[1];
  if (section === 'people') return 'network';
  if (section === 'members') return 'member';
  if (!isWorkspaceSection(section)) return undefined;
  return section === 'feed' ? 'home' : section;
}

export function positiveRouteId(value: string | null | undefined): value is string {
  return !!value && /^\d{1,10}$/.test(value) && Number(value) > 0 && Number(value) <= 2147483647;
}

export function legacyWorkspaceHref(fragment: string, search = '') {
  if (fragment === '#') return '/feed' + search;
  const [name, ...query] = fragment.slice(1).split('?');
  const section = name === 'home' ? 'feed' : name;
  if (section === 'admin' || section === 'moderation') return workspaceHref(section);
  if (section !== 'member' && !isWorkspaceSection(section)) return undefined;

  const params = new URLSearchParams(search);
  for (const [key, value] of new URLSearchParams(query.join('?'))) params.set(key, value);
  if (section === 'member') {
    const id = params.get('person');
    return id && /^[\w-]{1,128}$/.test(id) ? `/members/${id}` : '/network';
  }
  let path = '/' + section;
  const details = { jobs: 'job', companies: 'company', events: 'event', groups: 'group' } as const;
  if (section === 'jobs' || section === 'companies' || section === 'events' || section === 'groups') {
    const key = details[section];
    const id = params.get(key);
    if (positiveRouteId(id)) {
      path += '/' + Number(id);
      params.delete(key);
    }
  }
  return params.size ? path + '?' + params.toString() : path;
}
