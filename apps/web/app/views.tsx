'use client';

import { MemberSupport } from './member-support';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  BadgeCheck, BriefcaseBusiness, ChartNoAxesColumn, Check, ChevronDown, ChevronRight, Clock3, Copy, Globe2, ImagePlus, Mail, MapPin,
  Megaphone, Pencil, PenLine, Plus, Search, Settings, Share2, Sparkles, Star, UsersRound
} from 'lucide-react';
import {
  Avatar, Dialog, Empty, FeedPost, HomeAside, ProfilePreview, ProjectItem, ResumeLink, SortSelect, Timeline
} from './components';
import { useApiMutation, useApiResource } from './api-resource';
import { numberText, type PersonalAnalytics } from './analytics-data';
import { ago, day, type Action, type Dashboard, type Person, type Post, type View } from './data';
import { PublicProfileSettings } from './public-profile-settings';
import { ProfileIntro } from './profile-intro';
import { ProfileRecords, useProfileDetails } from './profile-records';
import { ProfileWorkCard } from './profile-work';
import { profilePicture } from './profile-records-data';
import { ScheduledFeed } from './scheduled-feed';
import { HiringWorkspace, ScreeningAnswers } from './hiring-workspace';
import { JobAlerts, JobFinder } from './job-finder';
import { JobResults } from './job-results';
import { AccountSecurity } from './account-security';
import { ConnectedApps } from './connected-apps';
import { AccountDataSettings } from './account-data-settings';
import { jobPageHref, onboardingHref } from './public-data';

export type Modal =
  | { kind: 'create'; draft?: string; jobId?: number; initial?: 'media' | 'poll' | 'collaborate' }
  | { kind: 'profile'; focus?: 'headline' | 'about' | 'skills' }
  | { kind: 'project' | 'demo' }
  | { kind: 'newJob'; company?: { id: number; name: string } }
  | { kind: 'job'; id: number }
  | { kind: 'report' | 'editJob'; id: number }
  | { kind: 'person'; id: string };
type Props = {
  dashboard: Dashboard; action: Action; show: (modal: Modal) => void; go: (view: View) => void;
  showPerson: (id: string) => void;
};

type ProfileActivityType = 'posts' | 'comments' | 'videos' | 'images' | 'articles' | 'newsletters' | 'events' | 'documents';
type ProfileActivity = {
  selected: ProfileActivityType;
  options: { id: ProfileActivityType; label: string; count: number }[];
  items: { id: string; type: string; title: string; description: string; createdAt: string; meta: string }[];
};

