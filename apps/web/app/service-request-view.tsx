'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { BellOff, BriefcaseBusiness, Check, ClipboardList, Clock3, Columns3, MessageCircle, Paperclip, Send, Star } from 'lucide-react';
import { Avatar, Empty } from './components';
import { ChatActions, DeleteChatDialog, type ChatPreferences } from './chat-actions';
import { ago, api } from './data';
import { ProposalChangesForm, ProposalForm, ReviewForm } from './service-forms';
import { ServiceBriefSummary, ServiceRequestContext } from './service-request-summary';
import { projectBriefHref, quoteAmount, quoteGroupHref, requestLabels, serviceChatHref, serviceDate, serviceProgress, serviceProviderHref, serviceRequestHref,
  type QuoteGroup, type RequestDetail, type ServiceProgress, type ServiceRequest } from './service-data';
import { useApiMutation, useApiResource } from './api-resource';
import { FilterTabs } from './views';

export function RequestStatus({ value, provider, changesRequested }: { value: ServiceProgress; provider?: boolean; changesRequested?: boolean }) {
  const style = value === 'completed' || value === 'delivered' ? 'green' : value === 'declined' || value === 'cancelled' ? '' : 'violet';
  return <span className={`status service-status ${style}`}>
    {changesRequested ? 'Changes requested' : value === 'quoted' && provider ? 'Proposal sent' : requestLabels[value]}
  </span>;
}

export function ServiceRating({ rating, count }: { rating: number | null; count: number }) {
  return rating === null ? <span className="service-meta">No reviews yet</span> :
    <span className="service-rating"><Star size={16} fill="currentColor" aria-hidden="true" />
      <span><strong>{rating.toFixed(1)}</strong> · {count} {count === 1 ? 'review' : 'reviews'}</span></span>;
}

export function ServiceLoadError({ message, refresh }: { message: string; refresh: () => void }) {
  return <div className="card content-card service-error"><p role="alert">{message}</p><button className="button secondary" onClick={refresh}>Try again</button></div>;
}

const requestStages = {
  New: 'New requests', Changes: 'Changes requested', Quoted: 'Awaiting client', Active: 'Active projects',
  Completed: 'Completed', Closed: 'Closed', All: 'All requests'
} as const;
type RequestStage = keyof typeof requestStages;

function requestStage(item: ServiceRequest): Exclude<RequestStage, 'All'> {
  if (item.status === 'requested') return 'New';
  if (item.status === 'quoted') return item.changesRequested ? 'Changes' : 'Quoted';
  if (item.status === 'accepted' || item.status === 'delivered') return 'Active';
  if (item.status === 'completed') return 'Completed';
  return 'Closed';
}

