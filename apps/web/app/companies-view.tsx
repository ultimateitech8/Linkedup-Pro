'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BadgeCheck, BriefcaseBusiness, Check, Globe2, Link2, MapPin, MessageSquare, Package, Pencil, Pin, Plus, UsersRound } from 'lucide-react';
import { Avatar, BrandAvatar, Empty, FeedPost } from './components';
import { CompanyProfileForm, CompanyUpdateForm, ShowcaseForm } from './company-forms';
import { mayManageCompany, roleName, type CompanyDetail, type CompanyMember, type CompanyPage, type Showcase } from './company-data';
import { api, companyImagePath, day, type Action, type Dashboard } from './data';
import { FilterTabs, type Modal } from './views';
import { CompanyVerification } from './company-verification';
import { CompanyDirectory, CompanyInbox, CompanyJobList, CompanyLife, CompanyPermissions, CompanyProjects, InterestedCandidates } from './company-workspace';

type Route = { company: number; page: number | null } | null;
type Panel = 'create' | 'edit' | 'update' | 'showcase';
type Decision = 'approve' | 'decline' | 'promote' | 'demote' | 'transfer' | 'remove';
const directoryTabs = ['Discover', 'Following', 'Managed pages'];
const tabs = ['Overview', 'Updates', 'Jobs', 'People', 'Life', 'Team projects', 'Products & showcases', 'Inbox'];
const decisions = { approve: 'Request approved', decline: 'Request declined', promote: 'Admin added', demote: 'Role updated',
  transfer: 'Ownership transferred', remove: 'Member removed' };

const companyTabs = {
  Overview: '', Updates: 'updates', Jobs: 'jobs', People: 'people', Life: 'life',
  'Team projects': 'projects', 'Products & showcases': 'showcases', Inbox: 'inbox', Manage: 'manage'
} as const;

function plural(count: number, label: string) { return `${count} ${label}${count === 1 ? '' : 's'}`; }

function CompanyCard({ item, open }: { item: CompanyPage; open: () => void }) {
  return <article className="card company-page-card">
    <div className="company-card-banner">
      {item.hasBanner && <img src={companyImagePath(item, 'banner')} alt={item.bannerAlt} loading="lazy" />}
    </div>
    <div className="company-card-content"><div className="company-logo-tile"><BrandAvatar brand={item} size={52} /></div>
      <h2><button className="group-title-link" onClick={open}>{item.name}</button>
        {item.verified && <BadgeCheck size={17} className="verified-icon" aria-label="Verified company domain" />}</h2>
      <p className="company-card-meta">{item.industry} · {item.headquarters}</p>
      <p className="company-card-description">{item.description}</p>
      <div className="company-card-signals"><span><BriefcaseBusiness size={15} /> {plural(item.openRoles, 'open role')}</span>
        {item.connectionsHere>0 && <span><UsersRound size={15} /> {plural(item.connectionsHere, 'connection')} here</span>}</div>
      <div className="company-card-footer"><span className="company-followers"><UsersRound size={16} />{plural(item.followerCount, 'follower')}</span>
        {item.following && <span className="status green"><Check size={14} /> Following</span>}
        {mayManageCompany(item) && <span className="status violet">{item.role === 'owner' ? 'Owner' : 'Admin'}</span>}
      </div>
    </div>
  </article>;
}

function MemberSummary({ member, note }: { member: CompanyMember; note?: string }) {
  return <div className="group-person-summary"><Avatar person={member} size={38} /><div>
    <strong>{member.name}</strong>{(note || member.headline) && <small>{note || member.headline}</small>}
  </div></div>;
}

