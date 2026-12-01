'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BriefcaseBusiness, ChevronDown, Command, Ellipsis, FlaskConical, GraduationCap, History, LogOut, Search, Store, X } from 'lucide-react';
import { io } from 'socket.io-client';
import { AdvertisingView } from './advertising-view';
import { adminHref } from './admin-navigation';
import { sendAnalyticsEvent } from './analytics-events';
import { AnalyticsView } from './analytics-view';
import { AiView } from './ai-view';
import { BillingView } from './billing-view';
import { Avatar, Brand, links, memberLinks, Notifications, ProfilePreview, workspaceLinks } from './components';
import { CompaniesView } from './companies-view';
import { api, type AccessOptions, type Action, type Dashboard, type View } from './data';
import { WorkDialog } from './forms';
import { EventsView } from './events-view';
import { GamesView } from './games-view';
import { GroupsView } from './groups-view';
import { Messages, type InboxTarget } from './inbox-view';
import { courseHref, type CourseSearchResult } from './learning-data';
import { LearningView, ProfileCertificates } from './learning-view';
import { MemberProfileView } from './member-profile-view';
import { PublicationsView } from './publications-view';
import { SalesView } from './sales-view';
import { serviceProviderHref, type ServiceSearchResult } from './service-data';
import { ProfileService, ServicesView } from './services-view';
import { Home, Jobs, Network, Profile, Saved, SettingsView, type Modal } from './views';

type Snapshot = Dashboard | (AccessOptions & { me: null });
const mobileMoreViews: View[] = ['companies', 'publications', 'learning', 'services', 'sales', 'advertising', 'analytics', 'ai', 'billing', 'games', 'saved'];
const inMobileMore = (id: View) => mobileMoreViews.includes(id);
const searchHistoryLimit = 8;

function readView(): View {
  const name = typeof window === 'undefined' ? '' : window.location.hash.slice(1).split('?')[0];
  if (name === 'member') return 'member';
  return links.find((item) => item.id === name)?.id ?? 'home';
}