export function ServiceRequests({ initial, revision, providerQueue }: { initial: 'Received' | 'Sent'; revision?: number; providerQueue?: boolean }) {
  const [side, setSide] = useState(initial);
  const [stage, setStage] = useState<RequestStage>(providerQueue ? 'New' : 'All');
  const { snapshot, refresh } = useApiResource<ServiceRequest[]>('services/requests', revision, true);
  const provider = side === 'Received';
  const entries = snapshot && 'data' in snapshot ? snapshot.data.filter((item) => item.role === (provider ? 'provider' : 'client')) : null;
  const matching = entries?.filter((item) => stage === 'All' || requestStage(item) === stage);
  const groupIds = new Set<number>();
  return <>
    <div className="section-heading service-request-filters"><h2>{providerQueue ? 'Incoming requests' : 'Service requests'}</h2>
      {!providerQueue && <select aria-label="Filter service requests" value={stage} onChange={(event) => setStage(event.target.value as RequestStage)}>
        {(Object.keys(requestStages) as RequestStage[]).map((key) => <option key={key} value={key}>
          {provider ? requestStages[key] : key === 'New' ? 'Waiting for proposals' : key === 'Quoted' ? 'Proposals received' : requestStages[key]}
        </option>)}
      </select>}</div>
    {providerQueue ? <div className="service-queue-tabs" role="group" aria-label="Filter incoming requests">
      {(Object.keys(requestStages) as RequestStage[]).map((key) => <button className="button compact secondary" key={key} type="button"
        aria-pressed={stage === key} onClick={() => setStage(key)}>{requestStages[key]}
        {entries && <span>{key === 'All' ? entries.length : entries.filter((item) => requestStage(item) === key).length}</span>}
      </button>)}
    </div> : <FilterTabs values={['Sent', 'Received']} current={side} change={(value) => { setSide(value as typeof side); setStage('All'); }} />}
    {!snapshot && <p className="muted" role="status">Loading service requests…</p>}
    {snapshot && 'error' in snapshot && <ServiceLoadError message={snapshot.error} refresh={refresh} />}
    {matching && (matching.length > 0 ? <div className="service-request-list">{matching.map((item) => {
      if (item.quoteGroupId) {
        if (groupIds.has(item.quoteGroupId)) return null;
        groupIds.add(item.quoteGroupId);
        const count = entries?.filter((entry) => entry.quoteGroupId === item.quoteGroupId).length;
        return <Link className="card service-request-row" key={`group-${item.quoteGroupId}`} href={quoteGroupHref(item.quoteGroupId)}>
          <span className="tile-icon"><Columns3 size={20} /></span>
          <span><strong>{item.title}</strong><small>Brief sent to {count} {count === 1 ? 'provider' : 'providers'}</small></span>
          <span className="service-request-meta"><span className="status violet">Compare quotes</span><small>{ago(item.updatedAt)}</small></span>
        </Link>;
      }
      return <Link className="card service-request-row" key={item.id} href={serviceRequestHref(item.id)}>
        <Avatar person={{ name: item.otherName, image: item.otherImage }} size={40} />
        <span><strong>{item.title}</strong><small>{item.otherName} · {item.kind === 'inquiry' ? 'Inquiry' : 'Proposal request'}</small></span>
        <span className="service-request-meta"><RequestStatus value={serviceProgress(item)} provider={provider} changesRequested={item.changesRequested} />
          <small>{ago(item.updatedAt)}</small></span>
      </Link>;
    })}</div> : <Empty title={stage === 'All' ? (provider ? 'No requests received yet' : 'No requests sent yet') : 'No requests in this stage'}>
      {stage === 'All' && !provider && <Link className="text-link" href="/services">Browse services</Link>}
    </Empty>)}
  </>;
}

export function CompareQuotes({ id, revision }: { id: number; revision?: number }) {
  const { snapshot, refresh } = useApiResource<QuoteGroup>(`services/quote-groups/${id}`,revision,true);
  const group = snapshot && 'data' in snapshot ? snapshot.data : null;
  return <div className="services">
    <Link className="text-link" href="/services?tab=requests">Back to my requests</Link>
    {!snapshot && <p className="muted" role="status">Loading quotes…</p>}
    {snapshot && 'error' in snapshot && <ServiceLoadError message={snapshot.error} refresh={refresh} />}
    {group && <section className="card content-card service-quote-comparison">
      <header><h1>{group.title}</h1><p className="muted">Brief sent to {group.requests.length} providers on {serviceDate(group.createdAt)}</p></header>
      <div className="service-compare-scroll" role="region" aria-label="Quote comparison" tabIndex={0}>
        <table className="service-compare-table"><caption className="sr-only">Compare quotes for {group.title}</caption>
          <thead><tr><th scope="col">Provider</th>{group.requests.map((item) => <th key={item.id} scope="col">
            {item.otherName}<small>{item.offeringTitle}</small></th>)}</tr></thead>
          <tbody>
            <tr><th scope="row">Status</th>{group.requests.map((item) => <td key={item.id}>
              <RequestStatus value={serviceProgress(item)} changesRequested={item.changesRequested} />
            </td>)}</tr>
            <tr><th scope="row">Quote</th>{group.requests.map((item) => <td key={item.id}>{item.quote ? quoteAmount(item.quote) : '—'}</td>)}</tr>
            <tr><th scope="row">Delivery date</th>{group.requests.map((item) => <td key={item.id}>{item.quote ? serviceDate(item.quote.delivery) : '—'}</td>)}</tr>
            <tr><th scope="row">Scope</th>{group.requests.map((item) => <td className="service-quote-scope" key={item.id}>{item.quote?.scope ?? '—'}</td>)}</tr>
            <tr><th scope="row"><span className="sr-only">Open request</span></th>{group.requests.map((item) => <td key={item.id}>
              <Link className="button compact secondary" href={serviceRequestHref(item.id)} aria-label={`Open ${item.otherName}’s request`}>
                {item.awarded ? 'View project' : item.quote ? 'View proposal' : 'View request'}</Link>
            </td>)}</tr>
          </tbody>
        </table>
      </div>
    </section>}
  </div>;
}

