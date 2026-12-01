'use client';

import { useEffect, useState, type ReactNode } from 'react';
import {
  BadgeCheck, BriefcaseBusiness, ChartNoAxesColumn, Check, ChevronRight, Clock3, Copy, Globe2, ImagePlus, Mail, MapPin,
  Pencil, PenLine, Plus, Search, Sparkles, Star, UserRoundPlus, UsersRound
} from 'lucide-react';
import {
  Avatar, Empty, FeedPost, HomeAside, JobListItem, PersonAction, ProfilePreview, ProjectItem, ResumeLink, SortSelect, Timeline
} from './components';
import { useApiResource } from './api-resource';
import { SponsoredPlacement } from './ad-placement';
import { ago, type Action, type Dashboard, type Person, type Post, type View } from './data';
import { PublicProfileSettings } from './public-profile-settings';
import { ProfileRecords } from './profile-records';
import { profilePicture } from './profile-records-data';
import { ScheduledFeed } from './scheduled-feed';
import { HiringWorkspace, ScreeningAnswers } from './hiring-workspace';
import { JobAlerts, JobFinder } from './job-finder';
import { AccountSecurity } from './account-security';
import { ConnectedApps } from './connected-apps';
import { AccountDataSettings } from './account-data-settings';
import { onboardingHref } from './public-data';

export type Modal =
  | { kind: 'create'; draft?: string; jobId?: number; initial?: 'media' | 'poll' | 'collaborate' }
  | { kind: 'profile' | 'project' | 'demo' }
  | { kind: 'newJob'; company?: { id: number; name: string } }
  | { kind: 'job' | 'apply' | 'report' | 'editJob'; id: number }
  | { kind: 'person'; id: string };
type Props = {
  dashboard: Dashboard; action: Action; show: (modal: Modal) => void; go: (view: View) => void;
  showPerson: (id: string) => void;
};

