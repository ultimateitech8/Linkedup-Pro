'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Activity, ArrowUpRight } from 'lucide-react';
import { useApiMutation, useApiResource } from './api-resource';
import { Dialog, Empty } from './components';
import { CompanyIdentityReview } from './company-identity-review';
import { day } from './data';
import { adminHref, adminSections, staffRoleLabels, type AdminPermission, type AdminSection, type StaffRole } from './admin-navigation';

type Tab = Exclude<AdminSection,'moderation'|'staff'|'announcements'|'review'>;
type Directory = Exclude<Tab,'overview'|'search'>;
type Kind = 'member'|'job'|'campaign'|'report';
type Decision = 'suspend'|'restore'|'hide'|'approve'|'reject'|'dismiss'|'grant-instructor'|'revoke-instructor';
type ReviewAction = { kind: Kind; target: string; decision: Decision; label: string };
type AuditEntry = { id:number; actor:string; action:string; targetType:string; targetName:string | null; reason:string; createdAt:string };
type Health = { members:number; suspended:number; openJobs:number; reports:number; queuedAds:number;
  subscriptions:number; integrations:number; publishedCourses:number; companyClaims:number; platformReports:number; contentReports:number;
  databaseTime:string; uptime:number; recentActions:AuditEntry[];
  queue:{ unassigned:number; oldest:string|null; jobs:number; support:number; posts:number; messages:number } };
const counts: { key:keyof Omit<Health,'databaseTime'|'uptime'|'recentActions'|'queue'>; label:string; section?:AdminSection }[] = [
  { key:'members', label:'Members', section:'members' }, { key:'openJobs', label:'Open job listings', section:'jobs' },
  { key:'publishedCourses', label:'Published courses', section:'learning' }, { key:'subscriptions', label:'Active subscriptions', section:'subscriptions' },
  { key:'reports', label:'Unread reports' }, { key:'queuedAds', label:'Campaigns in review', section:'campaigns' },
  { key:'suspended', label:'Suspended accounts' }, { key:'integrations', label:'Unexpired integrations' }
];
const config: Record<Decision,string> = { suspend: 'Suspend account', restore: 'Restore access', hide: 'Hide listing',
  approve: 'Approve campaign', reject: 'Reject campaign', dismiss: 'Dismiss report',
  'grant-instructor':'Grant instructor access', 'revoke-instructor':'Revoke instructor access' };
const auditDate = new Intl.DateTimeFormat(undefined,{ dateStyle:'medium',timeStyle:'short' });

function auditLabel(action:string) {
  if (action==='grant-instructor') return 'Granted instructor access';
  if (action==='revoke-instructor') return 'Revoked instructor access';
  return action.replaceAll(/[-_]/g,' ');
}

export function AdminView({ permissions,tab,query }: { permissions:AdminPermission[];tab:Tab;query:string }) {
  const [revision,setRevision] = useState(0);
  const [decision,setDecision] = useState<ReviewAction>();
  const choose = (kind: Kind,target: number|string,decision: Decision,label: string) => setDecision({kind,target:String(target),decision,label});
  return <>
    <header className="page-intro"><h1>{tab==='overview' ? 'Platform overview' : adminSections[tab]}</h1></header>
    {tab==='overview' ? <Overview revision={revision} permissions={permissions} /> :
      tab==='search' ? <SearchResults query={query} /> : <DirectoryView tab={tab} initialQuery={query} revision={revision} choose={choose} />}
    {decision && <ActionDialog action={decision} close={() => setDecision(undefined)} complete={() => {
      setRevision((version) => version+1); setDecision(undefined);
    }} />}
  </>;
}