export function CompaniesView({ id, dashboard, action, showModal, showPerson, manageJobs, refreshDashboard }: {
  id?: number; dashboard: Dashboard; action: Action; showModal: (modal: Modal) => void; showPerson: (id: string) => void; manageJobs: (company: number) => void;
  refreshDashboard: () => Promise<unknown>;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const preferredTab = params.get('tab');
  const showcaseId = Number(params.get('page'));
  const route: Route = id ? { company: id, page: Number.isSafeInteger(showcaseId) && showcaseId>0 ? showcaseId : null } : null;
  const directory = preferredTab === 'following' ? 'Following' : preferredTab === 'managed' ? 'Managed pages' : 'Discover';
  const tab = Object.keys(companyTabs).find((name) => companyTabs[name as keyof typeof companyTabs] === preferredTab) ?? 'Overview';
  const followIntent = params.get('intent') === 'follow';

  const [detail, setDetail] = useState<CompanyDetail | null>(null);
  const [peopleQuery, setPeopleQuery] = useState('');
  const [connectionsOnly, setConnectionsOnly] = useState(false);
  const [directoryRevision, setDirectoryRevision] = useState(0);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [editingPage, setEditingPage] = useState<Showcase | undefined>();
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const loadGeneration = useRef(0);
  const companyId = route?.company ?? null;
  const latestNotice = dashboard.notifications.find((notice) => notice.category === 'Companies')?.id;
  const jobRevision = dashboard.jobs.filter((job) => companyId !== null && job.companyId === companyId)
    .map((job) => `${job.id}:${job.closed}:${job.saved}`).join(',');

  const load = useCallback(async (id: number | null, signal?: AbortSignal) => {
    const generation = ++loadGeneration.current;
    if (!id) {
      setDetail(null);
      setError('');
      return;
    }
    try {
      const company = await api<CompanyDetail>(`companies/${id}`, { signal });
      if (signal?.aborted || generation !== loadGeneration.current || Number(window.location.pathname.split('/')[2]) !== id) return;
      setDetail(company);
      setError('');
    } catch (failure) {
      if (!signal?.aborted && generation === loadGeneration.current && Number(window.location.pathname.split('/')[2]) === id) setError((failure as Error).message);
    }
  }, []);

  useEffect(() => {
    setPeopleQuery('');
    setConnectionsOnly(false);
  }, [companyId]);

  useEffect(() => {
    setPanel(null);
    setEditingPage(undefined);
    setStatus('');
  }, [companyId, showcaseId]);

  useEffect(() => {
    const controller = new AbortController();
    void load(companyId, controller.signal);
    return () => controller.abort();
  }, [companyId, jobRevision, latestNotice, load]);

  function open(next: Route, tab?: string) {
    const params = new URLSearchParams();
    if (next?.page) params.set('page', String(next.page));
    if (tab) params.set('tab', tab);
    const path = next ? `/companies/${next.company}` : '/companies';
    const href = params.size ? path + '?' + params.toString() : path;
    if (window.location.pathname + window.location.search === href) void load(next?.company ?? null);
    else router.push(href);
    setPanel(null);
  }

  function setTab(next: string) {
    if (!companyId) return;
    const selected = companyTabs[next as keyof typeof companyTabs];
    router.push(`/companies/${companyId}${selected ? '?tab=' + selected : ''}`, { scroll: false });
  }

  function setDirectory(next: string) {
    router.push(next === 'Following' ? '/companies?tab=following' : next === 'Managed pages' ? '/companies?tab=managed' : '/companies', { scroll: false });
  }

  async function share() {
    const path = company && !route?.page ? `/companies/${company.id}` : window.location.pathname + window.location.search;
    const url = new URL(path, window.location.origin).href;
    try { await navigator.clipboard.writeText(url); setStatus('Link copied.'); }
    catch { setStatus(url); }
  }

  const refreshAfter: Action = async (path, body, success, method) => {
    const ok = await action(path, body, success, method);
    if (ok) await load(companyId);
    return ok;
  };

  const run: Action = async (path, body, success, method) => {
    setBusy(true);
    try { return await refreshAfter(path, body, success, method); }
    finally { setBusy(false); }
  };

  const company = detail?.company.id === companyId ? detail.company : null;
  const page = route?.page && company ? detail?.pages.find((item) => item.id === route.page) : undefined;
  const canManage = company ? mayManageCompany(company) : false;
  const isOwner = company?.role === 'owner';
  const people = detail?.team.filter((member) => (!connectionsOnly || member.connected) &&
    `${member.name} ${member.headline}`.toLowerCase().includes(peopleQuery.trim().toLowerCase())) ?? [];

  function review(member: CompanyMember, decision: Decision) {
    if (!company) return;
    if (decision === 'transfer' && !window.confirm(`Transfer ownership of ${company.name} to ${member.name}?`)) return;
    void run(`companies/${company.id}/members/${member.id}`, { action: decision }, decisions[decision]);
  }

  let content;
  if (error) {
    content = <section className="card content-card">
      <p className="form-error" role="alert">{error}</p>
      <div className="button-row"><button className="button secondary" onClick={() => void load(companyId)}>Try again</button>
        {companyId && <button className="button secondary" onClick={() => open(null)}>Back to companies</button>}</div>
    </section>;
  } else if (company && detail && route?.page) {
    content = <>
      <button className="text-link group-back" onClick={() => open({ company: company.id, page: null }, 'showcases')}>
        Back to {company.name}</button>
      {page ? <article className="card company-showcase-detail">
        <div className="company-showcase-heading"><BrandAvatar brand={company} size={56} /><div><span className="status violet">{page.kind}</span>
          <h1>{page.title}</h1><p className="muted">{company.name}</p></div></div>
        <p className="body-copy">{page.description}</p>
        <div className="button-row">
          {page.url && <a className="button primary" href={page.url} target="_blank" rel="noreferrer"><Globe2 size={17} /> Visit website</a>}
          <button className="button secondary" onClick={() => void share()}><Link2 size={17} /> Copy page link</button>
          {company.permissions.content && <button className="button secondary" onClick={() => { setEditingPage(page); setPanel('showcase'); }}>
            <Pencil size={17} /> Edit page</button>}
          {company.permissions.content && <button className="text-link" disabled={busy} onClick={async () => {
            if (!window.confirm('Permanently delete this page?')) return;
            if (await run(`companies/${company.id}/pages/${page.id}`, undefined, 'Page deleted', 'DELETE')) {
              open({ company: company.id, page: null }, 'showcases');
            }
          }}>Delete page</button>}
        </div>
        {status && <p className="form-status event-share-notice" role="status">{status}</p>}
      </article> : <Empty title="This page is unavailable" />}
    </>;
  } else if (company && detail) {
    const availableTabs = canManage || Object.values(company.permissions).some(Boolean) ? [...tabs, 'Manage'] : tabs;
    const activeTab = availableTabs.includes(tab) ? tab : 'Overview';
    content = <>
      <button className="text-link group-back" onClick={() => open(null)}>Back to companies</button>
      <section className="card company-detail">
        <div className="company-hero-banner">
          {company.hasBanner && <img src={companyImagePath(company, 'banner')} alt={company.bannerAlt} />}
        </div>
        <div className="company-hero-content">
          <div className="company-logo-tile"><BrandAvatar brand={company} size={72} /></div>
          <div className="company-hero-heading"><div>
            <h1>{company.name}</h1>{company.verified && <span className="status green"><BadgeCheck size={16} /> Verified company domain</span>}
            <p className="company-hero-meta"><span>{company.industry}</span><span><MapPin size={16} />{company.headquarters}</span>
              <span><UsersRound size={17} />{plural(company.followerCount, 'follower')}</span>
              {company.connectionsHere>0 && <button type="button" className="text-link" onClick={() => { setConnectionsOnly(true); setTab('People'); }}>
                {plural(company.connectionsHere, 'connection')} here</button>}</p>
          </div>{canManage && <button className="button secondary" onClick={() => setPanel('edit')}><Pencil size={17} /> Edit company</button>}</div>
          <div className="company-hero-actions">
            <button className={`button ${company.following ? 'secondary' : 'primary'}`} aria-pressed={company.following} disabled={busy}
              onClick={() => void run(`companies/${company.id}/follow`, { active: !company.following }, company.following ? 'Company unfollowed' : 'Company followed')}>
              {company.following ? <Check size={17} /> : <Plus size={17} />} {company.following ? 'Following' : 'Follow company'}
            </button>
            <button type="button" className="button secondary" onClick={() => setTab('Jobs')}><BriefcaseBusiness size={17} /> View jobs</button>
            <button type="button" className="button secondary" onClick={() => setTab('Inbox')}><MessageSquare size={17} /> {company.permissions.content || company.permissions.hiring ? 'Page inbox' : 'Message company'}</button>
            {company.ctaUrl && <a className="button secondary" href={company.ctaUrl} target="_blank" rel="noreferrer"><Globe2 size={17} />{company.ctaLabel}</a>}
            <button className="button secondary" onClick={() => void share()}><Link2 size={17} /> Copy company link</button>
          </div>
          {followIntent && !company.following && <p className="muted event-share-notice">Follow this company to get its updates in your feed.</p>}
          {status && <p className="form-status event-share-notice" role="status">{status}</p>}
        </div>
      </section>
      <FilterTabs values={availableTabs} current={activeTab} change={(next) => { setTab(next); if (next !== activeTab) void load(company.id); }} />
      {activeTab === 'Overview' && <div className="column-stack">
        <section className="card content-card"><h2>About</h2><p className="body-copy">{company.description}</p>
          <dl className="company-facts">
            <div><dt>Industry</dt><dd>{company.industry}</dd></div>
            <div><dt>Company size</dt><dd>{company.size} employees</dd></div>
            <div><dt>Headquarters</dt><dd>{company.headquarters}</dd></div>
            <div><dt>Workplace</dt><dd>{company.workplace}</dd></div>
          </dl>
          {company.website && <a className="text-link company-site-link" href={company.website} target="_blank" rel="noreferrer"><Globe2 size={16} /> Visit company website</a>}
        </section>
        {company.locations.length > 0 && <section className="card content-card"><h2>Other locations</h2>
          <div className="company-locations">{company.locations.map((place) => <span className="status" key={place}><MapPin size={14} />{place}</span>)}</div>
        </section>}
        {company.culture && <section className="card content-card"><h2>Life at {company.name}</h2><p className="body-copy">{company.culture}</p></section>}
        <div className="company-life-grid">
          <section className="card content-card"><h2>{plural(company.openRoles,'open role')}</h2>
            <ul>{detail.jobs.slice(0,3).map((job) => <li key={job.id}><Link className="text-link" href={`/jobs/${job.id}`}>{job.title}</Link></li>)}</ul>
            <button className="text-link" type="button" onClick={() => setTab('Jobs')}>See company jobs</button></section>
          {detail.posts[0] && <section className="card content-card"><h2>{detail.posts[0].id === detail.life.pinnedPostId ? 'Pinned update' : 'Latest update'}</h2>
            <p className="review-excerpt">{detail.posts[0].body}</p><button className="text-link" type="button" onClick={() => setTab('Updates')}>See company updates</button></section>}
        </div>
      </div>}
      {activeTab === 'Updates' && <>
        <div className="section-heading group-section-heading"><h2>Company updates</h2>
          {company.permissions.content && <button className="button primary compact" onClick={() => setPanel('update')}><Plus size={17} /> Post an update</button>}</div>
        {detail.posts.length ? <div className="post-stack">{detail.posts.map((post) => <div key={post.id}>
          {(company.permissions.content || post.id===detail.life.pinnedPostId) && <div className="company-pin-row">
            {post.id===detail.life.pinnedPostId && <span className="status violet"><Pin size={14} /> Pinned update</span>}
            {company.permissions.content && <button className="text-link" disabled={busy} type="button" onClick={() => {
              const pinned = post.id===detail.life.pinnedPostId;
              void run(`companies/${company.id}/pinned-update`,{ post:pinned ? null : post.id },pinned ? 'Update unpinned' : 'Update pinned','PATCH');
            }}>{post.id===detail.life.pinnedPostId ? 'Unpin' : 'Pin update'}</button>}
          </div>}
          <FeedPost post={post} dashboard={dashboard} trackAnalytics
          action={refreshAfter} showPerson={showPerson} showReport={(id) => showModal({ kind: 'report', id })}
          hideDiscussion={company.permissions.content ? (id) => { if (!busy) void run(`companies/${company.id}/updates/${id}`, { hide: true }, 'Update hidden'); } : undefined} />
        </div>)}</div> :
          <Empty title="No company updates yet" />}
      </>}
      {activeTab === 'Jobs' && <CompanyJobList key={company.id} detail={detail} dashboard={dashboard} run={run}
        manageJobs={() => manageJobs(company.id)} postJob={() => showModal({ kind:'newJob',company:{ id:company.id,name:company.name } })} />}
      {activeTab === 'People' && <section className="card content-card">
        <div className="section-heading"><div><h2>People</h2><p className="muted">{plural(company.employeeCount, 'team member')}</p></div>
          {!isOwner && <button className={`button ${company.role === 'none' ? 'primary' : 'secondary'} compact`} disabled={busy} onClick={() => {
            const join = company.role === 'none';
            void run(`companies/${company.id}/membership`, { join }, join ? 'Request sent' :
              company.role === 'requested' ? 'Request cancelled' : 'Left company');
          }}>{company.role === 'none' ? 'Confirm employment' : company.role === 'requested' ? 'Cancel confirmation request' : 'Remove employment'}</button>}
        </div>
        <div className="company-people-tools"><label><span className="sr-only">Search team</span><input type="search" placeholder="Search team by name or role" value={peopleQuery}
          onChange={(event) => setPeopleQuery(event.target.value)} /></label>
          <button type="button" className="button secondary compact" aria-pressed={connectionsOnly} onClick={() => setConnectionsOnly(!connectionsOnly)}>
            People you know here</button></div>
        {!people.length && <p className="muted">{connectionsOnly ? 'No connections at this company match your search.' : 'No matching team members.'}</p>}
        {people.map((member) => <div className="group-person-row" key={member.id}>
          <button type="button" className="company-member-link" onClick={() => showPerson(member.id)}><MemberSummary member={member} /></button>
          {member.connected && <span className="status violet">Connection</span>}
          <span className={`status ${member.role !== 'employee' ? 'violet' : ''}`}>{roleName[member.role]}</span>
          {canManage && member.id !== dashboard.me.id && member.role !== 'owner' && <div className="group-row-actions">
            {isOwner && <button className="button secondary compact" disabled={busy} onClick={() =>
              review(member, member.role === 'admin' ? 'demote' : 'promote')}>{member.role === 'admin' ? 'Make employee' : 'Make admin'}</button>}
            {isOwner && <button className="text-link" disabled={busy} onClick={() => review(member, 'transfer')}>Transfer ownership</button>}
            {(isOwner || member.role === 'employee') && <button className="text-link" disabled={busy} onClick={() => review(member, 'remove')}>Remove</button>}
            {member.role === 'employee' && <CompanyPermissions company={company} member={member} onChanged={() => void load(company.id)} />}
          </div>}
        </div>)}
      </section>}
      {activeTab === 'Life' && <CompanyLife key={company.id} detail={detail} refresh={() => void load(company.id)} />}
      {activeTab === 'Team projects' && <CompanyProjects key={company.id} detail={detail} dashboard={dashboard} refresh={() => void load(company.id)} />}
      {activeTab === 'Inbox' && <CompanyInbox key={company.id} company={company} />}
      {activeTab === 'Products & showcases' && <>
        <div className="section-heading group-section-heading"><h2>Products &amp; showcases</h2>
          {company.permissions.content && <button className="button primary compact" onClick={() => { setEditingPage(undefined); setPanel('showcase'); }}>
            <Plus size={17} /> Create a page</button>}</div>
        {detail.pages.length ? <div className="company-grid">{detail.pages.map((item) => <article className="card content-card company-showcase-card" key={item.id}>
          <div className="publication-tags"><Package size={18} /><span className="status violet">{item.kind}</span></div>
          <h3><button className="group-title-link" onClick={() => open({ company: company.id, page: item.id })}>{item.title}</button></h3>
          <p className="review-excerpt">{item.description}</p>
        </article>)}</div> : <Empty title="No product or showcase pages yet" />}
      </>}
      {activeTab === 'Manage' && <div className="column-stack">
        {canManage && <CompanyVerification id={company.id} changed={() => void load(company.id)} />}
        {company.permissions.hiring && <InterestedCandidates company={company} showPerson={showPerson} />}
        {detail.analytics && <section className="card content-card"><div className="section-heading"><h2>Page analytics</h2>
          <Link className="text-link" href={`/analytics?tab=companies&company=${company.id}`}>Open Analytics</Link></div><dl className="event-metrics company-metrics">
          <div><dt>Unique visitors</dt><dd>{detail.analytics.visitorCount}</dd></div>
          <div><dt>Followers</dt><dd>{detail.analytics.followerCount}</dd></div>
          <div><dt>Team members</dt><dd>{detail.analytics.employeeCount}</dd></div>
          <div><dt>Open jobs</dt><dd>{detail.analytics.openJobs}</dd></div>
          <div><dt>Visible updates</dt><dd>{detail.analytics.updateCount}</dd></div>
        </dl></section>}
        {company.permissions.hiring && <div className="card content-card company-row-actions"><button type="button" className="button secondary compact" onClick={() => manageJobs(company.id)}>Manage applicants</button>
          <Link className="text-link" href={`/analytics?tab=hiring&company=${company.id}`}>View hiring funnel</Link></div>}
        {canManage && <section className="card content-card"><div className="section-heading"><h2>Employment confirmation</h2><span className="status violet">{detail.requests.length} pending</span></div>
          {detail.requests.length ? detail.requests.map((member) => <div className="group-person-row" key={member.id}>
            <MemberSummary member={member} note={`Requested ${day(member.requestedAt)}`} />
            <div className="group-row-actions"><button className="button secondary compact" disabled={busy} onClick={() => review(member, 'decline')}>Decline</button>
              <button className="button primary compact" disabled={busy} onClick={() => review(member, 'approve')}>Approve</button></div>
          </div>) : <p className="muted group-inline-empty">No pending requests.</p>}
        </section>}
        {company.permissions.content && <section className="card content-card"><h2>Hidden updates</h2>
          {detail.hidden.length ? detail.hidden.map((post) => <div className="group-hidden-row" key={post.id}>
            <div className="review-excerpt">{post.body}</div><button className="button secondary compact" disabled={busy}
              onClick={() => void run(`companies/${company.id}/updates/${post.id}`, { hide: false }, 'Update restored')}>Restore</button>
          </div>) : <p className="muted">No hidden updates.</p>}
        </section>}
      </div>}
    </>;
  } else if (companyId) {
    content = <p className="muted" role="status">Loading companies…</p>;
  } else {
    content = <>
      <div className="page-intro company-directory-intro"><div><h1>Companies</h1><p>Find employers, see how they work, and follow their updates.</p></div>
        <button className="button primary" onClick={() => setPanel('create')}><Plus size={18} /> Create a company page</button></div>
      <FilterTabs values={directoryTabs} current={directory} change={setDirectory} />
      <CompanyDirectory key={directory} revision={directoryRevision} view={directory === 'Following' ? 'following' : directory === 'Managed pages' ? 'managed' : 'discover'}
        card={(item) => <CompanyCard key={item.id} item={item} open={() => open({ company: item.id, page: null })} />} />
    </>;
  }

  return <>{content}
    {(panel === 'create' || panel === 'edit') && <CompanyProfileForm company={panel === 'edit' ? company ?? undefined : undefined}
      close={() => setPanel(null)} done={(id) => {
        setDirectoryRevision((value) => value+1);
        open({ company: id, page: null });
        if (panel === 'edit') void refreshDashboard().catch(() => {});
      }} />}
    {panel === 'update' && company && <CompanyUpdateForm company={company} close={() => setPanel(null)} done={() => {
      setPanel(null); void load(company.id); void refreshDashboard().catch(() => {});
    }} />}
    {panel === 'showcase' && company && <ShowcaseForm company={company} page={editingPage} close={() => setPanel(null)}
      done={(id) => { open({ company: company.id, page: id }); void load(company.id); }} />}
  </>;
}