function RequestThread({ request, refresh }: { request: RequestDetail; refresh: () => void }) {
  const { busy, error, save } = useApiMutation();
  const [message, setMessage] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [clearedThrough, setClearedThrough] = useState(0);
  const preferences = useApiMutation();
  const thread = useRef<HTMLUListElement>(null);
  const nearBottom = useRef(true);
  const messages = request.messages.filter((item) => item.id > clearedThrough);
  const last = messages.at(-1);
  const chatOpen = !['completed', 'cancelled', 'declined'].includes(request.status);
  useEffect(() => {
    if (nearBottom.current && thread.current) thread.current.scrollTop = thread.current.scrollHeight;
  }, [last?.id]);
  useEffect(() => {
    if (!request.threadId || !last?.id || last.mine) return;
    const markRead = () => {
      if (!document.hidden) void api(`inbox/threads/${request.threadId}`, { method: 'PATCH', body: JSON.stringify({ readThrough: last.id }) }).catch(() => {});
    };
    markRead();
    document.addEventListener('visibilitychange',markRead);
    return () => document.removeEventListener('visibilitychange',markRead);
  }, [request.threadId,last?.id,last?.mine]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!message.trim()) return;
    if (await save(`services/requests/${request.id}/messages`, { body: message })) {
      nearBottom.current = true;
      setMessage('');
      refresh();
    }
  }

  async function changePreferences(fields: ChatPreferences) {
    if (request.threadId && await preferences.save(`inbox/threads/${request.threadId}`, fields, 'PATCH')) refresh();
  }

  return <section className="card service-project-chat" aria-label="Project conversation">
    <header className="service-project-chat-heading"><div className="service-person"><Avatar person={{ name: request.otherName, image: request.otherImage }} size={40} />
      <div><h2>{request.otherName}</h2><small>Project conversation{request.chatArchived && ' · Archived'}</small></div></div>
      {request.threadId && <div className="service-project-chat-actions">
        {request.chatMuted && <span className="service-meta" title="Chat muted"><BellOff size={15} aria-label="Chat muted" /></span>}
        <Link className="icon-btn" href={serviceChatHref(request.threadId)} title="Open Messages" aria-label="Open Messages"><MessageCircle size={19} /></Link>
        <ChatActions archived={request.chatArchived} muted={request.chatMuted} disabled={preferences.busy}
          change={(fields) => void changePreferences(fields)} remove={() => setConfirmDelete(true)} />
      </div>}
    </header>
    {preferences.error && <p className="form-error service-project-chat-error" role="alert">{preferences.error}</p>}
    {messages.length ? <ul className="service-thread-log" ref={thread} aria-label="Conversation history" onScroll={(event) => {
      const log = event.currentTarget;
      nearBottom.current = log.scrollHeight - log.scrollTop - log.clientHeight < 72;
    }}>
      {messages.map((item) => <li className={`service-thread-message ${item.mine ? 'mine' : ''}`} key={item.id}>
        <div>{!item.mine && <strong>{item.name}</strong>}<p>{item.body}</p>
          {item.fileName && <a className="text-link" href={`/api/inbox/messages/${item.id}/file`} target="_blank" rel="noreferrer"><Paperclip size={15} /> {item.fileName}</a>}
          <small><time dateTime={item.createdAt}>{ago(item.createdAt)}</time></small></div>
      </li>)}
    </ul> : <div className="service-project-chat-empty"><MessageCircle size={24} /><p>No project messages yet.</p></div>}
    {chatOpen && request.threadId ? <form className="service-project-composer" onSubmit={send}>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div><label><span className="sr-only">Message</span><textarea value={message} onChange={(event) => setMessage(event.target.value)}
        placeholder={`Write to ${request.otherName.split(' ')[0]}…`} maxLength={2000} rows={2} required /></label>
        <button className="button primary compact" disabled={busy || !message.trim()} aria-label="Send message"><Send size={18} /></button></div>
    </form> : <p className="muted service-project-chat-closed">This conversation is closed.</p>}
    {confirmDelete && request.threadId && <DeleteChatDialog threadId={request.threadId} close={() => setConfirmDelete(false)} deleted={(through) => {
      setClearedThrough(through); setConfirmDelete(false); setMessage(''); nearBottom.current = true; refresh();
    }} />}
  </section>;
}

const milestones = ['Requested', 'Proposal received', 'Accepted', 'In progress', 'Completed'];