export function Home({ dashboard, action, show, go, showPerson }: Props) {
  const [sort, updateSort] = useState('latest');
  const [scheduled, setScheduled] = useState(false);
  const [route, setRoute] = useState({ post: 0, q: '', offset: 0 });
  useEffect(() => {
    const read = () => {
      const [view, query] = window.location.hash.slice(1).split('?');
      if (view && view !== 'home') return;
      const params = new URLSearchParams(query);
      const id = Number(params.get('post'));
      const offset = Number(params.get('offset'));
      setRoute({
        post: Number.isInteger(id) && id > 0 && id <= 2147483647 ? id : 0,
        q: (params.get('q') ?? '').trim().slice(0, 120),
        offset: Number.isInteger(offset) && offset >= 0 && offset <= 100_000 ? offset : 0
      });
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  const { snapshot: single, refresh: refreshPost } = useApiResource<Post>(route.post ? `posts/${route.post}` : null);
  const { snapshot: search, refresh: refreshSearch } = useApiResource<{ posts: Post[]; next: number | null }>(
    !route.post && route.q ? `feed/search?q=${encodeURIComponent(route.q)}&offset=${route.offset}` : null);
  const recent = dashboard.posts.filter((post) => !post.groupId && !post.eventId && (!post.company || post.followsCompany)).slice(0, 60);
  const connected = new Set(dashboard.people.filter((person) => person.connection === 'connected').map((person) => person.id));
  const skills = dashboard.me.skills.map((skill) => skill.toLowerCase());
  const rank = (post: Post) => Number(connected.has(post.author.id) || post.followsCompany) * 4 + Number(skills.some((skill) =>
    post.body.toLowerCase().includes(skill))) * 3 + Math.min(5, post.likes + post.commentCount);
  const posts = sort === 'popular' ? [...recent].sort((a, b) => b.likes - a.likes) :
    sort === 'recommended' ? [...recent].sort((a, b) => rank(b) - rank(a)) : recent;
  const selected = route.post ? single : route.q ? search : undefined;
  const shown = route.post ? single && 'data' in single ? [single.data] : [] : route.q ? search && 'data' in search ? search.data.posts : [] : posts;
  const filtered = Boolean(route.post || route.q);
  const postAction: Action = async (...args) => {
    const ok = await action(...args);
    if (ok && route.post) refreshPost();
    if (ok && route.q) refreshSearch();
    return ok;
  };
  return <>
    <div className="page-intro home-intro"><div><h1>Home feed</h1><p>Welcome back, {dashboard.me.name.split(' ')[0]}.</p></div></div>
    <div className="home-grid">
      <div className="feed-column">
        <section className="card inline-post-composer" aria-label="Create a post">
          <div className="inline-composer-start">
            <Avatar person={dashboard.me} size={46} />
            <button className="inline-composer-input" type="button" onClick={() => show({ kind: 'create' })}>
              Share an idea, milestone or update...
            </button>
          </div>
          <div className="inline-composer-actions" aria-label="Quick post actions">
            <button type="button" onClick={() => show({ kind: 'create', initial: 'media' })}><ImagePlus size={19} /><span>Media</span></button>
            <button type="button" onClick={() => {
              window.location.hash = 'publications?write=article';
              window.scrollTo({ top: 0 });
            }}><PenLine size={19} /><span>Article</span></button>
            <button type="button" onClick={() => show({ kind: 'create', initial: 'poll' })}><ChartNoAxesColumn size={19} /><span>Poll</span></button>
            <button type="button" onClick={() => show({ kind: 'create', initial: 'collaborate' })}><UsersRound size={19} /><span>Collaborate</span></button>
          </div>
        </section>
        <button type="button" className="mobile-create-fab" aria-label="Create a post" onClick={() => show({ kind: 'create' })}><Plus size={24} /></button>
        <section className="feature">
          <div className="feature-content">
            <div className="feature-label"><BadgeCheck size={17} /> Project verification</div>
            <h2>Show what you’ve built.</h2>
            <p>Share your work and ask someone you worked with to confirm your contribution.</p>
            <button className="button feature-button" onClick={() => show({ kind: 'project' })}><Plus size={17} /> Add a project</button>
          </div>
        </section>
        <div className="feed-tools"><form key={route.q} className="feed-search" onSubmit={(event) => {
          event.preventDefault();
          const q = String(new FormData(event.currentTarget).get('q') ?? '').trim();
          window.location.hash = q ? `home?q=${encodeURIComponent(q)}` : '';
        }}><input name="q" type="search" aria-label="Search posts" placeholder="Search posts or hashtags" maxLength={120} defaultValue={route.q} />
          <button className="button secondary"><Search size={17} /> Search</button></form>
          <button className="button secondary" onClick={() => setScheduled(true)}><Clock3 size={17} /> Scheduled posts</button></div>
        <div className="section-heading feed-heading"><h2>{route.post ? 'Post' : route.q ? 'Search results' : 'Community feed'}</h2>
          {filtered ? <a className="text-link" href="#home">Back to feed</a> : <SortSelect sort={sort} update={updateSort} />}</div>
        {!filtered && <SponsoredPlacement key={dashboard.me.id} member={dashboard.me} />}
        {filtered && !selected ? <p className="muted" role="status">Loading posts…</p> :
          selected && 'error' in selected ? <Empty title="Post unavailable">{selected.error}</Empty> :
          shown.length ? <div className="post-stack">{shown.map((post) =>
            <FeedPost post={post} dashboard={dashboard} action={postAction} showPerson={showPerson} trackAnalytics showContext={Boolean(route.post)}
              openJob={(id) => show({ kind: 'job', id })} showReport={(id) => show({ kind: 'report', id })} key={post.id} />)}</div> :
            route.q ? <Empty title="No matching posts">Try a different search.</Empty> :
            <Empty title="Your feed is ready"><button className="text-link" onClick={() => show({ kind: 'create' })}>Write the first post</button></Empty>}
        {!route.post && route.q && search && 'data' in search && (route.offset > 0 || search.data.next !== null) && <div className="button-row">
          {route.offset > 0 && <a className="button secondary" href={`#home?q=${encodeURIComponent(route.q)}&offset=${Math.max(0, route.offset - 20)}`}>Previous</a>}
          {search.data.next !== null && <a className="button secondary" href={`#home?q=${encodeURIComponent(route.q)}&offset=${search.data.next}`}>Next</a>}
        </div>}
      </div>
      <HomeAside dashboard={dashboard} go={go} showJob={(job) => show({ kind: 'job', id: job.id })} showPerson={showPerson} action={action} />
    </div>
    {scheduled && <ScheduledFeed close={() => setScheduled(false)} revision={dashboard.notifications[0]?.id} />}
  </>;
}

function PageHeading({ title, copy, children }: { title: string; copy?: string; children?: ReactNode }) {
  return <div className="page-intro"><div><h1>{title}</h1>{copy && <p>{copy}</p>}</div>{children}</div>;
}

export function Network({ dashboard, action, showPerson }: Props) {
  const [filter, setFilter] = useState('Discover');
  const people = dashboard.people.filter((person) => filter === 'Discover' ? person.connection !== 'connected' :
    filter === 'Connections' ? person.connection === 'connected' : ['received', 'sent'].includes(person.connection));
  return <>
    <PageHeading title="My network" copy="Find people in your field and manage your connections." />
    <FilterTabs values={['Discover', 'Connections', 'Requests']} current={filter} change={setFilter} />
    {people.length ? <div className="people-grid">{people.map((person) => <article className="card person-card" key={person.id}>
      <ProfilePreview person={person} action={action} className="network-profile-preview"><button className="person-card-info" onClick={() => showPerson(person.id)}>
        <Avatar person={person} size={56} /><strong>{person.name}</strong><small>{person.headline || 'Linkedup Pro member'}</small>
      </button></ProfilePreview>
      {person.location && <span className="person-location"><MapPin size={14} /> {person.location}</span>}
      {person.connection === 'none' ? <button className="button secondary" onClick={() => action(`connections/${person.id}`, { action: 'request' }, 'Request sent')}><UserRoundPlus size={17} /> Connect</button> : <PersonAction person={person} action={action} />}
      {person.connection === 'connected' && <button className="text-link" onClick={() => action(`connections/${person.id}`, { action: 'remove' }, 'Connection removed')}>Remove connection</button>}
    </article>)}</div> : <Empty title={filter === 'Requests' ? 'No connection requests' : 'No people to show'} />}
  </>;
}

export function FilterTabs({ values, current, change }: { values: string[]; current: string; change: (value: string) => void }) {
  return <div className="filter-tabs" aria-label="Filter view">{values.map((value) => <button
    aria-pressed={current === value} key={value} onClick={() => change(value)}>{value}</button>)}</div>;
}

export function Jobs({ dashboard, action, show, area, changeArea, recommend }: Props & {
  area: string; changeArea: (value: string) => void; recommend: boolean;
}) {
  return <>
    <PageHeading title="Jobs" copy="Find opportunities and follow your applications."><div className="ai-action-row">
      {dashboard.me.aiAvailable && <a className="button secondary" href="#ai?tab=search"><Sparkles size={17} /> AI job search</a>}
      <button className="button primary" onClick={() => show({ kind: 'newJob' })}><Plus size={18} /> Post a job</button></div></PageHeading>
    <FilterTabs values={['Explore', 'My applications', 'Job alerts', 'Manage jobs']} current={area} change={changeArea} />
    {area === 'Explore' && <JobFinder key={String(recommend)} initiallyRecommended={recommend}
      dashboard={dashboard} action={action} open={(id) => show({ kind: 'job', id })} />}
    {area === 'Job alerts' && <JobAlerts />}
    {area === 'My applications' && (dashboard.applications.length ? <div className="column-stack">{dashboard.applications.map((application) => <section className="card content-card" key={application.id}>
      <div className="section-heading"><div><h2>{application.title}</h2><p className="muted">{application.company}</p></div><span className="status violet">{application.timeline[0]?.status}</span></div>
      <Timeline events={application.timeline} />
      <ResumeLink application={application} />
      <ScreeningAnswers answers={application.screeningAnswers} />
    </section>)}</div> : <Empty title="No applications yet">Jobs you apply for will appear here with status updates.</Empty>)}
    {area === 'Manage jobs' && <HiringWorkspace dashboard={dashboard} action={action} show={show} />}
  </>;
}

function LegacyProfile({ dashboard, show, action }: Props) {
  const me = dashboard.me;
  return <>
    <PageHeading title="My profile" />
    {me.onboardingStatus === 'deferred' && <section className="card content-card section-heading">
      <div><h2>Finish setting up your profile</h2><p className="muted">Add your professional details and choose what you want to do first.</p></div>
      <a className="button secondary" href={onboardingHref('/#profile', true)}>Continue setup</a>
    </section>}
    <section className="card profile-full"><div className="profile-pattern">{me.hasBanner
      ? <img src={profilePicture(me.id, 'banner')} alt="" className="profile-banner-photo" />
      : <><span /><span /><span /></>}</div>
      <div className="profile-full-info"><div className="avatar-border"><Avatar person={me} size={83} /></div>
        <button className="button secondary" onClick={() => show({ kind: 'profile' })}><Pencil size={17} /> Edit profile</button>
        <h2>{me.name}</h2><p>{me.headline || 'Linkedup Pro member'}</p>{me.location && <small><MapPin size={15} /> {me.location}</small>}
      </div>
    </section>
    {me.about && <section className="card content-card"><h2>About</h2><p className="body-copy">{me.about}</p></section>}
    <ProfileRecords id={me.id} viewer={me.id} action={action} hasPhoto={Boolean(me.image)} />
    {!!dashboard.pendingProjects.length && <section className="card content-card"><h2>Verification requests</h2>
      {dashboard.pendingProjects.map((project) => <div className="verification-request" key={project.id}>
        <p><strong>{project.owner}</strong> asked you to confirm their work.</p><ProjectItem project={project} />
        <button className="button secondary" onClick={() => action(`projects/${project.id}/verify`, {}, 'Contribution confirmed')}><Check size={17} /> Confirm contribution</button>
      </div>)}</section>}
    <section className="card content-card"><div className="section-heading"><h2>Projects</h2><button className="button secondary compact" onClick={() => show({ kind: 'project' })}><Plus size={17} /> Add a project</button></div>
      {dashboard.projects.length ? dashboard.projects.map((project) => <ProjectItem project={project} key={project.id} />) :
        <p className="muted">Add work you’re proud of and describe what you contributed.</p>}
    </section>
  </>;
}

export function Profile({ dashboard, show, action }: Props) {
  const me = dashboard.me;
  const [addSectionRequest,setAddSectionRequest] = useState(0);
  const [detailsRequest,setDetailsRequest] = useState(0);
  const [copied,setCopied] = useState(false);
  const suggestions = dashboard.people.filter((person) => person.connection !== 'connected').slice(0,3);
  const activity = dashboard.posts.filter((post) => !post.company && post.author.id === me.id).slice(0,3);
  const publicProjects = dashboard.projects.filter((project) => project.isPublic !== false);
  const strengthItems = [
    { label: 'Add a profile photo', complete: Boolean(me.image) },
    { label: 'Write a professional headline', complete: Boolean(me.headline.trim()) },
    { label: 'Add an About summary', complete: Boolean(me.about.trim()) },
    { label: 'List your key skills', complete: me.skills.length > 0 },
    { label: 'Feature a project', complete: publicProjects.length > 0 }
  ];
  const strength = Math.round(strengthItems.filter((item) => item.complete).length / strengthItems.length * 100);
  const profilePath = `/people/${encodeURIComponent(me.publicSlug ?? me.id)}`;

  async function copyProfile() {
    try {
      await navigator.clipboard.writeText(new URL(profilePath,window.location.origin).href);
      setCopied(true);
      window.setTimeout(() => setCopied(false),1800);
    } catch { setCopied(false); }
  }

  return <div className="profile-page-shell">
    {me.onboardingStatus === 'deferred' && <section className="card content-card profile-setup-callout section-heading">
      <div><h2>Finish setting up your profile</h2><p className="muted">Add your professional details and choose what you want to do first.</p></div>
      <a className="button secondary" href={onboardingHref('/#profile', true)}>Continue setup</a>
    </section>}

    <div className="profile-page-layout">
      <div className="profile-page-main">
        <section className="card profile-page-hero">
          <div className="profile-pattern">{me.hasBanner
            ? <img src={profilePicture(me.id, 'banner')} alt="" className="profile-banner-photo" />
            : <><span /><span /><span /></>}</div>
          <div className="profile-page-hero-body">
            <div className="avatar-border"><Avatar person={me} size={104} /></div>
            <div className="profile-page-identity">
              <h1>{me.name}{me.publicProfile && <BadgeCheck size={20} aria-label="Public profile" />}</h1>
              <p>{me.headline || 'Linkedup Pro member'}</p>
              <div className="profile-page-meta">
                {me.location && <span><MapPin size={15} /> {me.location}</span>}
                <span>{me.connections} {me.connections === 1 ? 'connection' : 'connections'}</span>
                <span>{publicProjects.length} public {publicProjects.length === 1 ? 'project' : 'projects'}</span>
              </div>
            </div>
            <div className="profile-page-actions">
              <button className="button primary" onClick={() => show({ kind: 'profile' })}><Pencil size={16} /> Edit profile</button>
              <button className="button secondary" onClick={() => setAddSectionRequest((value) => value + 1)}><Plus size={17} /> Add section</button>
              <button className="button secondary" onClick={() => void copyProfile()}><Copy size={16} /> {copied ? 'Copied' : 'Copy link'}</button>
            </div>
          </div>
        </section>

        <section className="card content-card profile-page-about">
          <div className="section-heading"><div><h2>About</h2><p className="body-copy">{me.about || 'Add a short summary about your experience, interests, and the work you want to be known for.'}</p></div>
            <button className="icon-btn" aria-label="Edit About" onClick={() => show({ kind: 'profile' })}><Pencil size={17} /></button></div>
        </section>

        <ProfileRecords id={me.id} viewer={me.id} action={action} hasPhoto={Boolean(me.image)}
          showOwnActions={false} hideContact addRequest={addSectionRequest} detailsRequest={detailsRequest} />

        {!!dashboard.pendingProjects.length && <section className="card content-card"><h2>Verification requests</h2>
          {dashboard.pendingProjects.map((project) => <div className="verification-request" key={project.id}>
            <p><strong>{project.owner}</strong> asked you to confirm their work.</p><ProjectItem project={project} />
            <button className="button secondary" onClick={() => action(`projects/${project.id}/verify`, {}, 'Contribution confirmed')}><Check size={17} /> Confirm contribution</button>
          </div>)}</section>}

        <section className="card content-card profile-featured-work">
          <div className="section-heading"><div><h2><Star size={19} /> Featured work</h2><p className="muted">Projects that demonstrate your contribution.</p></div>
            <button className="button secondary compact" onClick={() => show({ kind: 'project' })}><Plus size={17} /> Add project</button></div>
          {dashboard.projects.length ? <div className="profile-project-grid">{dashboard.projects.map((project) => <ProjectItem project={project} key={project.id} />)}</div> :
            <p className="muted profile-empty-copy">Add work you’re proud of and describe what you contributed.</p>}
        </section>

        <section className="card content-card profile-activity-card">
          <div className="section-heading"><div><h2><Sparkles size={19} /> Activity</h2><p className="muted">Your latest LinkedUp posts.</p></div>
            <a className="text-link" href="#home">View feed</a></div>
          {activity.length ? <div className="profile-activity-list">{activity.map((post) => <article key={post.id}>
            <span>{ago(post.createdAt)}</span><p>{post.body || (post.image || post.attachments?.length ? 'Shared new media' : 'Published an update')}</p>
            <small>{post.likes} reactions · {post.commentCount} comments</small>
          </article>)}</div> : <p className="muted profile-empty-copy">Your published posts will appear here.</p>}
        </section>
      </div>

      <aside className="profile-page-aside" aria-label="Profile insights">
        <section className="card profile-side-card">
          <div className="profile-side-heading"><span><ChartNoAxesColumn size={19} /> Profile strength</span><strong>{strength}%</strong></div>
          <div className="profile-strength-track" role="progressbar" aria-label="Profile strength" aria-valuemin={0} aria-valuemax={100} aria-valuenow={strength}>
            <span style={{ width: `${strength}%` }} /></div>
          <ul className="profile-strength-list">{strengthItems.map((item) => <li key={item.label} className={item.complete ? 'complete' : ''}>
            <span><Check size={14} /></span>{item.label}</li>)}</ul>
        </section>

        <section className="card profile-side-card">
          <div className="profile-side-heading"><span><BriefcaseBusiness size={19} /> Contact info</span>
            <button className="text-link" onClick={() => setDetailsRequest((value) => value + 1)}><Pencil size={14} /> Edit</button></div>
          <div className="profile-contact-list"><a href={`mailto:${me.email}`}><Mail size={17} /><span>{me.email}</span></a>
            {me.location && <p><MapPin size={17} /><span>{me.location}</span></p>}
            {me.publicProfile && <a href={profilePath}><Globe2 size={17} /><span>View public profile</span></a>}</div>
        </section>

        <section className="card profile-side-card">
          <div className="profile-side-heading"><span><UsersRound size={19} /> People you may know</span><a className="text-link" href="#network">See all</a></div>
          <div className="profile-network-list">{suggestions.map((person) => <div key={person.id}>
            <ProfilePreview person={person} action={action}><button className="profile-network-person" onClick={() => window.location.hash = `member?person=${encodeURIComponent(person.id)}`}>
              <Avatar person={person} size={40} /><span><strong>{person.name}</strong><small>{person.headline || 'Linkedup Pro member'}</small></span>
            </button></ProfilePreview>
            <button className="button secondary compact" onClick={() => void action(`connections/${person.id}`,
              { action: person.connection === 'received' ? 'accept' : person.connection === 'sent' ? 'remove' : 'request' },
              person.connection === 'received' ? 'Connection accepted' : person.connection === 'sent' ? 'Request withdrawn' : 'Request sent')}>
              {person.connection === 'received' ? 'Accept' : person.connection === 'sent' ? 'Requested' : 'Connect'}</button>
          </div>)}</div>
          {!suggestions.length && <p className="muted profile-empty-copy">Your network suggestions will appear here.</p>}
        </section>
      </aside>
    </div>
  </div>;
}

export function Saved({ dashboard, show, showPerson, action }: Props) {
  const [tab, setTab] = useState('Posts');
  const posts = dashboard.posts.filter((post) => post.saved);
  const jobs = dashboard.jobs.filter((job) => job.saved);
  return <>
    <PageHeading title="Saved" copy="Return to posts and jobs you’ve bookmarked." />
    <FilterTabs current={tab} values={['Posts', 'Jobs']} change={setTab} />
    {tab === 'Posts' ? posts.length ? <div className="post-stack narrow">{posts.map((post) =>
      <FeedPost key={post.id} post={post} dashboard={dashboard} action={action} showPerson={showPerson} showContext
        openJob={(id) => show({ kind: 'job', id })} showReport={(id) => show({ kind: 'report', id })} />)}</div> : <Empty title="No saved posts yet" /> :
      jobs.length ? <div className="jobs-grid">{jobs.map((job) => <JobListItem key={job.id} job={job} showJob={() => show({ kind: 'job', id: job.id })}
        save={() => void action(`jobs/${job.id}/save`, { active: false }, 'Job removed from saved')} />)}</div> : <Empty title="No saved jobs yet" />}
  </>;
}

export function SettingsView({ dashboard, action, demo, logout, reload }: {
  dashboard: Dashboard; action: Action; demo: () => void; logout: () => void; reload: () => Promise<unknown>;
}) {
  return <><PageHeading title="Settings" /><section className="card content-card"><h2>Account</h2><p className="body-copy">{dashboard.me.email}</p>
    <div className="button-row"><a className="button secondary" href="#billing?tab=invoices">Billing history</a>
      <button className="button secondary" onClick={logout}>Sign out</button>
      {dashboard.demoMode && <button className="button secondary" onClick={demo}>Switch demo account</button>}</div></section>
    <AccountSecurity dashboard={dashboard} reload={reload} />
    <ConnectedApps />
    <AccountDataSettings demo={dashboard.demoMode && /^(alex|maya|jordan|priya|daniel)@example\.test$/.test(dashboard.me.email)} />
    <PublicProfileSettings profile={dashboard.me} action={action} />
    <section className="card content-card"><h2>Recruiter discovery</h2>
      <p className="muted">Let hiring teams find your name, headline, location, skills, career status and confirmed public work when they search for candidates.</p>
      <label className="guest-check"><input type="checkbox" checked={dashboard.me.discoverableForHiring}
        onChange={(event) => void action('profile/hiring-discoverability',{ enabled: event.target.checked },'Recruiter discovery updated','PATCH')} />
        Include me in recruiter search</label>
    </section></>;
}
