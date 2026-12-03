'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Activity, ExternalLink, TriangleAlert } from 'lucide-react';
import { useApiMutation, useApiResource } from './api-resource';
import { Dialog, Empty } from './components';
import { CompanyIdentityReview } from './company-identity-review';
import { day } from './data';
import { adminSections, type AdminSection } from './admin-navigation';

type Tab = Exclude<AdminSection,'moderation'>;
type Directory = Exclude<Tab,'overview'|'review'>;
type Kind = 'member'|'job'|'campaign'|'report';
type Decision = 'suspend'|'restore'|'hide'|'approve'|'reject'|'dismiss';
type ReviewAction = { kind: Kind; target: string; decision: Decision; label: string };
type ReviewQueue = {
  reports: { id: number; kind: Exclude<Kind,'report'> | 'company' | 'event'; target: string; targetId: string; reporter: string; reason: string; detail: string; createdAt: string }[];
  campaigns: { id: number; company: string; name: string; headline: string; body: string; hasImage: boolean;
    objective: string; destination: string | null; job: string }[];
  signals: { id: string; name: string; signal: string; count: number }[];
};
type Health = { members: number; suspended: number; openJobs: number; reports: number; queuedAds: number;
  subscriptions: number; integrations: number; databaseTime: string; uptime: number };
const counts: { key: keyof Omit<Health,'databaseTime'|'uptime'>; label: string }[] = [
  { key: 'members', label: 'Members' },{ key: 'suspended', label: 'Suspended accounts' },
  { key: 'openJobs', label: 'Open listings' },{ key: 'reports', label: 'Unread reports' },
  { key: 'queuedAds', label: 'Campaigns in review' },{ key: 'subscriptions', label: 'Active subscriptions' },
  { key: 'integrations', label: 'Unexpired integrations' }
];
const config: Record<Decision,string> = { suspend: 'Suspend account', restore: 'Restore access', hide: 'Hide listing',
  approve: 'Approve campaign', reject: 'Reject campaign', dismiss: 'Dismiss report' };

export function AdminView({ full,tab }: { full: boolean; tab: Tab }) {
  const [revision,setRevision] = useState(0);
  const [decision,setDecision] = useState<ReviewAction>();
  const choose = (kind: Kind,target: number|string,decision: Decision,label: string) => setDecision({kind,target:String(target),decision,label});
  return <>
    <header className="page-intro"><h1>{tab==='overview' ? 'Administration' : adminSections[tab]}</h1></header>
    {tab==='overview' ? <Overview revision={revision} /> : tab==='review' ? <Queue revision={revision} choose={choose} full={full} /> :
      <DirectoryView key={tab} tab={tab} revision={revision} choose={choose} />}
    {decision && <ActionDialog action={decision} close={() => setDecision(undefined)} complete={() => {
      setRevision((version) => version+1); setDecision(undefined);
    }} />}
  </>;
}

type Choose = (kind: Kind,target: number|string,decision: Decision,label: string) => void;
function Overview({ revision }: { revision: number }) {
  const { snapshot, refresh } = useApiResource<Health>('admin/overview',revision,true);
  if (!snapshot) return <p role="status" className="muted">Checking platform status…</p>;
  if ('error' in snapshot) return <div className="card content-card"><p className="form-error" role="alert">{snapshot.error}</p>
    <button className="button secondary" onClick={refresh}>Try again</button></div>;
  const { data } = snapshot;
  return <div className="column-stack">
    <section className="card content-card admin-health">
      <span className="tile-icon"><Activity size={20} /></span>
      <div><h2>API and database operational</h2><p className="muted">API uptime {Math.floor(data.uptime/60)} min · Checked at {new Date(data.databaseTime).toLocaleTimeString()}</p></div>
      <button className="button secondary compact" onClick={refresh}>Refresh</button>
    </section>
    <dl className="admin-counters">{counts.map(({ key,label }) => <div key={key} className="card"><dt>{label}</dt>
      <dd>{data[key].toLocaleString()}</dd></div>)}</dl>
  </div>;
}