type Choose = (kind: Kind,target: number|string,decision: Decision,label: string) => void;
function Overview({ revision,permissions }: { revision:number;permissions:AdminPermission[] }) {
  const { snapshot, refresh } = useApiResource<Health>('admin/overview',revision,true);
  if (!snapshot) return <p role="status" className="muted">Checking platform status…</p>;
  if ('error' in snapshot) return <div className="card content-card"><p className="form-error" role="alert">{snapshot.error}</p>
    <button className="button secondary" onClick={refresh}>Try again</button></div>;
  const { data } = snapshot;
  return <div className="column-stack">
    <section className="card content-card admin-health admin-overview-health">
      <span className="tile-icon"><Activity size={20} /></span>
      <div><h2>API and database operational</h2><p className="muted">API uptime {Math.floor(data.uptime/60)} min · Checked at {new Date(data.databaseTime).toLocaleTimeString()}</p></div>
      <button className="button secondary compact" onClick={refresh}>Refresh</button>
    </section>
    <dl className="admin-counters">{counts.map(({ key,label,section }) => <div key={key} className="card">
      <dt>{section && section!=='search' && permissions.includes(section) ? <Link href={adminHref(section)}>{label}<ArrowUpRight size={15} aria-hidden="true" /></Link> : label}</dt>
      <dd>{data[key].toLocaleString()}</dd>
    </div>)}</dl>
    <section className="card content-card admin-priority">
      <h2>Needs attention</h2>
      <div className="admin-priority-links">
        <Link href="/admin?tab=review&source=report"><span>Platform reports</span><strong>{data.platformReports.toLocaleString()}</strong><ArrowUpRight size={16} aria-hidden="true" /></Link>
        <Link href="/admin?tab=review&source=post"><span>Reported posts</span><strong>{data.queue.posts}</strong><ArrowUpRight size={16} aria-hidden="true" /></Link>
        <Link href="/admin?tab=review&source=message"><span>Reported messages</span><strong>{data.queue.messages}</strong><ArrowUpRight size={16} aria-hidden="true" /></Link>
        <Link href="/admin?tab=review&source=claim"><span>Review company claims</span><strong>{data.companyClaims.toLocaleString()}</strong><ArrowUpRight size={16} aria-hidden="true" /></Link>
        <Link href="/admin?tab=review&source=campaign"><span>Review campaigns</span><strong>{data.queuedAds.toLocaleString()}</strong><ArrowUpRight size={16} aria-hidden="true" /></Link>
        <Link href="/admin?tab=review&assignee=unassigned"><span>Unassigned cases</span><strong>{data.queue.unassigned}</strong><ArrowUpRight size={16} aria-hidden="true" /></Link>
        <Link href="/admin?tab=review&source=job"><span>Job listings in review</span><strong>{data.queue.jobs}</strong><ArrowUpRight size={16} aria-hidden="true" /></Link>
        <Link href="/admin?tab=review&source=support"><span>Support requests</span><strong>{data.queue.support}</strong><ArrowUpRight size={16} aria-hidden="true" /></Link>
        <Link href="/admin?tab=review&sort=oldest"><span>Oldest active case</span><strong>{data.queue.oldest ? day(data.queue.oldest) : 'None'}</strong><ArrowUpRight size={16} aria-hidden="true" /></Link>
      </div>
    </section>
    <PlatformHealth />
    <section className="card content-card admin-activity">
      <div className="section-heading"><h2>Recent admin activity</h2><Link className="text-link" href={adminHref('audit')}>View audit log</Link></div>
      {data.recentActions.length===0 ? <p className="muted">No admin actions recorded yet.</p> :
        <ul>{data.recentActions.map((item) => <li key={item.id} className="admin-row">
          <header><div><h3>{auditLabel(item.action)}</h3><small>{item.actor} · {item.targetName ?? item.targetType}</small></div>
            <small><time dateTime={item.createdAt}>{auditDate.format(new Date(item.createdAt))}</time></small></header>
          <p>{item.reason}</p>
        </li>)}</ul>}
    </section>
  </div>;
}

type Entry = {
  id: string|number; name?: string; title?: string; email?: string; verified?: boolean; suspendedAt?: string; instructor?:boolean; company?: string;
  hiddenAt?: string; closed?: boolean; publicationStatus?:string; state?: string; review?: string; plan?: string; status?: string; live?: boolean; periodEnd?: string;
  cancelAt?: string; reason?: string; actor?: string; action?: string; targetType?: string; targetId?: string; targetName?:string; createdAt?: string;
  instructorName?:string; category?:string; publishedAt?:string; enrollments?:number; staffRole?:StaffRole;
  slug?:string; industry?:string; headquarters?:string; owner?:string; verifiedAt?:string; openJobs?:number;
};