export function Home({ dashboard, action, show, go, showPerson }: Props) {
  const [sort, updateSort] = useState('latest');
  const [feedScope,setFeedScope] = useState<'for-you' | 'following' | 'network' | 'companies'>('for-you');
  const [scheduled, setScheduled] = useState(false);
  const router = useRouter();
  const params = useSearchParams();
  const id = Number(params.get('post'));
  const offset = Number(params.get('offset'));
  const route = {
    post: Number.isInteger(id) && id > 0 && id <= 2147483647 ? id : 0,
    q: (params.get('q') ?? '').trim().slice(0, 120),
    offset: Number.isInteger(offset) && offset >= 0 && offset <= 100_000 ? offset : 0
  };
  const { snapshot: single, refresh: refreshPost } = useApiResource<Post>(route.post ? `posts/${route.post}` : null);
  const { snapshot: search, refresh: refreshSearch } = useApiResource<{ posts: Post[]; next: number | null }>(
    !route.post && route.q ? `feed/search?q=${encodeURIComponent(route.q)}&offset=${route.offset}` : null);
  const { snapshot: platformUpdates } = useApiResource<{ id:number;title:string;body:string;publishedAt:string }[]>(
    route.post || route.q ? null : 'platform-announcements');
  const recent = dashboard.posts.filter((post) => (!post.groupId || post.showGroupInFeed) && !post.eventId && (!post.company || post.followsCompany)).slice(0, 60);
  const connected = new Set(dashboard.people.filter((person) => person.connection === 'connected').map((person) => person.id));
  const skills = dashboard.me.skills.map((skill) => skill.toLowerCase());
  const rank = (post: Post) => Number(connected.has(post.author.id) || post.followsCompany) * 4 + Number(post.prioritizeGroupContent) * 5 + Number(skills.some((skill) =>
    post.body.toLowerCase().includes(skill))) * 3 + Math.min(5, post.likes + post.commentCount);
  const scopedPosts = feedScope === 'following' ? recent.filter((post) => post.followingAuthor || post.followsCompany) :
    feedScope === 'network' ? recent.filter((post) => connected.has(post.author.id)) :
    feedScope === 'companies' ? recent.filter((post) => Boolean(post.company)) : recent;
  const posts = sort === 'popular' ? [...scopedPosts].sort((a, b) => b.likes - a.likes) :
    sort === 'recommended' ? [...scopedPosts].sort((a, b) => rank(b) - rank(a)) : scopedPosts;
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
    <div className="home-grid">
      <div className="feed-column">
        {platformUpdates && 'data' in platformUpdates && platformUpdates.data.map((item) => <section key={item.id} className="card content-card platform-announcement">
          <div><Megaphone size={16} aria-hidden="true" /> <span>Linkedup Pro announcement</span><time dateTime={item.publishedAt}>{day(item.publishedAt)}</time></div>
          <h2>{item.title}</h2><p>{item.body}</p>
        </section>)}
        <section className="card inline-post-composer" aria-label="Create a post">
          <div className="inline-composer-start">
            <Avatar person={dashboard.me} size={46} />
            <button className="inline-composer-input" type="button" onClick={() => show({ kind: 'create' })}>
              Share an idea, milestone or update...
            </button>
          </div>
          <div className="inline-composer-actions" aria-label="Quick post actions">
            <button type="button" onClick={() => show({ kind: 'create', initial: 'media' })}><ImagePlus size={19} /><span>Media</span></button>
            <button type="button" onClick={() => router.push('/publications?write=article')}><PenLine size={19} /><span>Article</span></button>
            <button type="button" onClick={() => show({ kind: 'create', initial: 'poll' })}><ChartNoAxesColumn size={19} /><span>Poll</span></button>
            <button type="button" onClick={() => show({ kind: 'create', initial: 'collaborate' })}><UsersRound size={19} /><span>Collaborate</span></button>
          </div>
        </section>
        <button type="button" className="mobile-create-fab" aria-label="Create a post" onClick={() => show({ kind: 'create' })}><Plus size={24} /></button>
        {!filtered && <div className="card home-feed-tabs" role="group" aria-label="Choose feed">
          <div>{([
            ['for-you','For you'],['following','Following'],['network','My network'],['companies','Companies']
          ] as const).map(([value,label]) => <button type="button" key={value} aria-pressed={feedScope === value}
            onClick={() => setFeedScope(value)}>{label}</button>)}</div>
          <div className="home-feed-tab-tools"><SortSelect sort={sort} update={updateSort} />
            <button className="home-scheduled-button" type="button" title="Scheduled posts" aria-label="Scheduled posts"
              onClick={() => setScheduled(true)}><Clock3 size={17} /></button></div>
        </div>}
        {filtered && <div className="section-heading feed-heading"><h2>{route.post ? 'Post' : 'Search results'}</h2>
          <Link className="text-link" href="/feed">Back to feed</Link></div>}
        {filtered && !selected ? <p className="muted" role="status">Loading posts…</p> :
          selected && 'error' in selected ? <Empty title="Post unavailable">{selected.error}</Empty> :
          shown.length ? <div className="post-stack">{shown.map((post) =>
            <FeedPost post={post} dashboard={dashboard} action={postAction} showPerson={showPerson} trackAnalytics showContext={Boolean(route.post)}
              openJob={(id) => show({ kind: 'job', id })} showReport={(id) => show({ kind: 'report', id })} key={post.id} />)}</div> :
            route.q ? <Empty title="No matching posts">Try a different search.</Empty> :
            <Empty title="Your feed is ready"><button className="text-link" onClick={() => show({ kind: 'create' })}>Write the first post</button></Empty>}
        {!route.post && route.q && search && 'data' in search && (route.offset > 0 || search.data.next !== null) && <div className="button-row">
          {route.offset > 0 && <Link className="button secondary" href={`/feed?q=${encodeURIComponent(route.q)}&offset=${Math.max(0, route.offset - 20)}`}>Previous</Link>}
          {search.data.next !== null && <Link className="button secondary" href={`/feed?q=${encodeURIComponent(route.q)}&offset=${search.data.next}`}>Next</Link>}
        </div>}
      </div>
      <HomeAside dashboard={dashboard} />
    </div>
    {scheduled && <ScheduledFeed close={() => setScheduled(false)} revision={dashboard.notifications[0]?.id} />}
  </>;
}

function PageHeading({ title, copy, children }: { title: string; copy?: string; children?: ReactNode }) {
  return <div className="page-intro"><div><h1>{title}</h1>{copy && <p>{copy}</p>}</div>{children}</div>;
}