export default function DashboardPage() {
  const [dashboard, setDashboard] = useState<Snapshot | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{ message: string; error?: boolean } | null>(null);
  const [view, setView] = useState<View>('home');
  const [modal, setModal] = useState<Modal | null>(null);
  const [area, setArea] = useState('Explore');
  const [recommendJobs, setRecommendJobs] = useState(false);
  const [inboxTarget, setInboxTarget] = useState<InboxTarget | null>(null);
  const [inboxRevision, setInboxRevision] = useState(0);
  const [memberProfileId, setMemberProfileId] = useState('');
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
    setInboxTarget(id ? { id } : null);
    const hash = id ? `#messages?thread=${id}` : '#messages';
    if (window.location.hash !== hash) window.location.hash = hash;
  }, []);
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
    const onHash = () => {
      const currentView = readView();
      if (currentView === 'admin' || currentView === 'moderation') {
        window.location.replace(adminHref(currentView === 'moderation' ? 'moderation' : undefined));
        return;
      }
      setView(currentView);
      const params = new URLSearchParams(window.location.hash.split('?')[1]);
      const person = params.get('person');
      setMemberProfileId(currentView === 'member' && person && /^[\w-]{1,128}$/.test(person) ? person : '');
      if (currentView === 'jobs') {
        setRecommendJobs(params.get('tab') === 'recommended');
        if (params.get('tab') === 'recommended') setArea('Explore');
        if (params.get('tab') === 'applications') setArea('My applications');
        if (params.get('tab') === 'manage') setArea('Manage jobs');
        const job = params.get('job');
        if (job && /^\d{1,10}$/.test(job)) setModal({ kind: 'job', id: Number(job) });
      }
      if (currentView === 'messages') {
        const id = params.get('thread');
        const application = params.get('application');
        setInboxTarget(id && /^\d{1,10}$/.test(id) ? { id: Number(id) } : person && /^[\w-]{1,128}$/.test(person)
          ? { person, application: application && /^\d{1,10}$/.test(application) ? Number(application) : undefined } : null);
      }
      if (currentView === 'network' && person && /^[\w-]{1,128}$/.test(person)) {
        window.location.replace(`#member?person=${encodeURIComponent(person)}`);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault(); searchInput.current?.focus();
      }
    };
    onHash();
    window.addEventListener('hashchange', onHash);
    window.addEventListener('keydown', onKey);
    return () => { active = false; window.removeEventListener('hashchange', onHash); window.removeEventListener('keydown', onKey); };
  }, [reload]);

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
    if (next === 'admin' || next === 'moderation') {
      window.location.assign(adminHref(next === 'moderation' ? 'moderation' : undefined));
      return;
    }
    if (view !== next || ((next === 'learning' || next === 'services' || next === 'sales' || next === 'advertising' || next === 'analytics' || next === 'ai' || next === 'billing' || next === 'games') && window.location.hash !== '#' + next)) {
      window.location.hash = next === 'home' ? '' : next;
      setView(next);
      window.scrollTo({ top: 0 });
    }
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
      setInboxTarget(null);
      const result = await reload();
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
    <a className="button primary" href="/sign-in">Sign in</a><a className="text-link" href="/">Return to the homepage</a>
  </main>;

  const profile = dashboard.me;
  const accountLinks = memberLinks.filter((item) => (item.id !== 'moderation' && item.id !== 'admin') || profile.isModerator);
  const activeView = view;
  const show = (next: Modal) => { setNotice(null); setModal(next); };
  const close = () => {
    setNotice((previous) => previous?.error ? null : previous);
    setModal(null);
  };
  const showPerson = (id: string) => {
    if (id === profile.id) go('profile');
    else {
      window.location.hash = `member?person=${encodeURIComponent(id)}`;
      window.scrollTo({ top: 0 });
    }
  };
  const openMessages = (id: string) => { setModal(null); window.location.hash = `messages?person=${encodeURIComponent(id)}`; };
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
  const clearSearchHistory = () => {
    setSearchHistory([]);
    if (memberId) window.localStorage.removeItem(`linkedup-search-history:${memberId}`);
  };
  const messageCount = dashboard.notifications.filter((item) => item.category === 'Messages' && !item.seen).length;

  return <div className="app-shell">
    <a className="skip" href="#main-content" onClick={(event) => { event.preventDefault(); document.getElementById('main-content')?.focus(); }}>Skip to content</a>
    <header className="topbar">
      <button className="brand-button" aria-label="Linkedup Pro home" onClick={() => go('home')}><Brand /></button>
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
            {searchPeople.map((person) => <ProfilePreview person={person} action={action} className="search-profile-preview" key={person.id}>
              <button onClick={() => {
                sendAnalyticsEvent('search', { query: query.slice(0, 240), results: [person.id] });
                rememberSearch(search); clearSearch(); showPerson(person.id);
              }}><Avatar person={person} size={29} /><span><strong>{person.name}</strong><small>{person.headline}</small></span></button>
            </ProfilePreview>)}
            {searchJobs.map((job) => <button key={job.id} onClick={() => { rememberSearch(search); clearSearch(); show({ kind: 'job', id: job.id }); }}>
              <BriefcaseBusiness size={19} /><span><strong>{job.title}</strong><small>{job.company}</small></span></button>)}
            {remote?.courses.map((course) => <button key={`course-${course.id}`} onClick={() => { rememberSearch(search); clearSearch(); window.location.hash = courseHref(course.id); }}>
              <GraduationCap size={19} /><span><strong>{course.title}</strong><small>Course · {course.category}</small></span></button>)}
            {remote?.services.map((offer) => <button key={`service-${offer.id}`} onClick={() => { rememberSearch(search); clearSearch(); window.location.hash = serviceProviderHref(offer.providerId, offer.id); }}>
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
        <div className="nav-group"><p>WORKSPACE</p>{workspaceLinks.map(({ id, label, Icon }) => <button className="nav-button" aria-current={activeView === id ? 'page' : undefined}
          onClick={() => go(id)} key={id}><Icon size={20} strokeWidth={1.9} /><span>{label}</span>{id === 'messages' && messageCount > 0 && <b>{messageCount}</b>}</button>)}</div>
        <div className="nav-group account-nav"><p>ACCOUNT</p>{accountLinks.map(({ id, label, Icon }) => <button className="nav-button" aria-current={activeView === id ? 'page' : undefined}
          onClick={() => go(id)} key={id}><Icon size={20} strokeWidth={1.9} /><span>{label}</span></button>)}</div>
      </nav>
      {dashboard.demoMode && <button className="demo-control" onClick={() => show({ kind: 'demo' })}><span><FlaskConical size={17} /></span><span><strong>Demo workspace</strong><small>Switch accounts</small></span><ChevronDown size={13} /></button>}
    </aside>
    <nav className="mobile-nav" aria-label="Main navigation">
      {workspaceLinks.filter(({ id }) => !inMobileMore(id)).map(({ id, label, Icon }) => <button key={id} aria-label={id === 'messages' ? label : undefined}
        aria-current={activeView === id ? 'page' : undefined} onClick={() => go(id)}>
        <Icon size={21} /><span>{id === 'home' ? 'Home' : id === 'network' ? 'Network' : id === 'messages' ? 'Inbox' : label}</span></button>)}
      <details className="mobile-more post-menu">
        <summary aria-label="More" className={inMobileMore(activeView) ? 'active' : ''}><Ellipsis size={22} /><span>More</span></summary>
        <div className="menu-panel mobile-more-panel">{workspaceLinks.filter(({ id }) => inMobileMore(id)).map(({ id, label, Icon }) =>
          <button key={id} aria-current={activeView === id ? 'page' : undefined} onClick={(event) => {
            event.currentTarget.closest('details')?.removeAttribute('open');
            go(id);
          }}><Icon size={18} /> {label}</button>)}</div>
      </details>
    </nav>
    <main className="main-content" id="main-content" tabIndex={-1}>
      <div className={activeView === 'home' ? 'workspace' : 'workspace other-view'}>
        {activeView === 'home' && <Home {...props} />}
        {activeView === 'network' && <Network {...props} />}
        {activeView === 'jobs' && <Jobs {...props} area={area} changeArea={setArea} recommend={recommendJobs} />}
        {activeView === 'companies' && <CompaniesView key={profile.id} dashboard={dashboard} action={action}
          showModal={show} showPerson={showPerson} refreshDashboard={reload}
          manageJobs={() => { setArea('Manage jobs'); go('jobs'); }} />}
        {activeView === 'groups' && <GroupsView key={profile.id} dashboard={dashboard} action={action}
          showPerson={showPerson} showReport={(id) => show({ kind: 'report', id })} />}
        {activeView === 'events' && <EventsView key={profile.id} dashboard={dashboard} action={action}
          showPerson={showPerson} showReport={(id) => show({ kind: 'report', id })} />}
        {activeView === 'publications' && <PublicationsView key={profile.id} dashboard={dashboard} action={action} />}
        {activeView === 'learning' && <LearningView key={profile.id} member={profile} />}
        {activeView === 'services' && <ServicesView key={profile.id} revision={dashboard.notifications.find((notice) => notice.serviceRequestId)?.id} />}
        {activeView === 'sales' && <SalesView key={profile.id} showPerson={showPerson} message={openMessages}
          revision={dashboard.notifications.find((notice) => notice.category === 'Sales')?.id} />}
        {activeView === 'advertising' && <AdvertisingView key={profile.id} />}
        {activeView === 'analytics' && <AnalyticsView key={profile.id} />}
        {activeView === 'ai' && <AiView key={profile.id} dashboard={dashboard} action={action} openJob={(id) => show({ kind: 'job', id })} />}
        {activeView === 'billing' && <BillingView key={profile.id} />}
        {activeView === 'games' && <GamesView key={profile.id} shareToFeed={(draft) => show({ kind: 'create', draft })} />}
        {activeView === 'messages' && <Messages key={profile.id} dashboard={dashboard} target={inboxTarget} revision={inboxRevision} select={selectThread} />}
        {activeView === 'saved' && <Saved {...props} />}
        {activeView === 'member' && memberProfileId && <MemberProfileView key={memberProfileId} memberId={memberProfileId}
          dashboard={dashboard} action={action} message={openMessages} />}
        {activeView === 'profile' && <><Profile {...props} /><ProfileCertificates key={profile.id} profileId={profile.id} />
          <ProfileService key={profile.id + '-services'} memberId={profile.id} mine /></>}
        {activeView === 'settings' && <SettingsView key={profile.id} dashboard={dashboard} action={action}
          demo={() => show({ kind: 'demo' })} logout={() => void logout()} reload={reload} />}
      </div>
    </main>
    {modal && <WorkDialog key={modal.kind + ('id' in modal ? modal.id : '')} modal={modal} dashboard={dashboard} action={action}
      close={close} show={show} switchDemo={switchDemo} error={notice?.error ? notice.message : undefined}
      goMessages={openMessages}
      applications={() => { setArea('My applications'); go('jobs'); }} />}
    {notice && !(modal && notice.error) && <div className={`toast ${notice.error ? 'toast-error' : ''}`} role={notice.error ? 'alert' : 'status'}>{notice.message}
      <button aria-label="Dismiss message" onClick={() => setNotice(null)}><X size={17} /></button></div>}
  </div>;
}