function SearchResults({ query }: { query:string }) {
  const { snapshot } = useApiResource<{ tab:Directory; items:Entry[]; more:boolean }[]>(query.length>=2 ? `admin/search?q=${encodeURIComponent(query)}` : null);
  if (query.length<2) return <Empty title="Enter at least two characters to search" />;
  if (!snapshot) return <p role="status" className="muted">Searching administration…</p>;
  if ('error' in snapshot) return <p role="alert" className="form-error">{snapshot.error}</p>;
  if (snapshot.data.length===0) return <Empty title="No matching records">Try a name, email address, or title.</Empty>;
  return <div className="column-stack">{snapshot.data.map(({ tab,items,more }) => <section className="card content-card" key={tab}>
    <div className="section-heading"><h2>{adminSections[tab]}</h2><Link className="text-link" href={adminHref(tab,query)}>{more ? 'View all results' : 'Open directory'}</Link></div>
    {items.map((item) => <article className="admin-row" key={item.id}><header><div>
      <h3><Link className="text-link" href={adminHref(tab,item.email ?? item.targetId ?? item.title ?? item.name ?? query)}>{item.title ?? item.name ?? item.actor ?? String(item.id)}</Link></h3>
      <small>{item.email ?? item.company ?? item.industry ?? item.instructorName ?? (item.action && auditLabel(item.action)) ?? item.plan}</small>
    </div></header></article>)}
  </section>)}</div>;
}

function directoryDescription(tab:Directory, item:Entry) {
  switch (tab) {
    case 'members': return item.email;
    case 'companies': return [item.industry,item.headquarters].filter(Boolean).join(' · ');
    case 'jobs':
    case 'campaigns': return item.company;
    case 'learning': return [item.instructorName ?? 'Former instructor',item.category].join(' · ');
    case 'audit': return [auditLabel(item.action ?? ''),item.targetName ?? item.targetType,item.targetId].join(' · ');
    case 'subscriptions': return `${item.plan ?? 'Plan pending'} · ${item.live ? 'Live' : 'Test'}`;
  }
}

function directoryStatus(tab:Directory, item:Entry) {
  switch (tab) {
    case 'members': return item.suspendedAt ? 'Suspended' : item.verified ? 'Email verified' : 'Email unverified';
    case 'companies': return item.verifiedAt ? 'Verified' : 'Unverified';
    case 'jobs': return item.hiddenAt ? 'Hidden' : item.closed ? 'Closed' : item.publicationStatus==='pending' ? 'In review' : item.publicationStatus==='changes_requested' ? 'Changes requested' : 'Open';
    case 'campaigns': return [item.state,item.review].join(' · ');
    case 'learning': return item.hiddenAt ? 'Hidden by moderation' : item.publishedAt ? 'Published' : 'Draft';
    case 'subscriptions': return item.status;
    case 'audit': return item.createdAt && auditDate.format(new Date(item.createdAt));
  }
}

function FinanceActivity() {
  const { snapshot } = useApiResource<{ totals:{ live:boolean;active:number;needsAttention:number }[];
    updates:{ id:string; account:string; live:boolean; receivedAt:string }[];
    payments:{ id:string;campaign:string;company:string;live:boolean;state:string;currency:string;activityAt:string }[] }>('admin/finance');
  if (!snapshot) return <p role="status" className="muted">Loading billing activity…</p>;
  if ('error' in snapshot) return <p role="alert" className="form-error">{snapshot.error}</p>;
  const { totals,updates,payments } = snapshot.data;
  return <section className="card content-card admin-activity"><h2>Billing activity</h2>
    <dl className="admin-finance-totals">{[{ live:true, label:'Live billing' },{ live:false,label:'Test billing' }].map(({ live,label }) => {
      const summary = totals.find((item) => item.live===live);
      return <div key={label}><dt>{label}</dt><dd>{summary?.active ?? 0} active · {summary?.needsAttention ?? 0} past due or unpaid</dd></div>;
    })}</dl>
    <h3>Recent subscription updates</h3>
    {updates.length===0 ? <p className="muted">No billing updates received yet.</p> : <ul>
      {updates.map((event) => <li className="admin-row" key={event.id}><header>
        <div><strong>{event.account}</strong><small> · {event.live ? 'Live' : 'Test'}</small></div>
        <small><time dateTime={event.receivedAt}>{auditDate.format(new Date(event.receivedAt))}</time></small>
      </header></li>)}
    </ul>}
    <h3>Recent campaign payments</h3>
    {!payments.length ? <p className="muted">No campaign payments recorded yet.</p> : <ul>
      {payments.map((event) => <li className="admin-row" key={event.id}><header>
        <div><strong>{event.campaign}</strong><small>{event.company} · {event.live ? 'Live' : 'Test'} · {event.state}</small></div>
        <small>{event.currency.toUpperCase()} · {day(event.activityAt)}</small>
      </header></li>)}
    </ul>}
  </section>;
}

