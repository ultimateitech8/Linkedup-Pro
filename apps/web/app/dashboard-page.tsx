'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { createContext, useContext, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BriefcaseBusiness, ChevronDown, Command, Ellipsis, FlaskConical, GraduationCap, History, LogOut, MessagesSquare, Search, Store, X } from 'lucide-react';
import { io } from 'socket.io-client';
import { AdvertisingView } from './advertising-view';
import { sendAnalyticsEvent } from './analytics-events';
import { AnalyticsView } from './analytics-view';
import { AiView } from './ai-view';
import { useApiResource } from './api-resource';
import { BillingView } from './billing-view';
import { Avatar, Brand, memberLinks, Notifications, ProfilePreview, workspaceLinks } from './components';
import { CompaniesView } from './companies-view';
import { api, type AccessOptions, type Action, type Dashboard, type View } from './data';
import { WorkDialog } from './forms';
import { EventsView } from './events-view';
import { GamesView } from './games-view';
import { GroupsView } from './groups-view';
import { Messages, type InboxTarget } from './inbox-view';
import { Network } from './network-view';
import { courseHref, type CourseSearchResult } from './learning-data';
import { LearningView, ProfileCertificates } from './learning-view';
import { MemberProfileView } from './member-profile-view';
import { PublicationsView } from './publications-view';
import { SalesView } from './sales-view';
import { serviceProviderHref, type ServiceSearchResult } from './service-data';
import { jobPageHref, positivePublicId, publicQuery, signInHref } from './public-data';
import { workspaceHref, workspaceView } from './workspace-routes';
import { ProfileService, ServicesView } from './services-view';
import { Home, Jobs, Profile, Saved, SettingsView, type JobsArea, type Modal, type NetworkPersonActions } from './views';

type Snapshot = Dashboard | (AccessOptions & { me: null });
const mobileMoreViews: View[] = ['companies', 'publications', 'learning', 'services', 'sales', 'advertising', 'analytics', 'ai', 'billing', 'games', 'saved'];
const inMobileMore = (id: View) => mobileMoreViews.includes(id);
const searchHistoryLimit = 8;
const jobsTabs = new Map<string, JobsArea>([['saved', 'Saved'], ['applications', 'Applications'], ['alerts', 'Job alerts'], ['manage', 'Manage jobs']]);

const SectionContent = createContext<((view: View, id?: number) => ReactNode) | null>(null);

function MessagesShortcut({ active, revision }: { active: boolean; revision: number }) {
  const { snapshot } = useApiResource<{ count: number }>('inbox/unread-count', revision, true);
  const count = snapshot && 'data' in snapshot ? snapshot.data.count : 0;
  return <Link className="icon-btn topbar-messages" href={workspaceHref('messages')} title="Messages"
    aria-current={active ? 'page' : undefined}
    aria-label={count > 0 ? `Messages, ${count} unread ${count === 1 ? 'chat' : 'chats'}` : 'Messages'}>
    <MessagesSquare className="topbar-messages-icon" size={23} strokeWidth={1.8} aria-hidden="true">
      <g fill="var(--violet)" stroke="none">
        <circle cx={5.7} cy={7} r={1} />
        <circle cx={9} cy={7} r={1} />
        <circle cx={12.3} cy={7} r={1} />
      </g>
    </MessagesSquare>
    {count > 0 && <span className="topbar-message-count" aria-hidden="true">{count > 99 ? '99+' : count}</span>}
  </Link>;
}

export function WorkspaceSection({ view, id }: { view: View; id?: number }) {
  return useContext(SectionContent)?.(view, id) ?? null;
}