function Queue({ full, revision, choose }: { full: boolean; revision: number; choose: Choose }) {
  const { snapshot } = useApiResource<ReviewQueue>('admin/review',revision,true);
  if (!snapshot) return <p role="status" className="muted">Loading review queue…</p>;
  if ('error' in snapshot) return <p className="form-error" role="alert">{snapshot.error}</p>;
  const { reports,campaigns,signals } = snapshot.data;
  return <div className="column-stack">
    <section className="card content-card">
      <h2>Member, company, job and ad reports</h2>
      {!reports.length && <p className="muted">No open reports.</p>}
      {reports.map((report) => <article className="admin-row" key={report.id}><header>
        <div><h3>{report.target}</h3><small>{report.kind} · From {report.reporter} · {day(report.createdAt)}</small></div>
        <span className="status violet">{report.reason}</span>
      </header>
        {report.detail && <p>{report.detail}</p>}
        <div className="button-row">
          <button className="button secondary compact" onClick={() => choose('report',report.id,'dismiss',report.target)}>Dismiss report</button>
          {report.kind==='company' && <Link className="button secondary compact" href={`/companies/${report.targetId}`}>View company</Link>}
          {full && report.kind==='member' && <button className="button secondary compact" onClick={() => choose('member',report.targetId,'suspend',report.target)}>Suspend account</button>}
          {report.kind==='job' && <button className="button secondary compact" onClick={() => choose('job',report.targetId,'hide',report.target)}>Hide listing</button>}
          {report.kind==='campaign' && <button className="button secondary compact" onClick={() => choose('campaign',report.targetId,'reject',report.target)}>Reject campaign</button>}
        </div>
      </article>)}
    </section>
    {full && <CompanyIdentityReview />}
    <section className="card content-card"><h2>Campaigns awaiting approval</h2>
      {!campaigns.length && <p className="muted">No campaigns to review.</p>}
      {campaigns.map((campaign) => <article className="admin-row" key={campaign.id}>
        <header><div><h3>{campaign.name}</h3><small>{campaign.company} · {campaign.objective}</small></div></header>
        {campaign.headline && <strong>{campaign.headline}</strong>}
        {campaign.body && <p>{campaign.body}</p>}
        {campaign.hasImage && <img className="admin-campaign-image" src={`/api/admin/campaign-images/${campaign.id}`} alt="Campaign creative" />}
        {campaign.job && <p className="muted">Promotes {campaign.job}</p>}
        {campaign.destination && <a className="text-link" href={campaign.destination} target="_blank" rel="noopener noreferrer">
          Open destination <ExternalLink size={15} /></a>}
        <div className="button-row"><button className="button primary compact" onClick={() => choose('campaign',campaign.id,'approve',campaign.name)}>Approve campaign</button>
          <button className="button secondary compact" onClick={() => choose('campaign',campaign.id,'reject',campaign.name)}>Reject campaign</button></div>
      </article>)}
    </section>
    <section className="card content-card"><h2>Activity flagged for review</h2>
      <p className="muted">These signals identify accounts for manual review.</p>
      {!signals.length && <p className="muted">No recent signals.</p>}
      {signals.map((signal) => <article className="admin-row" key={signal.id+signal.signal}><header>
        <div><h3>{signal.name}</h3><small>{signal.signal}</small></div><span className="status"><TriangleAlert size={15} />{signal.count}</span></header>
      </article>)}
    </section>
  </div>;
}

type Entry = {
  id: string|number; name?: string; title?: string; email?: string; verified?: boolean; suspendedAt?: string; company?: string;
  hiddenAt?: string; closed?: boolean; state?: string; review?: string; plan?: string; status?: string; live?: boolean; periodEnd?: string;
  cancelAt?: string; reason?: string; actor?: string; action?: string; targetType?: string; targetId?: string; createdAt?: string;
};
function DirectoryView({ tab, revision, choose }: { tab: Directory; revision: number; choose: Choose }) {
  const [query,setQuery] = useState('');
  const [page,setPage] = useState(1);
  const { snapshot } = useApiResource<{ items: Entry[]; more: boolean }>(
    `admin/directory/${tab}?q=${encodeURIComponent(query)}&page=${page}`,revision);
  const data = snapshot && 'data' in snapshot ? snapshot.data : undefined;
  return <div className="column-stack">
    <form className="card content-card admin-search" onSubmit={(event) => {
      event.preventDefault();
      setQuery(String(new FormData(event.currentTarget).get('q')).trim()); setPage(1);
    }}><input name="q" maxLength={120} aria-label={`Search ${adminSections[tab].toLowerCase()}`} placeholder={`Search ${adminSections[tab].toLowerCase()}`} />
      <button className="button primary">Search</button></form>
    {snapshot && 'error' in snapshot && <p className="form-error" role="alert">{snapshot.error}</p>}
    {!snapshot && <p className="muted" role="status">Loading {adminSections[tab].toLowerCase()}…</p>}
    {data?.items.length===0 && <Empty title="No records found" />}
    {!!data?.items.length && <section className="card content-card">
      {data.items.map((item) => {
        const title = item.title ?? item.name ?? item.actor ?? String(item.id);
        return <article className="admin-row" key={item.id}>
          <header><div><h3>{title}</h3><small>{
            tab==='members' ? item.email : tab==='jobs' || tab==='campaigns' ? item.company : tab==='audit'
              ? [item.action,item.targetType,item.targetId].join(' · ') : `${item.plan ?? 'Plan pending'} · ${item.live ? 'Live' : 'Test'}`
          }</small></div>
            <span className="status violet">{tab==='members' ? item.suspendedAt ? 'Suspended' : item.verified ? 'Email verified' : 'Email unverified' :
              tab==='jobs' ? item.hiddenAt ? 'Hidden' : item.closed ? 'Closed' : 'Open' : tab==='campaigns' ?
                [item.state,item.review].join(' · ') : tab==='subscriptions' ? item.status : day(item.createdAt)}</span></header>
          {item.reason && <p>{item.reason}</p>}
          {tab==='subscriptions' && item.periodEnd && <p className="muted">Period ends {day(item.periodEnd)}{item.cancelAt && ` · Cancels ${day(item.cancelAt)}`}</p>}
          <div className="button-row">
            {tab==='members' && <button className="button secondary compact" onClick={() => choose('member',item.id,item.suspendedAt ? 'restore' : 'suspend',title)}>
              {item.suspendedAt ? 'Restore access' : 'Suspend account'}</button>}
            {tab==='jobs' && <button className="button secondary compact" onClick={() => choose('job',item.id,item.hiddenAt ? 'restore' : 'hide',title)}>
              {item.hiddenAt ? 'Restore listing' : 'Hide listing'}</button>}
            {tab==='campaigns' && (item.state==='active' || item.state==='paused') && <>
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
    <form className="field-form" onSubmit={confirm}><label>Reason for the audit log<textarea name="reason" required minLength={3} maxLength={500} rows={3} /></label>
      <div className="dialog-footer"><button type="button" className="button secondary" onClick={close}>Cancel</button>
        <button className="button primary" disabled={mutation.busy}>{label}</button></div>
    </form>
  </Dialog>;
}