function DirectoryView({ tab, initialQuery, revision, choose }: { tab:Directory;initialQuery:string;revision:number;choose:Choose }) {
  const [query,setQuery] = useState(initialQuery);
  const [page,setPage] = useState(1);
  const { snapshot } = useApiResource<{ items: Entry[]; more: boolean }>(
    `admin/directory/${tab}?q=${encodeURIComponent(query)}&page=${page}`,revision);
  const data = snapshot && 'data' in snapshot ? snapshot.data : undefined;
  return <div className="column-stack">
    {tab==='companies' && <CompanyIdentityReview />}
    {tab==='subscriptions' && <FinanceActivity />}
    <form className="card content-card admin-search" onSubmit={(event) => {
      event.preventDefault();
      setQuery(String(new FormData(event.currentTarget).get('q')).trim()); setPage(1);
    }}><input name="q" maxLength={120} defaultValue={initialQuery} aria-label={`Search ${adminSections[tab].toLowerCase()}`} placeholder={`Search ${adminSections[tab].toLowerCase()}`} />
      <button className="button primary">Search</button></form>
    {snapshot && 'error' in snapshot && <p className="form-error" role="alert">{snapshot.error}</p>}
    {!snapshot && <p className="muted" role="status">Loading {adminSections[tab].toLowerCase()}…</p>}
    {data?.items.length===0 && <Empty title="No records found" />}
    {!!data?.items.length && <section className="card content-card">
      {data.items.map((item) => {
        const title = item.title ?? item.name ?? item.actor ?? String(item.id);
        return <article className="admin-row" key={item.id}>
          <header><div><h3>{title}</h3><small>{directoryDescription(tab,item)}</small></div>
            <div className="admin-row-status">
              {tab==='members' && item.instructor && <span className="status green">Learning instructor</span>}
              {tab==='members' && item.staffRole && <span className="status violet">{staffRoleLabels[item.staffRole]}</span>}
              <span className="status violet">{directoryStatus(tab,item)}</span>
            </div></header>
          {item.reason && <p>{item.reason}</p>}
          {tab==='subscriptions' && item.periodEnd && <p className="muted">Period ends {day(item.periodEnd)}{item.cancelAt && ` · Cancels ${day(item.cancelAt)}`}</p>}
          {tab==='companies' && <div className="admin-invite-actions"><p className="muted">{item.owner} · {item.openJobs} open listings</p>
            <Link className="text-link" href={'/companies/'+(item.slug ?? item.id)}>View company</Link></div>}
          {tab==='learning' && <div className="admin-invite-actions"><p className="muted">{item.enrollments?.toLocaleString()} enrollments</p>
            {item.publishedAt && !item.hiddenAt && <Link className="text-link" href={'/learning/courses/'+item.id}>View published course</Link>}</div>}
          <div className="button-row">
            {tab==='members' && <>
              <Link className="button secondary compact" href={adminHref('audit',String(item.id))}>View member history</Link>
              {(item.instructor || item.verified && !item.suspendedAt) && <button className="button secondary compact"
                onClick={() => choose('member',item.id,item.instructor ? 'revoke-instructor' : 'grant-instructor',title)}>
                {config[item.instructor ? 'revoke-instructor' : 'grant-instructor']}</button>}
              {!item.staffRole && <button className="button secondary compact" onClick={() => choose('member',item.id,item.suspendedAt ? 'restore' : 'suspend',title)}>
                {item.suspendedAt ? 'Restore access' : 'Suspend account'}</button>}
            </>}
            {tab==='jobs' && !item.closed && item.publicationStatus==='pending' && <Link className="button secondary compact" href={'/admin?tab=review&source=job&case=job:'+item.id}>Review submission</Link>}
            {tab==='jobs' && (item.publicationStatus==='published' || item.hiddenAt) && <button className="button secondary compact" onClick={() => choose('job',item.id,item.hiddenAt ? 'restore' : 'hide',title)}>
              {item.hiddenAt ? 'Restore listing' : 'Hide listing'}</button>}
            {tab==='campaigns' && item.review==='pending' && item.state==='active' && <Link className="button secondary compact" href={'/admin?tab=review&source=campaign&case=campaign:'+item.id}>Review campaign</Link>}
            {tab==='campaigns' && (item.review!=='pending' || item.state!=='active') && (item.state==='active' || item.state==='paused') && <>
              {item.review!=='approved' && <button className="button secondary compact" onClick={() => choose('campaign',item.id,'approve',title)}>Approve campaign</button>}
              {item.review!=='rejected' && <button className="button secondary compact" onClick={() => choose('campaign',item.id,'reject',title)}>Reject campaign</button>}
            </>}
          </div>
        </article>;
      })}
    </section>}
    {(page>1 || data?.more) && <div className="button-row">
      <button className="button secondary" disabled={page===1} onClick={() => setPage(page-1)}>Previous</button>
      <button className="button secondary" disabled={!data?.more} onClick={() => setPage(page+1)}>Next</button>
    </div>}
  </div>;
}