function ProjectProgress({ request }: { request: RequestDetail }) {
  const terminal = request.status === 'declined' || request.status === 'cancelled';
  const stage = request.status === 'completed' ? 4 : request.project?.startedAt ? 3 : request.project ? 2 : request.quote ? 1 : 0;
  const labels = [...milestones];
  if (request.role === 'provider') labels[1] = 'Proposal sent';
  return <section className="card service-project-progress" aria-label="Project progress">
    <div className="section-heading"><h2>Project progress</h2>{request.status === 'delivered' && <span className="status green">Awaiting completion</span>}</div>
    <ol>{labels.map((label,index) => <li key={label} data-stage={index < stage || (stage === 4 && index === 4) ? 'done' : index === stage && !terminal ? 'current' : undefined}
      aria-current={index === stage && !terminal ? 'step' : undefined}><span>{index < stage || (stage === 4 && index === 4) ? <Check size={13} /> : null}</span>{label}</li>)}</ol>
    {terminal && <p className="muted">{requestLabels[request.status]}{request.project?.cancelledAt && ` on ${serviceDate(request.project.cancelledAt)}`}</p>}
  </section>;
}

export function ViewServiceRequest({ id, revision }: { id: number; revision?: number }) {
  const [panel, setPanel] = useState<'quote' | 'changes' | 'review' | null>(null);
  const { snapshot, refresh } = useApiResource<RequestDetail>(`services/requests/${id}`, revision, true);
  const { busy, error, save } = useApiMutation();
  const request = snapshot && 'data' in snapshot ? snapshot.data : null;
  const quote = request?.quote;
  const open = request?.status === 'requested' || request?.status === 'quoted';
  const canQuote = open && request?.projectBriefOpen !== false;
  const provider = request?.role === 'provider';

  async function decide(action: 'accept' | 'decline' | 'reject' | 'cancel' | 'start' | 'deliver' | 'complete' | 'cancel-project') {
    if (action === 'accept' && request?.quoteGroupId && !window.confirm('Accept this proposal and close the other requests for this project?')) return;
    if (action === 'accept' && request?.projectBriefId && !window.confirm('Accept this proposal? Other outstanding proposals for this brief will close.')) return;
    if (action === 'reject' && !window.confirm('Reject this proposal and close the request?')) return;
    if (action === 'cancel-project' && !window.confirm('Cancel this active project?')) return;
    await save(`services/requests/${id}/decision`, { action, ...(action === 'accept' ? { version: quote?.version } : {}) });
    refresh();
  }

  return <div className="services">
    <Link className="text-link" href={request?.quoteGroupId ? quoteGroupHref(request.quoteGroupId)
      : request?.projectBriefId ? projectBriefHref(request.projectBriefId) : `/services?tab=requests${provider ? '&side=received' : ''}`}>
      {request?.quoteGroupId ? 'Back to quote comparison' : request?.projectBriefId ? 'Back to project brief' : 'Back to service requests'}</Link>
    {!snapshot && <p className="muted" role="status">Loading request…</p>}
    {snapshot && 'error' in snapshot && <ServiceLoadError message={snapshot.error} refresh={refresh} />}
    {request && <>
      <header className="card content-card service-provider service-project-heading">
        <div className="service-project-title"><span className="service-project-icon"><BriefcaseBusiness size={24} /></span>
          <div><p className="service-meta">{request.project ? 'Service project' : request.projectBriefId ? 'Project brief proposal' : request.kind === 'inquiry' ? 'Service inquiry' : 'Proposal request'}</p>
            <h1>{request.title}</h1>
            <div className="service-card-meta"><span>{request.otherName}</span>
              {request.offeringTitle && request.offeringTitle !== request.title && <span>{request.offeringTitle}</span>}
              <span><Clock3 size={15} /> {serviceDate(request.createdAt)}</span></div></div>
        </div>
        <RequestStatus value={serviceProgress(request)} provider={provider} changesRequested={request.changesRequested} />
      </header>
      <ProjectProgress request={request} />
      {error && <p className="dialog-error" role="alert">{error}</p>}
      <div className="service-workspace">
        <div className="service-stack">
          <section className="card content-card service-detail-card">
            <h2><ClipboardList size={19} /> Project brief</h2>
            <div className="service-person">
              <Avatar person={{ name: request.otherName, image: request.otherImage }} size={39} />
              <div><strong>{request.otherName}</strong><small>{provider ? 'Client' : 'Service provider'}</small></div>
            </div>
            <ServiceRequestContext serviceName={request.serviceName} serviceCategory={request.serviceCategory}
              providerName={request.providerName} requesterName={request.requesterName} receipt={request} />
            {request.details ? <ServiceBriefSummary details={request.details} brief={request.brief} category={request.serviceCategory}
              attachments={request.attachments.map((file) => ({ name: file.name, href: `/api/services/requests/${request.id}/attachments/${file.id}` }))} /> : <>
              <p className="service-copy">{request.brief}</p>
              {request.budget && <p><strong>Budget</strong> {request.budget}</p>}
            </>}
            <Link className="text-link" href={serviceProviderHref(request.providerId, request.offeringId ?? undefined)}>View service page</Link>
          </section>
          {(open || quote) && <section className="card content-card service-detail-card">
            <h2>Proposal{quote && quote.version > 1 && <small className="service-meta">Version {quote.version}</small>}</h2>
            {quote ? <>
              <div className="service-quote"><div><span>Quote</span><strong>{quoteAmount(quote)}</strong></div>
                <div><span>Delivery date</span><strong>{serviceDate(quote.delivery)}</strong></div></div>
              <p className="service-copy">{quote.scope}</p>
            </> : <p className="muted">{provider ? 'Set a price, delivery date, and scope before sending a proposal.' : 'Waiting for the provider to send a proposal.'}</p>}
            {request.proposalChanges.length > 0 && <div className="service-proposal-change">
              <strong>{request.changesRequested ? 'Changes requested' : 'Latest change request'}</strong>
              <p className="service-copy">{request.proposalChanges[0].body}</p>
              <small className="muted">Proposal version {request.proposalChanges[0].version} · {serviceDate(request.proposalChanges[0].createdAt)}</small>
              {request.proposalChanges.length > 1 && <details><summary>Earlier change requests</summary>
                <ul>{request.proposalChanges.slice(1).map((change) => <li key={change.version}>
                  <small className="muted">Proposal version {change.version} · {serviceDate(change.createdAt)}</small>
                  <p className="service-copy">{change.body}</p>
                </li>)}</ul></details>}
            </div>}
            <div className="service-actions">
              {canQuote && provider && <button className="button primary" onClick={() => setPanel('quote')}>{quote ? 'Revise proposal' : 'Write proposal'}</button>}
              {open && provider && <button className="button secondary" disabled={busy} onClick={() => void decide('decline')}>Decline request</button>}
              {canQuote && !provider && quote && !request.changesRequested && <>
                <button className="button primary" disabled={busy} onClick={() => void decide('accept')}>Accept proposal</button>
                <button className="button secondary" disabled={busy} onClick={() => setPanel('changes')}>Request changes</button>
              </>}
              {open && !provider && quote && <button className="button secondary" disabled={busy} onClick={() => void decide('reject')}>Reject proposal</button>}
              {open && !provider && !quote && <button className="button secondary" disabled={busy} onClick={() => void decide('cancel')}>Cancel request</button>}
              {open && !provider && quote && request.threadId && <Link className="text-link" href={serviceChatHref(request.threadId)}>Discuss in Messages</Link>}
              {provider && request.status === 'accepted' && !request.startedAt && <button className="button primary" disabled={busy} onClick={() => void decide('start')}>Start work</button>}
              {provider && request.status === 'accepted' && request.startedAt && <button className="button primary" disabled={busy} onClick={() => void decide('deliver')}>Mark delivered</button>}
              {!provider && request.status === 'delivered' && <button className="button primary" disabled={busy} onClick={() => void decide('complete')}><Check size={17} /> Confirm completion</button>}
              {(request.status === 'accepted' || request.status === 'delivered') && <button className="button secondary" disabled={busy} onClick={() => void decide('cancel-project')}>Cancel project</button>}
            </div>
          </section>}
          {request.status === 'completed' && <section className="card content-card service-detail-card">
            <h2>Review</h2>
            {request.review ? <><ServiceRating rating={request.review.rating} count={1} /><p className="service-copy">{request.review.body}</p></> :
              provider ? <p className="muted">The client can leave a review from this request.</p> :
                <button className="button primary service-inline-button" onClick={() => setPanel('review')}><Star size={17} /> Leave a review</button>}
          </section>}
        </div>
        <RequestThread request={request} refresh={refresh} />
      </div>
      {panel === 'quote' && <ProposalForm requestId={id} quote={quote ?? null} deadline={request.projectDeadline} close={() => setPanel(null)} saved={() => { setPanel(null); refresh(); }} />}
      {panel === 'changes' && quote && <ProposalChangesForm requestId={id} version={quote.version} close={() => setPanel(null)} saved={() => { setPanel(null); refresh(); }} />}
      {panel === 'review' && <ReviewForm requestId={id} close={() => setPanel(null)} saved={() => { setPanel(null); refresh(); }} />}
    </>}
  </div>;
}