export function FilterTabs({ values, current, change }: { values: string[]; current: string; change: (value: string) => void }) {
  return <div className="filter-tabs" aria-label="Filter view">{values.map((value) => <button
    aria-pressed={current === value} key={value} onClick={() => change(value)}>{value}</button>)}</div>;
}

export type JobsArea = 'Explore' | 'Saved' | 'Applications' | 'Job alerts' | 'Manage jobs';

export function Jobs({ dashboard, action, show, area, changeArea }: Props & {
  area: JobsArea; changeArea: (value: JobsArea) => void;
}) {
  const tracker = area === 'Saved' || area === 'Applications';
  const applications = () => changeArea('Applications');
  const areas = ['Explore', 'Job tracker', 'Job alerts', 'Manage jobs'] as const;
  return <div className="jobs-workspace">
    <PageHeading title="Jobs" copy="Find opportunities and follow your applications."><div className="ai-action-row">
      {dashboard.me.aiAvailable && <Link className="button secondary" href="/ai?tab=search"><Sparkles size={17} /> AI job search</Link>}
      <button className="button primary" onClick={() => show({ kind: 'newJob' })}><Plus size={18} /> Post a job</button></div></PageHeading>
    <div className="filter-tabs jobs-tabs" role="group" aria-label="Jobs sections">
      {areas.map((name) => <button type="button" key={name} aria-pressed={name === (tracker ? 'Job tracker' : area)} onClick={() => {
        if (name === 'Job tracker') { if (!tracker) changeArea('Saved'); }
        else changeArea(name);
      }}>{name}</button>)}
    </div>
    {area === 'Explore' && <JobFinder dashboard={dashboard} action={action} />}
    {area === 'Job alerts' && <JobAlerts />}
    {tracker && <div className="job-tracker">
      <div className="job-tracker-tabs" role="group" aria-label="Job tracker views">
        <button type="button" className="button secondary compact" aria-pressed={area === 'Saved'} onClick={() => changeArea('Saved')}>Saved</button>
        <button type="button" className="button secondary compact" aria-pressed={area === 'Applications'} onClick={applications}>Applications</button>
      </div>
      {area === 'Saved' ? <JobResults entries={dashboard.applications} action={action} /> :
        dashboard.applications.length ? <div className="column-stack">{dashboard.applications.map((application) => {
          const latest = application.timeline[0];
          return <article className="card content-card job-application-card" key={application.id}>
            <div className="section-heading"><div><h2><Link className="job-application-title" prefetch={false}
              href={jobPageHref(application.jobId,'applications')}>{application.title}</Link></h2><p className="muted">{application.company}</p></div>
              <div className="job-application-status"><span className="status violet">{latest?.status ?? 'Submitted'}</span>
                {latest && <small className="muted">Updated {day(latest.createdAt)}</small>}</div>
            </div>
            {!!application.timeline.length && <details className="job-application-timeline"><summary>Application timeline</summary><Timeline events={application.timeline} /></details>}
            <ResumeLink application={application} />
            <ScreeningAnswers answers={application.screeningAnswers} />
          </article>;
        })}</div> : <Empty title="No applications yet">Applications submitted through Linkedup Pro appear here with status updates.</Empty>}
    </div>}
    {area === 'Manage jobs' && <HiringWorkspace dashboard={dashboard} action={action} show={show} />}
  </div>;
}

