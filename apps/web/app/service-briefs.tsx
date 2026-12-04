'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';
import { CalendarDays, ClipboardList, Plus, Search } from 'lucide-react';
import { Avatar, Dialog, Empty } from './components';
import { useApiMutation, useApiResource } from './api-resource';
import { ProposalFields } from './service-forms';
import { RequestStatus, ServiceLoadError } from './service-request-view';
import {
  projectBriefHref, quoteCurrencies, serviceCategories, serviceDate, serviceMoney, serviceRequestHref,
  type ProjectBrief, type ProjectBriefDetail
} from './service-data';

const briefStates = { open: 'Open for proposals', awarded: 'Provider selected', expired: 'Deadline passed', closed: 'Closed' } as const;

function BriefStatus({ status }: { status: ProjectBrief['status'] }) {
  return <span className={`status ${status === 'open' ? 'green' : 'service-status'}`}>{briefStates[status]}</span>;
}

function BriefFacts({ brief }: { brief: ProjectBrief }) {
  return <div className="service-offer-facts"><strong>{brief.budget !== null && brief.currency ? `Budget ${serviceMoney(brief.budget,brief.currency)}` : 'Flexible budget'}</strong>
    <span><CalendarDays size={16} /> Delivery by {serviceDate(brief.deadline)}</span></div>;
}

function BriefForm({ close }: { close: () => void }) {
  const router = useRouter();
  const requestKey = useRef<string | undefined>(undefined);
  const { save,busy,error } = useApiMutation();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    requestKey.current ??= crypto.randomUUID();
    const fields = new FormData(event.currentTarget);
    const amount = Number(fields.get('budget'));
    const brief = await save<{ id: number }>('services/briefs', {
      ...Object.fromEntries(fields), key: requestKey.current,
      budget: amount ? Math.round(amount * 100) : undefined, currency: amount ? fields.get('currency') : undefined
    });
    if (brief) router.push(projectBriefHref(brief.id));
  }

  const date = new Date();
  const today = new Date(+date - date.getTimezoneOffset() * 60_000).toISOString().slice(0,10);
  return <Dialog title="Post a project brief" close={() => { if (!busy) close(); }} error={error}>
    <form className="field-form" onSubmit={submit}>
      <p className="muted">LinkedUp members can view open briefs. Proposals are private between you and the provider.</p>
      <label>Project title<input name="title" required maxLength={110} autoFocus /></label>
      <label>Category<select name="category">{serviceCategories.map((value) => <option key={value}>{value}</option>)}</select></label>
      <label>Requirements and deliverables<textarea name="description" required maxLength={2500} rows={5} /></label>
      <div className="field-grid"><label>Budget <small>Optional</small><input name="budget" type="number" min="0.01" max={1000000} step="0.01" /></label>
        <label>Currency<select name="currency" defaultValue="INR">{quoteCurrencies.map((value) => <option key={value}>{value}</option>)}</select></label></div>
      <label>Delivery deadline<input type="date" name="deadline" required min={today} /></label>
      <div className="dialog-footer"><button type="button" className="button secondary" disabled={busy} onClick={close}>Cancel</button>
        <button type="submit" className="button primary" disabled={busy}>Post brief</button></div>
    </form>
  </Dialog>;
}

export function ProjectBriefBoard({ revision }: { revision?: number }) {
  const [creating, setCreating] = useState(false);
  const [view, setView] = useState<'open' | 'mine'>('open');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [pages, setPages] = useState<number[]>([]);
  const params = new URLSearchParams({ view, q: query });
  if (category) params.set('category',category);
  const after = pages.at(-1);
  if (after) params.set('after',String(after));
  const { snapshot,refresh } = useApiResource<{ items: ProjectBrief[]; next: number | null }>(`services/briefs?${params}`,revision);
  const result = snapshot && 'data' in snapshot ? snapshot.data : undefined;
  const next = result?.next;
  return <>
    <div className="section-heading service-brief-board-heading"><div><h2>Project briefs</h2><p className="muted">Publish requirements or find projects that match your services.</p></div>
      <button type="button" className="button primary" onClick={() => setCreating(true)}><Plus size={17} /> Post a project brief</button></div>
    <div className="filter-tabs" role="group" aria-label="Filter project briefs">{(['open','mine'] as const).map((value) => <button type="button" key={value}
      aria-pressed={view === value} onClick={() => { setView(value); setPages([]); }}>{value === 'open' ? 'Open briefs' : 'My briefs'}</button>)}</div>
    <div className="service-filters"><label><Search size={17} /><input type="search" aria-label="Search project briefs" placeholder="Search project briefs"
      value={query} maxLength={120} onChange={(event) => { setQuery(event.target.value); setPages([]); }} /></label>
      <select aria-label="Project category" value={category} onChange={(event) => { setCategory(event.target.value); setPages([]); }}>
        <option value="">All categories</option>{serviceCategories.map((value) => <option key={value}>{value}</option>)}</select></div>
    {!snapshot && <p className="muted" role="status">Loading project briefs…</p>}
    {snapshot && 'error' in snapshot && <ServiceLoadError message={snapshot.error} refresh={refresh} />}
    {result && (result.items.length ? <div className="service-listing-grid">{result.items.map((brief) => <article key={brief.id} className="card service-listing-card">
      <div className="service-actions"><span className="status violet">{brief.category}</span><BriefStatus status={brief.status} /></div>
      <h2><Link href={projectBriefHref(brief.id)}>{brief.title}</Link></h2>
      <p className="service-card-description">{brief.description}</p><BriefFacts brief={brief} />
      <div className="service-card-footer"><span className="service-meta">{brief.mine ? 'Posted by you' : brief.clientName}</span>
        <Link className="text-link" href={projectBriefHref(brief.id)}>View brief</Link></div>
    </article>)}</div> : <Empty title={query || category ? 'No matching project briefs' : view === 'mine' ? 'You haven’t posted a brief yet' : 'No open project briefs'} />)}
    {(pages.length > 0 || next) && <div className="service-actions">
      {pages.length > 0 && <button type="button" className="button secondary compact" onClick={() => setPages(pages.slice(0,-1))}>Previous page</button>}
      {next && <button type="button" className="button secondary compact" onClick={() => setPages([...pages,next])}>Next page</button>}
    </div>}
    {creating && <BriefForm close={() => setCreating(false)} />}
  </>;
}