export default function DashboardPage({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const view = workspaceView(pathname) ?? 'home';
  const tab = params.get('tab') ?? '';
  const area = jobsTabs.get(tab) ?? 'Explore';
  const [dashboard, setDashboard] = useState<Snapshot | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{ message: string; error?: boolean } | null>(null);
  const [modal, setModal] = useState<Exclude<Modal, { kind: 'job' }> | null>(null);
  const inboxTarget = useMemo<InboxTarget | null>(() => {
    const thread = params.get('thread');
    const person = params.get('person');
    const application = params.get('application');
    if (positivePublicId(thread)) return { id: Number(thread) };
    if (person && /^[\w-]{1,128}$/.test(person)) return { person, application: positivePublicId(application) ? Number(application) : undefined };
    return null;
  }, [params]);
  const [inboxRevision, setInboxRevision] = useState(0);
  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchHistory, setSearchHistory] = useState<string[]>([]);
  const [remoteResults, setRemoteResults] = useState<{ query: string; memberId: string; courses: CourseSearchResult[]; services: ServiceSearchResult[] }>();
  const searchInput = useRef<HTMLInputElement>(null);
  const accountMenu = useRef<HTMLDetailsElement>(null);
  const snapshotVersion = useRef(0);
  const query = search.trim().toLowerCase();
  const memberId = dashboard?.me?.id;
  const selectThread = useCallback((id?: number) => {
    const url = id ? `/messages?thread=${id}` : '/messages';
    if (window.location.pathname + window.location.search !== url) router.push(url, { scroll: false });
  }, [router]);
  const searchPeople = useMemo(() => query && dashboard?.me ? dashboard.people.filter((person) =>
    `${person.name} ${person.headline}`.toLowerCase().includes(query)).slice(0, 3) : [], [dashboard, query]);

  useEffect(() => {
    if (!memberId) { setSearchHistory([]); return; }
    try {
      const saved = JSON.parse(window.localStorage.getItem(`linkedup-search-history:${memberId}`) ?? '[]');
      setSearchHistory(Array.isArray(saved) ? saved.filter((item): item is string => typeof item === 'string').slice(0,searchHistoryLimit) : []);
    } catch { setSearchHistory([]); }
  }, [memberId]);

  useEffect(() => {
    const dismissAccountMenu = (event: PointerEvent) => {
      const menu = accountMenu.current;
      if (menu?.open && event.target instanceof Node && !menu.contains(event.target)) menu.removeAttribute('open');
    };
    document.addEventListener('pointerdown',dismissAccountMenu);
    return () => document.removeEventListener('pointerdown',dismissAccountMenu);
  }, []);

  const reload = useCallback(async () => {
    const version = ++snapshotVersion.current;
    const result = await api<Snapshot>('dashboard');
    if (version === snapshotVersion.current) {
      setDashboard(result);
      setError('');
    }
    return result;
  }, []);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        await reload();
      } catch (failure) {
        if (active) setError((failure as Error).message);
      }
    }
    void load();
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault(); searchInput.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => { active = false; window.removeEventListener('keydown', onKey); };
  }, [reload]);

  useEffect(() => {
    const share = params.get('share');
    const edit = params.get('edit');
    const person = params.get('person');
    if (pathname === '/jobs' && positivePublicId(share)) setModal({ kind: 'create', jobId: Number(share) });
    else if (pathname === '/jobs' && tab === 'manage' && positivePublicId(edit)) setModal({ kind: 'editJob', id: Number(edit) });
    else if (pathname === '/network' && person && /^[\w-]{1,128}$/.test(person)) setModal({ kind: 'person', id: person });
    else setModal(null);
  }, [pathname, params, tab]);

  useEffect(() => {
    if (!notice || (notice.error && modal)) return;
    const timer = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [notice, modal]);

  useEffect(() => {
    if (view !== 'messages' || !dashboard?.me) return;
    const timer = window.setInterval(() => { if (!document.hidden) void reload().catch(() => {}); }, 15000);
    return () => window.clearInterval(timer);
  }, [view, dashboard?.me?.id, reload]);

  useEffect(() => {
    if (!dashboard?.me?.id) return;
    const endpoint = process.env.NODE_ENV === 'development'
      ? process.env.NEXT_PUBLIC_REALTIME_URL ?? 'http://localhost:4000'
      : undefined;
    const socket = io(endpoint, { path: '/api/realtime', transports: ['websocket'] });
    socket.on('dashboard:changed', () => { void reload().catch(() => {}); });
    socket.on('inbox:changed', () => setInboxRevision((value) => value + 1));
    socket.on('connect', () => setInboxRevision((value) => value + 1));
    return () => { socket.disconnect(); };
  }, [dashboard?.me?.id, reload]);

  useEffect(() => {
    if (!searchOpen || !query || !searchPeople.length) return;
    const timer = window.setTimeout(() => {
      sendAnalyticsEvent('search', { query: query.slice(0, 240), results: searchPeople.map((person) => person.id) });
    }, 180);
    return () => window.clearTimeout(timer);
  }, [searchOpen, query, searchPeople]);

  useEffect(() => {
    if (!searchOpen || !query || !memberId) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ q: query.slice(0, 120) });
      void Promise.allSettled([
        api<CourseSearchResult[]>(`learning/search?${params}`, { signal: controller.signal }),
        api<ServiceSearchResult[]>(`services/search?${params}`, { signal: controller.signal })
      ]).then(([courses, services]) => {
        if (!controller.signal.aborted) setRemoteResults({ query, memberId, courses: courses.status === 'fulfilled' ? courses.value : [],
          services: services.status === 'fulfilled' ? services.value : [] });
      });
    }, 180);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [query, memberId, searchOpen]);

  function go(next: View) {
    router.push(workspaceHref(next));
  }

  function openJobs(next: JobsArea) {
    if (next === area && view === 'jobs') return;
    const target = [...jobsTabs].find(([, value]) => value === next)?.[0];
    router.push('/jobs' + publicQuery({ tab: target ?? '' }));
  }

  const action: Action = async (path, body, success, method = 'POST') => {
    try {
      await api(path, { method, body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body) });
      await reload();
      if (success) setNotice({ message: success });
      return true;
    } catch (failure) {
      setNotice({ message: (failure as Error).message, error: true });
      return false;
    }
  };

  async function switchDemo(person: string) {
    try {
      const login = await api<{ twoFactorRedirect?: boolean }>(`demo/${person}`, { method: 'POST' });
      if (login.twoFactorRedirect) {
        window.location.assign('/sign-in?challenge=two-step');
        return;
      }
      setModal(null);
      const result = await reload();
      router.refresh();
      if (result.me) setNotice({ message: `Switched to ${result.me.name}` });
    } catch (failure) {
      setNotice({ message: (failure as Error).message, error: true });
    }
  }

  async function logout() {
    try {
      await api('auth/sign-out', { method: 'POST', body: '{}' });
      window.location.replace('/');
    } catch (failure) { setNotice({ message: (failure as Error).message, error: true }); }
  }

  if (!dashboard) return <main className="initial-screen"><Brand />{error ? <><h1>Linkedup Pro couldn’t connect</h1><p>{error}</p>
    <button className="button primary" onClick={() => window.location.reload()}>Try again</button></> : <div className="loading-indicator" aria-label="Loading Linkedup Pro" />}</main>;
  if (!dashboard.me) return <main className="initial-screen"><Brand /><h1>Your session has ended</h1>
    <a className="button primary" href={signInHref(pathname + publicQuery(Object.fromEntries(params)))}>Sign in</a><a className="text-link" href="/">Return to the homepage</a>
  </main>;

  const profile = dashboard.me;
  const accountLinks = memberLinks.filter((item) => (item.id !== 'moderation' && item.id !== 'admin') || profile.isModerator);
  const personPath = pathname.startsWith('/people/') ? pathname.split('/')[2] : undefined;
  const activeView = personPath && (personPath === profile.id || personPath === profile.publicSlug) ? 'profile' : view === 'member' ? 'network' : view;
  const show = (next: Modal) => {
    setNotice(null);
    if (next.kind === 'job') { router.push(jobPageHref(next.id)); return; }
    setModal(next);
  };
  const close = () => {
    setNotice((previous) => previous?.error ? null : previous);
    setModal(null);
  };
  const showPerson = (id: string, network?: NetworkPersonActions) => {
    if (id === profile.id) go('profile');
    else if (network) show({ kind: 'person', id, network });
    else router.push(`/members/${encodeURIComponent(id)}`);
  };
  const openMessages = (id: string) => { setModal(null); router.push(`/messages?person=${encodeURIComponent(id)}`); };
  const props = { dashboard, action, show, go, showPerson };
  const searchJobs = query ? dashboard.jobs.filter((job) => !job.closed && `${job.title} ${job.company} ${job.location}`.toLowerCase().includes(query)).slice(0, 3) : [];
  const remote = remoteResults?.query === query && remoteResults.memberId === profile.id ? remoteResults : undefined;
  const clearSearch = () => { setSearch(''); setSearchOpen(false); searchInput.current?.blur(); };
  const rememberSearch = (value: string) => {
    const nextValue = value.trim();
    if (!nextValue || !memberId) return;
    setSearchHistory((current) => {
      const next = [nextValue,...current.filter((item) => item.toLowerCase() !== nextValue.toLowerCase())].slice(0,searchHistoryLimit);
      window.localStorage.setItem(`linkedup-search-history:${memberId}`,JSON.stringify(next));
      return next;
    });
  };
  const chooseSearchPerson = (id: string) => {
    sendAnalyticsEvent('search', { query: query.slice(0, 240), results: [id] });
    rememberSearch(search);
    clearSearch();
  };
  const clearSearchHistory = () => {
    setSearchHistory([]);
    if (memberId) window.localStorage.removeItem(`linkedup-search-history:${memberId}`);
  };
  const messageCount = dashboard.notifications.filter((item) => item.category === 'Messages' && !item.seen).length;

  const renderSection = (section: View, id?: number) => {
    return <>
      {section === 'home' && <Home {...props} />}
      {section === 'network' && <Network key={profile.id} action={action} showPerson={showPerson} message={openMessages}
        revision={dashboard.notifications[0]?.id} />}
      {section === 'jobs' && <Jobs key={profile.id} {...props} area={area} changeArea={openJobs} />}
      {section === 'companies' && <CompaniesView key={profile.id} id={id} dashboard={dashboard} action={action}
        showModal={show} showPerson={showPerson} refreshDashboard={reload}
        manageJobs={(company) => router.push(`/jobs?tab=manage&company=${company}`)} />}
      {section === 'groups' && <GroupsView key={profile.id} id={id} dashboard={dashboard} action={action}
        showPerson={showPerson} showReport={(id) => show({ kind: 'report', id })} />}
      {section === 'events' && <EventsView key={profile.id} id={id} dashboard={dashboard} action={action}
        showPerson={showPerson} showReport={(id) => show({ kind: 'report', id })} />}
      {section === 'publications' && <PublicationsView key={profile.id} dashboard={dashboard} action={action} />}
      {section === 'learning' && <LearningView key={profile.id} member={profile} />}
      {section === 'services' && <ServicesView key={profile.id} requesterId={profile.id} requesterName={profile.name} revision={(dashboard.notifications.find((notice) => notice.serviceRequestId)?.id ?? 0) + inboxRevision} />}
      {section === 'sales' && <SalesView key={profile.id} showPerson={showPerson} message={openMessages}
        revision={dashboard.notifications.find((notice) => notice.category === 'Sales')?.id} />}
      {section === 'advertising' && <AdvertisingView key={profile.id} />}
      {section === 'analytics' && <AnalyticsView key={profile.id} />}
      {section === 'ai' && <AiView key={profile.id} dashboard={dashboard} action={action} openJob={(id) => show({ kind: 'job', id })} />}
      {section === 'billing' && <BillingView key={profile.id} />}
      {section === 'games' && <GamesView key={profile.id} shareToFeed={(draft) => show({ kind: 'create', draft })} />}
      {section === 'messages' && <Messages key={profile.id} dashboard={dashboard} target={inboxTarget} revision={inboxRevision} select={selectThread} />}
      {section === 'saved' && <Saved {...props} />}
      {section === 'member' && <MemberProfileView key={pathname} memberId={pathname.split('/')[2]}
        dashboard={dashboard} action={action} message={openMessages} />}
      {section === 'profile' && <><Profile {...props} /><ProfileCertificates key={profile.id} profileId={profile.id} />
        <ProfileService key={profile.id + '-services'} memberId={profile.id} mine /></>}
      {section === 'settings' && <SettingsView key={profile.id} dashboard={dashboard} action={action}
        demo={() => show({ kind: 'demo' })} logout={() => void logout()} reload={reload} />}
    </>;
  };

  return <SectionContent.Provider value={renderSection}><div className="app-shell">
    <a className="skip" href="#main-content" onClick={(event) => { event.preventDefault(); document.getElementById('main-content')?.focus(); }}>Skip to content</a>
    <header className="topbar">
      <Link className="brand-button" aria-label="Linkedup Pro home" href="/feed"><Brand /></Link>
      <div className="topbar-main">
        <div className="global-search" onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setSearchOpen(false);
        }} onKeyDown={(event) => {
          if (event.key === 'Escape') clearSearch();
          if (event.key === 'ArrowDown' && event.target === searchInput.current) {
            const first = event.currentTarget.querySelector<HTMLButtonElement>('.search-panel button');
            if (first) { event.preventDefault(); first.focus(); }
          }
        }}>
          <Search size={19} className="search-icon" />
          <input ref={searchInput} placeholder="Search" aria-label="Search Linkedup Pro" value={search}
            onFocus={() => setSearchOpen(true)}
            onChange={(event) => { setSearch(event.target.value); setSearchOpen(true); }} />
          {search ? <button className="icon-btn clear-search" aria-label="Clear search" onClick={clearSearch}><X size={16} /></button> :
            <kbd><Command size={12} /> K</kbd>}
          {searchOpen && query && <div className="menu-panel search-panel">
            {searchPeople.map((person) => <ProfilePreview person={person} action={action} className="search-profile-preview" key={person.id}
              profileHref={person.id === profile.id ? '/profile' : undefined} onOpenProfile={() => chooseSearchPerson(person.id)}>
              <button onClick={() => {
                chooseSearchPerson(person.id);
                showPerson(person.id);
              }}><Avatar person={person} size={29} /><span><strong>{person.name}</strong><small>{person.headline}</small></span></button>
            </ProfilePreview>)}
            {searchJobs.map((job) => <button key={job.id} onClick={() => { rememberSearch(search); clearSearch(); show({ kind: 'job', id: job.id }); }}>
              <BriefcaseBusiness size={19} /><span><strong>{job.title}</strong><small>{job.company}</small></span></button>)}
            {remote?.courses.map((course) => <button key={`course-${course.id}`} onClick={() => { rememberSearch(search); clearSearch(); router.push(courseHref(course.id)); }}>
              <GraduationCap size={19} /><span><strong>{course.title}</strong><small>Course · {course.category}</small></span></button>)}
            {remote?.services.map((offer) => <button key={`service-${offer.id}`} onClick={() => { rememberSearch(search); clearSearch(); router.push(serviceProviderHref(offer.providerId, offer.id)); }}>
              <Store size={19} /><span><strong>{offer.title}</strong><small>Service · {offer.name}</small></span></button>)}
            {!searchPeople.length && !searchJobs.length && !remote?.courses.length && !remote?.services.length &&
              <p>{remote ? `No results for “${search.trim()}”` : 'Searching…'}</p>}
          </div>}
          {searchOpen && !query && <div className="menu-panel search-panel search-history-panel">
            <div className="search-history-heading"><strong>Search history</strong>
              {searchHistory.length > 0 && <button type="button" onClick={clearSearchHistory}>Clear all</button>}</div>
            <div className="search-history-list">
              {searchHistory.map((item) => <button type="button" key={item} onClick={() => {
                setSearch(item); setSearchOpen(true); searchInput.current?.focus();
              }}><History size={17} /><span>{item}</span></button>)}
              {!searchHistory.length && <p>No recent searches.</p>}
            </div>
          </div>}
        </div>
        <div className="topbar-actions">
          <MessagesShortcut key={profile.id} active={activeView === 'messages'} revision={inboxRevision} />
          <Notifications dashboard={dashboard} action={action} go={go} />
          <span className="topbar-divider" />
          <details ref={accountMenu} className="account post-menu">
            <summary aria-label="Account menu"><Avatar person={profile} size={36} /><ChevronDown size={14} /></summary>
            <div className="menu-panel"><div className="account-name"><strong>{profile.name}</strong><small>{profile.email}</small></div>
              {accountLinks.map(({ id, label, Icon }) => <button key={id} onClick={(event) => { event.currentTarget.closest('details')?.removeAttribute('open'); go(id); }}><Icon size={17} /> {label}</button>)}
              <button onClick={() => void logout()}><LogOut size={17} /> Sign out</button></div>
          </details>
        </div>
      </div>
    </header>
    <aside className="sidebar">
      <nav aria-label="Main navigation">
        <div className="nav-group"><p>WORKSPACE</p>{workspaceLinks.map(({ id, label, Icon }) => <Link className="nav-button" aria-current={activeView === id ? 'page' : undefined}
          href={workspaceHref(id)} key={id}><Icon size={20} strokeWidth={1.9} /><span>{label}</span>{id === 'messages' && messageCount > 0 && <b>{messageCount}</b>}</Link>)}</div>
        <div className="nav-group account-nav"><p>ACCOUNT</p>{accountLinks.map(({ id, label, Icon }) => <Link className="nav-button" aria-current={activeView === id ? 'page' : undefined}
          href={workspaceHref(id)} key={id}><Icon size={20} strokeWidth={1.9} /><span>{label}</span></Link>)}</div>
      </nav>
      {dashboard.demoMode && <button className="demo-control" onClick={() => show({ kind: 'demo' })}><span><FlaskConical size={17} /></span><span><strong>Demo workspace</strong><small>Switch accounts</small></span><ChevronDown size={13} /></button>}
    </aside>
    <nav className="mobile-nav" aria-label="Main navigation">
      {workspaceLinks.filter(({ id }) => !inMobileMore(id)).map(({ id, label, Icon }) => <Link key={id} aria-label={id === 'messages' ? label : undefined}
        aria-current={activeView === id ? 'page' : undefined} href={workspaceHref(id)}>
        <Icon size={21} /><span>{id === 'home' ? 'Home' : id === 'network' ? 'Network' : id === 'messages' ? 'Inbox' : label}</span></Link>)}
      <details className="mobile-more post-menu">
        <summary aria-label="More" className={inMobileMore(activeView) ? 'active' : ''}><Ellipsis size={22} /><span>More</span></summary>
        <div className="menu-panel mobile-more-panel">{workspaceLinks.filter(({ id }) => inMobileMore(id)).map(({ id, label, Icon }) =>
          <Link key={id} href={workspaceHref(id)} aria-current={activeView === id ? 'page' : undefined}
            onClick={(event) => event.currentTarget.closest('details')?.removeAttribute('open')}><Icon size={18} /> {label}</Link>)}</div>
      </details>
    </nav>
    <main className="main-content" id="main-content" tabIndex={-1}>
      <div className={activeView === 'home' || activeView === 'events' ? 'workspace' : 'workspace other-view'}>
        {children}
      </div>
    </main>
    {modal && <WorkDialog key={modal.kind + ('id' in modal ? modal.id : '')} modal={modal} dashboard={dashboard} action={action}
      close={close} switchDemo={switchDemo} error={notice?.error ? notice.message : undefined}
      goMessages={openMessages} />}
    {notice && !(modal && notice.error) && <div className={`toast ${notice.error ? 'toast-error' : ''}`} role={notice.error ? 'alert' : 'status'}>{notice.message}
      <button aria-label="Dismiss message" onClick={() => setNotice(null)}><X size={17} /></button></div>}
  </div></SectionContent.Provider>;
}