function ActionDialog({ action,close,complete }: { action: ReviewAction; close: () => void; complete: () => void }) {
  const mutation = useApiMutation();
  const label = action.kind==='job' && action.decision==='restore' ? 'Restore listing' : config[action.decision];
  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const { kind,target,decision } = action;
    if (await mutation.save('admin/actions',{ kind,target,decision,reason:form.get('reason') },'PATCH')) complete();
  }
  return <Dialog title={label} close={close} error={mutation.error}>
    <p className="body-copy">{action.label}</p>
    {action.decision==='suspend' && <p className="muted">This signs the member out and revokes their integration tokens.</p>}
    {action.decision==='grant-instructor' && <p className="muted">The member can use Instructor Studio to create and publish courses and learning paths.</p>}
    {action.decision==='revoke-instructor' && <p className="muted">The member loses access to Instructor Studio. Learners can continue their published courses.</p>}
    <form className="field-form" onSubmit={confirm}><label>Reason for the audit log<textarea name="reason" required minLength={3} maxLength={500} rows={3} /></label>
      <div className="dialog-footer"><button type="button" className="button secondary" onClick={close}>Cancel</button>
        <button className="button primary" disabled={mutation.busy}>{label}</button></div>
    </form>
  </Dialog>;
}

function PlatformHealth() {
  const { snapshot,refresh } = useApiResource<{
    metrics:{signups:number;activated:number;searchers:number;applicants:number;enrollments:number;completed:number;overduePosts:number};
    processes:{name:string;mode:string;lastSuccessAt:string|null;lastFailureAt:string|null;failures:number}[];
  }>('admin/platform-health',undefined,true);
  return <section className="card content-card admin-activity">
    <div className="section-heading"><h2>Platform health and conversion</h2><button className="button secondary compact" onClick={refresh}>Refresh</button></div>
    {!snapshot && <p className="muted" role="status">Loading platform health…</p>}
    {snapshot && 'error' in snapshot && <p className="form-error" role="alert">{snapshot.error}</p>}
    {snapshot && 'data' in snapshot && <>
      <h3>Last 30 days</h3>
      <dl className="admin-finance-totals">
        <div><dt>Signups to onboarding completed</dt><dd>{snapshot.data.metrics.activated} of {snapshot.data.metrics.signups}</dd></div>
        <div><dt>Job searchers who applied</dt><dd>{snapshot.data.metrics.applicants} of {snapshot.data.metrics.searchers}</dd></div>
        <div><dt>Enrollments completed</dt><dd>{snapshot.data.metrics.completed} of {snapshot.data.metrics.enrollments}</dd></div>
      </dl>
      <h3>Background processes</h3>
      <p className="muted">{snapshot.data.metrics.overduePosts} scheduled posts more than five minutes overdue</p>
      {snapshot.data.processes.length ? <ul>{snapshot.data.processes.map((process) => <li className="admin-row" key={process.name+process.mode}>
        <header><div><strong>{process.name}{process.mode && ` · ${process.mode}`}</strong>
          <p className="muted">{process.lastSuccessAt ? `Last success ${auditDate.format(new Date(process.lastSuccessAt))}` : 'Awaiting successful run'}</p></div>
          <span className="status">{process.failures} recorded failures</span></header>
        {process.lastFailureAt && <p className="muted">Last failure {auditDate.format(new Date(process.lastFailureAt))}</p>}
      </li>)}</ul> : <p className="muted">Waiting for the first background run.</p>}
    </>}
  </section>;
}