function BriefProposalForm({ brief, close }: { brief: ProjectBriefDetail; close: () => void }) {
  const router = useRouter();
  const { save,busy,error } = useApiMutation();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const proposal = await save<{ id: number }>(`services/briefs/${brief.id}/proposals`, {
      ...Object.fromEntries(fields), amount: Math.round(Number(fields.get('amount')) * 100)
    });
    if (proposal) router.push(serviceRequestHref(proposal.id));
  }
  return <Dialog title="Send a proposal" close={() => { if (!busy) close(); }} error={error}>
    <form className="field-form" onSubmit={submit}>
      <p className="muted">Only {brief.clientName} can review and accept your proposal.</p>
      <label>Your service listing<select name="offeringId" defaultValue={brief.eligibleOfferings[0]?.id} required>
        {brief.eligibleOfferings.map(({ id,title }) => <option key={id} value={id}>{title}</option>)}
      </select></label>
      <ProposalFields currency={brief.currency} deadline={brief.deadline} />
      <div className="dialog-footer"><button type="button" className="button secondary" disabled={busy} onClick={close}>Cancel</button>
        <button type="submit" className="button primary" disabled={busy}>Send proposal</button></div>
    </form>
  </Dialog>;
}

export function ViewProjectBrief({ id,revision }: { id: number; revision?: number }) {
  const [proposing,setProposing] = useState(false);
  const { snapshot,refresh } = useApiResource<ProjectBriefDetail>(`services/briefs/${id}`,revision,true);
  const { save,busy,error } = useApiMutation();
  const brief = snapshot && 'data' in snapshot ? snapshot.data : undefined;
  async function closeBrief() {
    if (!window.confirm('Close this brief and cancel its outstanding proposals?')) return;
    if (await save(`services/briefs/${id}/close`,{})) refresh();
  }
  return <div className="services"><Link className="text-link" href="/services?tab=briefs">Back to project briefs</Link>
    {!snapshot && <p className="muted" role="status">Loading project brief…</p>}
    {snapshot && 'error' in snapshot && <ServiceLoadError message={snapshot.error} refresh={refresh} />}
    {brief && <>
      <section className="card content-card service-provider service-brief-hero">
        <div className="service-actions"><span className="status violet">{brief.category}</span><BriefStatus status={brief.status} /></div>
        <h1>{brief.title}</h1>
        <div className="service-person"><Avatar person={{ name: brief.clientName, image: brief.clientImage }} size={38} />
          <div><strong>{brief.clientName}</strong><small>Posted {serviceDate(brief.createdAt)}</small></div></div>
        <BriefFacts brief={brief} />
        <div><h2>Requirements</h2><p className="service-copy">{brief.description}</p></div>
        {error && <p role="alert" className="form-error">{error}</p>}
        <div className="service-actions">
          {brief.mine && (brief.status === 'open' || brief.status === 'expired') && <button type="button" className="button secondary" disabled={busy} onClick={() => void closeBrief()}>Close brief</button>}
          {!brief.mine && brief.status === 'open' && !brief.proposals.length && (brief.eligibleOfferings.length
            ? <button type="button" className="button primary" onClick={() => setProposing(true)}>Send proposal</button>
            : <div><p className="muted">An active service listing in {brief.category} is required to send a proposal.</p>
              <Link className="text-link" href="/services?tab=manage">Manage service listings</Link></div>)}
        </div>
      </section>
      {(brief.mine || brief.proposals.length > 0) && <section className="card content-card service-detail-card">
        <h2><ClipboardList size={19} /> {brief.mine ? 'Received proposals' : 'Your proposal'}</h2>
        {brief.proposals.length ? <div className="service-request-list">{brief.proposals.map((proposal) => <Link className="card service-request-row" key={proposal.id} href={serviceRequestHref(proposal.id)}>
          <Avatar person={proposal} size={40} /><div><strong>{proposal.name}</strong><small>{proposal.offeringTitle}</small>
            <small>{serviceMoney(proposal.amount,proposal.currency)} · {serviceDate(proposal.delivery)}</small></div>
          <div className="service-request-meta"><RequestStatus value={proposal.status} /><small>View proposal</small></div>
        </Link>)}</div> : <p className="muted">No providers have sent a proposal yet.</p>}
      </section>}
      {proposing && <BriefProposalForm brief={brief} close={() => setProposing(false)} />}
    </>}
  </div>;
}