function LegacyProfile({ dashboard, show, action }: Props) {
  const me = dashboard.me;
  return <>
    <PageHeading title="My profile" />
    {me.onboardingStatus === 'deferred' && <section className="card content-card section-heading">
      <div><h2>Finish setting up your profile</h2><p className="muted">Add your professional details and choose what you want to do first.</p></div>
      <Link className="button secondary" href={onboardingHref('/profile', true)}>Continue setup</Link>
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

function ShareProfile({ memberId, publicPath }: { memberId: string; publicPath?: string }) {
  const menu = useRef<HTMLDetailsElement>(null);
  const [copied, setCopied] = useState(false);
  const [copyFallback, setCopyFallback] = useState('');

  useEffect(() => {
    function dismiss(event: PointerEvent) {
      if (menu.current?.open && event.target instanceof Node && !menu.current.contains(event.target)) menu.current.open = false;
    }
    document.addEventListener('pointerdown',dismiss);
    return () => document.removeEventListener('pointerdown',dismiss);
  }, []);

  async function copy() {
    const url = new URL(publicPath ?? `/members/${encodeURIComponent(memberId)}`,window.location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setCopyFallback('');
    } catch { setCopyFallback(url); }
  }

  return <details ref={menu} className="post-menu profile-share" onToggle={(event) => {
    if (!event.currentTarget.open) { setCopied(false); setCopyFallback(''); }
  }} onKeyDown={(event) => {
    if (event.key === 'Escape' && event.currentTarget.open) {
      event.preventDefault();
      event.currentTarget.open = false;
      event.currentTarget.querySelector('summary')?.focus();
    }
  }}>
    <summary className="button secondary"><Share2 size={16} aria-hidden="true" /> Share profile <ChevronDown size={14} aria-hidden="true" /></summary>
    <div className="menu-panel profile-share-panel">
      <button type="button" onClick={() => void copy()}><Copy size={16} aria-hidden="true" /> {publicPath ? 'Copy link' : 'Copy member link'}</button>
      <Link href={`/members/${encodeURIComponent(memberId)}`} onClick={() => { if (menu.current) menu.current.open = false; }}>
        <UsersRound size={16} aria-hidden="true" /> Preview as member</Link>
      {publicPath && <Link href={publicPath} onClick={() => { if (menu.current) menu.current.open = false; }}>
        <Globe2 size={16} aria-hidden="true" /> Preview public profile</Link>}
      <Link href="/settings#public-profile" onClick={() => { if (menu.current) menu.current.open = false; }}>
        <Settings size={16} aria-hidden="true" /> Visibility settings</Link>
      {!publicPath && <p className="profile-share-note">Publish your profile to preview it and share it with guests.</p>}
      <span className="sr-only" role="status">{copied ? 'Link copied.' : ''}</span>
      {copied && <p className="profile-share-note" aria-hidden="true">Link copied.</p>}
      {copyFallback && <label className="profile-share-note">Copy this address
        <input aria-label="Profile link" readOnly value={copyFallback} onFocus={(event) => event.target.select()} /></label>}
    </div>
  </details>;
}

export function Profile({ dashboard, show, action, showPerson }: Props) {
  const me = dashboard.me;
  const [featuredSkill,setFeaturedSkill] = useState<string>();
  const [addSectionRequest,setAddSectionRequest] = useState(0);
  const [detailsRequest,setDetailsRequest] = useState(0);
  const [memberAboutOpen,setMemberAboutOpen] = useState(false);
  const [photoViewerOpen,setPhotoViewerOpen] = useState(false);
  const [bannerBusy,setBannerBusy] = useState(false);
  const [bannerReady,setBannerReady] = useState(me.hasBanner);
  const [bannerVersion,setBannerVersion] = useState(() => Date.now());
  const bannerInput = useRef<HTMLInputElement>(null);
  const [activityEditorOpen,setActivityEditorOpen] = useState(false);
  const [activityDraft,setActivityDraft] = useState<ProfileActivityType>('posts');
  const { snapshot: profileAnalytics } = useApiResource<PersonalAnalytics>('analytics/personal?days=30');
  const { snapshot: profileActivity, refresh: refreshActivity } = useApiResource<ProfileActivity>('profile/activity');
  const detailsResource = useProfileDetails(me.id,Date.parse(me.profileUpdatedAt));
  const details = detailsResource.snapshot && 'data' in detailsResource.snapshot ? detailsResource.snapshot.data : undefined;
  const activityMutation = useApiMutation();
  const suggestions = dashboard.people.filter((person) => person.connection !== 'connected').slice(0,3);
  const fallbackActivity = dashboard.posts.filter((post) => !post.company && post.author.id === me.id).slice(0,3).map((post) => ({
    id: String(post.id), type: 'post', title: post.body || (post.image || post.attachments?.length ? 'Shared new media' : 'Published an update'),
    description: '', createdAt: post.createdAt, meta: `${post.likes} reactions · ${post.commentCount} comments`
  }));
  const activityData = profileActivity && 'data' in profileActivity ? profileActivity.data : undefined;
  const activityItems = (activityData?.items ?? fallbackActivity).slice(0,3);
  const publicProjects = dashboard.projects.filter((project) => project.isPublic !== false);
  const reviewedWorkFor = (skill:string) => dashboard.projects.filter((project) =>
    project.learningSkills?.some((item) => item.toLowerCase()===skill.toLowerCase()));
  const filteredWork = featuredSkill ? reviewedWorkFor(featuredSkill) : dashboard.projects;
  const strengthItems = [
    { label: 'Add a profile photo', complete: Boolean(me.image), open: () => setDetailsRequest((value) => value + 1) },
    { label: 'Write a professional headline', complete: Boolean(me.headline.trim()), open: () => show({ kind: 'profile', focus: 'headline' }) },
    { label: 'Add an About summary', complete: Boolean(me.about.trim()), open: () => show({ kind: 'profile', focus: 'about' }) },
    { label: 'List your key skills', complete: me.skills.length > 0, open: () => show({ kind: 'profile', focus: 'skills' }) },
    { label: 'Feature a project', complete: publicProjects.length > 0, open: () => show({ kind: 'project' }) }
  ];
  const strength = Math.round(strengthItems.filter((item) => item.complete).length / strengthItems.length * 100);
  const nextSuggestion = strengthItems.find((item) => !item.complete);
  const publicPath = me.publicProfile ? `/people/${encodeURIComponent(me.publicSlug ?? me.id)}` : undefined;
  const contactEmail = details?.contactEmail || me.email;
  const joinedLabel = new Intl.DateTimeFormat('en',{ month: 'long', year: 'numeric' }).format(new Date(me.joinedAt));

  useEffect(() => {
    if (activityData) setActivityDraft(activityData.selected);
  }, [activityData]);
  useEffect(() => setBannerReady(me.hasBanner),[me.hasBanner]);

  async function saveActivityPreference() {
    const saved = await activityMutation.save('profile/activity',{ type: activityDraft },'PATCH');
    if (!saved) return;
    refreshActivity();
    setActivityEditorOpen(false);
  }

  async function uploadBackground(file: File) {
    if (bannerBusy) return;
    const body = new FormData();
    body.set('image',file);
    setBannerBusy(true);
    try {
      if (await action('profile/media/banner',body,'Background image saved','PUT')) {
        setBannerReady(true);
        setBannerVersion(Date.now());
      }
    } finally { setBannerBusy(false); }
  }

  return <div className="profile-page-shell">
    {me.onboardingStatus === 'deferred' && <section className="card content-card profile-setup-callout section-heading">
      <div><h2>Finish setting up your profile</h2><p className="muted">Add your professional details and choose what you want to do first.</p></div>
      <Link className="button secondary" href={onboardingHref('/profile', true)}>Continue setup</Link>
    </section>}

    <div className="profile-page-layout">
      <div className="profile-page-main">
        <section className="card profile-page-hero">
          <div className="profile-pattern">{bannerReady
            ? <img src={`${profilePicture(me.id, 'banner')}?v=${bannerVersion}`} alt="Profile background" className="profile-banner-photo" />
            : <><span /><span /><span /></>}
            <input ref={bannerInput} className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) void uploadBackground(file);
            }} />
            <button className="profile-background-action" type="button" disabled={bannerBusy} onClick={() => bannerInput.current?.click()}
              aria-label={bannerBusy ? 'Uploading background' : bannerReady ? 'Change background image' : 'Add background image'}
              title={bannerReady ? 'Change background image' : 'Add background image'}>
              <ImagePlus size={18} /><span className="sr-only">{bannerBusy ? 'Uploading background' : bannerReady ? 'Change background image' : 'Add background image'}</span>
            </button>
          </div>
          <div className="profile-page-hero-body">
            {me.image ? <button className="avatar-border profile-photo-trigger" type="button" onClick={() => setPhotoViewerOpen(true)}
              aria-label={`Open ${me.name}'s profile photo`} title="View profile photo"><Avatar person={me} size={104} /></button> :
              <div className="avatar-border"><Avatar person={me} size={104} /></div>}
            <div className="profile-page-identity">
              <h1><button type="button" className="profile-member-name" onClick={() => setMemberAboutOpen(true)}
                aria-label={`About ${me.name}`} title="About this member">{me.name}</button>
                {me.publicProfile && <BadgeCheck size={20} aria-label="Public profile" />}</h1>
              <ProfileIntro headline={me.headline} location={me.location} details={details} />
              <div className="profile-page-meta">
                <Link href="/network?tab=connections">{me.connections} {me.connections === 1 ? 'connection' : 'connections'}</Link>
                <Link href="#featured-work" onClick={() => setFeaturedSkill(undefined)}>{publicProjects.length} public {publicProjects.length === 1 ? 'project' : 'projects'}</Link>
              </div>
            </div>
            <div className="profile-page-actions">
              <button className="button primary" onClick={() => show({ kind: 'profile' })}><Pencil size={16} /> Edit profile</button>
              <button className="button secondary" onClick={() => setAddSectionRequest((value) => value + 1)}><Plus size={17} /> Add section</button>
              <ShareProfile memberId={me.id} publicPath={publicPath} />
            </div>
          </div>
        </section>

        <section className="card content-card profile-page-about">
          <div className="section-heading"><div><h2>About</h2><p className="body-copy">{me.about || 'Add a short summary about your experience, interests, and the work you want to be known for.'}</p></div>
            <button className="icon-btn" aria-label="Edit About" onClick={() => show({ kind: 'profile', focus: 'about' })}><Pencil size={17} /></button></div>
        </section>

        <section id="featured-work" className="card content-card profile-featured-work" aria-labelledby="featured-work-heading" tabIndex={-1}>
          <div className="section-heading"><div><h2 id="featured-work-heading"><Star size={19} /> Featured work</h2><p className="muted">Projects that demonstrate your contribution.</p></div>
            <button className="button secondary compact" onClick={() => show({ kind: 'project' })}><Plus size={17} /> Add project</button></div>
          {featuredSkill && <div className="project-tags"><span className="status violet">{featuredSkill}</span>
            <button className="text-link" type="button" onClick={() => setFeaturedSkill(undefined)}>Show all projects</button></div>}
          {filteredWork.length ? <div className="profile-project-grid">{filteredWork.map((project) => <ProfileWorkCard project={project} action={action} key={project.id} />)}</div> :
            <p className="muted profile-empty-copy">Add work you’re proud of and describe what you contributed.</p>}
        </section>

        {nextSuggestion && <section className="card profile-next-suggestion" aria-labelledby="profile-suggestion-heading">
          <h2 id="profile-suggestion-heading"><Sparkles size={16} /> Suggested for you</h2>
          <button type="button" className="text-link" onClick={nextSuggestion.open}>{nextSuggestion.label}<ChevronRight size={15} /></button>
        </section>}

        <section className="card content-card profile-analytics-card">
          <div className="profile-analytics-heading"><div><h2><ChartNoAxesColumn size={19} /> Analytics</h2>
            <p>Private performance insights from the last 30 days.</p></div><Link className="text-link" href="/analytics">View all analytics</Link></div>
          {!profileAnalytics && <div className="profile-analytics-loading" aria-label="Loading profile analytics"><span /><span /><span /><span /></div>}
          {profileAnalytics && 'error' in profileAnalytics && <p className="profile-analytics-error" role="alert">Analytics could not be loaded right now.</p>}
          {profileAnalytics && 'data' in profileAnalytics && <dl className="profile-analytics-metrics">
            <div><dt>Profile views</dt><dd>{numberText(profileAnalytics.data.profile.views)}</dd><small>{numberText(profileAnalytics.data.profile.visitors)} unique visitors</small></div>
            <div><dt>Search appearances</dt><dd>{numberText(profileAnalytics.data.profile.appearances)}</dd><small>LinkedUp search results</small></div>
            <div><dt>Post impressions</dt><dd>{numberText(profileAnalytics.data.content.impressions)}</dd><small>{numberText(profileAnalytics.data.content.reach)} members reached</small></div>
            <div><dt>Engagements</dt><dd>{numberText(profileAnalytics.data.content.likes + profileAnalytics.data.content.comments)}</dd><small>{numberText(profileAnalytics.data.content.likes)} reactions · {numberText(profileAnalytics.data.content.comments)} comments</small></div>
          </dl>}
        </section>

        <ProfileRecords id={me.id} viewer={me.id} action={action} resource={detailsResource} hasPhoto={Boolean(me.image)}
          showOwnActions={false} hideContact addRequest={addSectionRequest} detailsRequest={detailsRequest}
          evidenceTarget="#featured-work" evidenceForSkill={(skill) => reviewedWorkFor(skill).length ? () => setFeaturedSkill(skill) : undefined} />

        {!!dashboard.pendingProjects.length && <section className="card content-card"><h2>Verification requests</h2>
          {dashboard.pendingProjects.map((project) => <div className="verification-request" key={project.id}>
            <p><strong>{project.owner}</strong> asked you to confirm their work.</p><ProjectItem project={project} />
            <button className="button secondary" onClick={() => action(`projects/${project.id}/verify`, {}, 'Contribution confirmed')}><Check size={17} /> Confirm contribution</button>
          </div>)}</section>}

        <section className="card content-card profile-activity-card">
          <div className="section-heading"><div><h2><Sparkles size={19} /> Activity</h2><p className="muted">
            <strong>{numberText(me.followers ?? 0)} followers</strong><span> · </span><strong>{numberText(me.followingCount ?? 0)} following</strong>
            <span> · Showing {activityData?.options.find((option) => option.id === activityData.selected)?.label ?? 'Posts'}.</span>
          </p></div><div className="profile-activity-actions">
            <button className="icon-btn profile-activity-edit" type="button" aria-label="Choose activity content" title="Edit activity view"
              onClick={() => { setActivityDraft(activityData?.selected ?? 'posts'); setActivityEditorOpen(true); }}><Pencil size={17} /></button>
            <button className="button primary compact" onClick={() => show({ kind: 'create' })}><Plus size={16} /> Create post</button>
            <Link className="text-link" href="/feed">View feed</Link>
          </div></div>
          {profileActivity && 'error' in profileActivity && <p className="profile-analytics-error" role="alert">Activity could not be loaded right now.</p>}
          {activityItems.length ? <div className="profile-activity-list">{activityItems.map((item) => <article key={`${item.type}-${item.id}`}>
            <span>{ago(item.createdAt)}</span><p>{item.title}</p>{item.description && <em>{item.description}</em>}
            <small>{item.meta}</small>
          </article>)}</div> : <p className="muted profile-empty-copy">No {activityData?.selected ?? 'post'} activity in the past 360 days.</p>}
        </section>
      </div>

      <aside className="profile-page-aside" aria-label="Profile insights">
        <details className="card profile-side-card profile-strength-card">
          <summary className="profile-side-heading">
            <span>{strength === 100 ? <><Check size={19} /> Profile complete</> : <><ChartNoAxesColumn size={19} /> Profile strength</>}</span>
            <span className="profile-strength-summary">{strength < 100 && <strong>{strength}%</strong>}<ChevronDown size={16} aria-hidden="true" /></span>
          </summary>
          <div className="profile-strength-track" role="progressbar" aria-label="Profile strength" aria-valuemin={0} aria-valuemax={100} aria-valuenow={strength}>
            <span style={{ width: `${strength}%` }} /></div>
          <ul className="profile-strength-list">{strengthItems.map((item) => <li key={item.label} className={item.complete ? 'complete' : ''}>
            <span aria-hidden="true"><Check size={14} /></span>
            {item.complete ? <><span className="sr-only">Completed </span>{item.label}</> :
              <button type="button" className="text-link" onClick={item.open}>{item.label}</button>}</li>)}</ul>
        </details>

        <section className="card profile-side-card">
          <div className="profile-side-heading"><span><BriefcaseBusiness size={19} /> Contact info</span>
            <button className="text-link" onClick={() => setDetailsRequest((value) => value + 1)}><Pencil size={14} /> Edit</button></div>
          <div className="profile-contact-list"><a href={`mailto:${contactEmail}`}><Mail size={17} /><span>{contactEmail}</span></a>
            {details?.website && <a href={details.website} target="_blank" rel="noopener noreferrer"><Globe2 size={17} /><span>{details.website}</span></a>}</div>
        </section>

        <section className="card profile-side-card">
          <div className="profile-side-heading"><span><UsersRound size={19} /> People you may know</span><Link className="text-link" href="/network">See all</Link></div>
          <div className="profile-network-list">{suggestions.map((person) => <div key={person.id}>
            <ProfilePreview person={person} action={action}><button className="profile-network-person" onClick={() => showPerson(person.id)}>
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
    {activityEditorOpen && <Dialog title="What content do you want to show first?" close={() => setActivityEditorOpen(false)}
      error={activityMutation.error} className="activity-preference-dialog">
      <p className="activity-preference-intro">Choose the activity visitors see first. Recent activity includes content from the past 360 days.</p>
      <fieldset className="activity-preference-options" disabled={activityMutation.busy}>
        <legend className="sr-only">Activity content type</legend>
        {(activityData?.options ?? ([
          { id: 'posts', label: 'Posts', count: 0 }, { id: 'comments', label: 'Comments', count: 0 },
          { id: 'videos', label: 'Videos', count: 0 }, { id: 'images', label: 'Images', count: 0 },
          { id: 'articles', label: 'Articles', count: 0 }, { id: 'newsletters', label: 'Newsletters', count: 0 },
          { id: 'events', label: 'Events', count: 0 }, { id: 'documents', label: 'Documents', count: 0 }
        ] satisfies ProfileActivity['options'])).map((option) => <label key={option.id} className={activityDraft === option.id ? 'selected' : ''}>
          <input type="radio" name="profile-activity" value={option.id} checked={activityDraft === option.id}
            onChange={() => setActivityDraft(option.id)} />
          <span><strong>{option.label}</strong><small>{option.count
            ? `${numberText(option.count)} ${option.count === 1 ? 'item' : 'items'} in the past 360 days`
            : 'No activity in the past 360 days'}</small></span>
        </label>)}
      </fieldset>
      <div className="dialog-footer"><button className="button secondary" type="button" onClick={() => setActivityEditorOpen(false)}>Cancel</button>
        <button className="button primary" type="button" disabled={activityMutation.busy} onClick={() => void saveActivityPreference()}>
          {activityMutation.busy ? 'Saving…' : 'Save'}</button></div>
    </Dialog>}
    {memberAboutOpen && <Dialog title="About this member" close={() => setMemberAboutOpen(false)} className="member-about-dialog">
      <section className="member-about-section" aria-labelledby="member-account-history">
        <h3 id="member-account-history">Account history</h3>
        <dl className="member-history-list">
          <div><span className="member-history-icon"><Clock3 size={18} /></span><div><dt>Joined LinkedUp</dt><dd>{joinedLabel}</dd></div></div>
          <div><span className="member-history-icon"><Pencil size={18} /></span><div><dt>Profile details</dt><dd>Updated {ago(me.profileUpdatedAt)}</dd></div></div>
          <div><span className="member-history-icon"><ImagePlus size={18} /></span><div><dt>Profile photo</dt><dd>{me.image ? 'Photo added' : 'No profile photo added'}</dd></div></div>
        </dl>
      </section>
      <section className="member-about-section member-verification-section" aria-labelledby="member-verifications">
        <h3 id="member-verifications">Verifications <BadgeCheck size={21} /></h3>
        <div className={`member-verification-status ${me.emailVerified ? 'verified' : 'pending'}`}>
          <span><Mail size={19} /></span><div><strong>Email address</strong>
            <p>{me.emailVerified ? 'Verified by LinkedUp' : 'Not verified yet'}</p></div>
          <b>{me.emailVerified ? 'Verified' : 'Pending'}</b>
        </div>
        <div className={`member-verification-status ${me.publicProfile ? 'verified' : 'private'}`}>
          <span><Globe2 size={19} /></span><div><strong>Profile visibility</strong>
            <p>{me.publicProfile ? 'Public profile is available' : 'Profile is visible to signed-in members'}</p></div>
          <b>{me.publicProfile ? 'Public' : 'Private'}</b>
        </div>
        <p className="member-verification-note">LinkedUp only shows verification completed through its own account system. Government ID verification is not claimed unless it has been completed and recorded.</p>
      </section>
      <div className="dialog-footer"><button className="button primary" type="button" onClick={() => setMemberAboutOpen(false)}>Done</button></div>
    </Dialog>}
    {photoViewerOpen && me.image && <Dialog title={`${me.name}'s profile photo`} close={() => setPhotoViewerOpen(false)} className="profile-photo-dialog">
      <div className="profile-photo-viewer"><img src={me.image} alt={`${me.name}'s profile photo`} /></div>
    </Dialog>}
  </div>;
}

export function Saved({ dashboard, show, showPerson, action }: Props) {
  const router = useRouter();
  const posts = dashboard.posts.filter((post) => post.saved);
  return <>
    <PageHeading title="Saved" copy="Return to posts and jobs you’ve bookmarked." />
    <FilterTabs current="Posts" values={['Posts', 'Jobs']} change={(tab) => { if (tab === 'Jobs') router.push('/jobs?tab=saved'); }} />
    {posts.length ? <div className="post-stack narrow">{posts.map((post) =>
      <FeedPost key={post.id} post={post} dashboard={dashboard} action={action} showPerson={showPerson} showContext
        openJob={(id) => show({ kind: 'job', id })} showReport={(id) => show({ kind: 'report', id })} />)}</div> : <Empty title="No saved posts yet" />}
  </>;
}

export function SettingsView({ dashboard, action, demo, logout, reload }: {
  dashboard: Dashboard; action: Action; demo: () => void; logout: () => void; reload: () => Promise<unknown>;
}) {
  return <><PageHeading title="Settings" /><section className="card content-card"><h2>Account</h2><p className="body-copy">{dashboard.me.email}</p>
    <div className="button-row"><Link className="button secondary" href="/billing?tab=invoices">Billing history</Link>
      <button className="button secondary" onClick={logout}>Sign out</button>
      {dashboard.demoMode && <button className="button secondary" onClick={demo}>Switch demo account</button>}</div></section>
    <AccountSecurity dashboard={dashboard} reload={reload} />
    <ConnectedApps />
    <MemberSupport />
    <AccountDataSettings demo={dashboard.demoMode && /^(alex|maya|jordan|priya|daniel)@example\.test$/.test(dashboard.me.email)} />
    <PublicProfileSettings profile={dashboard.me} action={action} />
    <section className="card content-card"><h2>Recruiter discovery</h2>
      <p className="muted">Let hiring teams find your name, headline, location, skills, career status and confirmed public work when they search for candidates.</p>
      <label className="guest-check"><input type="checkbox" checked={dashboard.me.discoverableForHiring}
        onChange={(event) => void action('profile/hiring-discoverability',{ enabled: event.target.checked },'Recruiter discovery updated','PATCH')} />
        Include me in recruiter search</label>
    </section></>;
}
