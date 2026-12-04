'use client';

import Link from 'next/link';
import { Fragment, useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, BellOff, BriefcaseBusiness, CheckCheck, Clock, CornerUpRight, Download, Ellipsis, FileText, Info, Mail, MessageCircle, Mic, Paperclip, Pin, Plus, Reply, Search, Smile, Square, Users, X } from 'lucide-react';
import { InlineAiDraft } from './ai-draft';
import { useApiMutation, useApiResource } from './api-resource';
import { Avatar, Dialog } from './components';
import { ChatActions, DeleteChatDialog } from './chat-actions';
import { api, type Dashboard } from './data';
import { attachmentSize, FollowUpReminder, InboxDetails, type InboxDetail } from './inbox-details';
import { quoteAmount, requestLabels, serviceDate, serviceProgress, serviceRequestHref, type InboxServiceProject, type ServiceProjectCard } from './service-data';
import { ProposalChangesForm } from './service-forms';

const emojis = ['👍', '❤️', '🎉', '👏', '💡', '😊'];
const collections = { focused: 'Focused', requests: 'Requests', archived: 'Archived' };
type Collection = keyof typeof collections;
export type InboxTarget = { id: number } | { person: string; application?: number };
type Peer = { id: string; name: string; image: string | null; readThrough: number; typingUntil: string | null; online: boolean };
type Thread = {
  id: number; title: string; isGroup: boolean; members: Peer[]; requestStatus: 'pending' | 'accepted' | 'declined';
  requestSender: string | null; requestKind: 'connection' | 'inmail' | 'hiring' | 'service'; archived: boolean; muted: boolean; connected: boolean;
  serviceRequestId: number | null; serviceCanSend: boolean;
  pinnedAt: string | null; markedUnreadAt: string | null; followUpAt: string | null; clearedThrough: number;
};
type Entry = Thread & { preview: string; unread: number; lastAt: string | null };
type MessageReference = { id: number; sender: string; preview: string };
type Message = {
  id: number; sender: string; body: string; createdAt: string; editedAt: string | null; deleted: boolean; forwarded: boolean;
  file: { name: string; mime: string; size?: number } | null; reactions: { emoji: string; member: string }[];
  reply: MessageReference | null; pinnedAt: string | null; projectCard: ServiceProjectCard | null;
};
type Conversation = Thread & { messages: Message[]; canSend: boolean; firstSent: boolean; serviceProject: InboxServiceProject | null };
const titleFor = (thread: Thread, me: string) => thread.title || thread.members.find((peer) => peer.id !== me)?.name || 'Conversation';

const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const fullDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const shortTime = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

function messageDay(date: Date, today: Date, yesterday: Date) {
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.getFullYear() === today.getFullYear() ? shortDate.format(date) : fullDate.format(date);
}

function ConversationAvatar({ thread, me }: { thread: Thread; me: string }) {
  const peers = thread.members.filter((peer) => peer.id !== me);
  if (!thread.isGroup && peers[0]) return <Avatar person={peers[0]} size={44} />;
  if (thread.isGroup && peers.length >= 2) return <span className="inbox-group-avatar" aria-hidden="true">
    <Avatar person={peers[0]} size={30} /><Avatar person={peers[1]} size={30} />
  </span>;
  return <span className="tile-icon inbox-avatar-fallback"><Users size={20} /></span>;
}

export function Messages({ dashboard, target, revision, select }: {
  dashboard: Dashboard; target: InboxTarget | null; revision: number; select: (id?: number) => void;
}) {
  const [view, setView] = useState<Collection>('focused');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [compose, setCompose] = useState(false);
  const [threadError, setThreadError] = useState('');
  const searchInput = useRef<HTMLInputElement>(null);
  const person = target && 'person' in target ? target.person : '';
  const application = target && 'application' in target ? target.application : undefined;
  const me = dashboard.me.id;
  const { snapshot, refresh } = useApiResource<Entry[]>(`inbox?view=${view}&q=${encodeURIComponent(query)}`, revision, true);
  const requests = useApiResource<{ count: number }>('inbox/request-count', revision, true);
  const requestCount = requests.snapshot && 'data' in requests.snapshot ? requests.snapshot.data.count : 0;
  const threads = snapshot && 'data' in snapshot ? snapshot.data : [];
  const current = target && 'id' in target ? target.id : undefined;
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);

  useEffect(() => {
    if (!person) return;
    const controller = new AbortController();
    void api<{ id: number }>('inbox/direct', { method: 'POST', body: JSON.stringify({ person, application }), signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) select(result.id); })
      .catch((failure: Error) => { if (!controller.signal.aborted) setThreadError(failure.message); });
    return () => controller.abort();
  }, [person, application, select]);

  function changeView(next: Collection) {
    setView(next);
    setThreadError('');
    select();
  }

  return <div className="messages-page">
    <header className="page-intro messages-intro">
      <h1>Messages</h1>
      <button className="button primary" onClick={() => setCompose(true)}><Plus size={18} /> New message</button>
    </header>
    <section className="card inbox-workspace" aria-label="Inbox" data-conversation={Boolean(target)}>
      <aside className="inbox-sidebar" aria-label="Conversations">
        <form className="inbox-search" onSubmit={(event) => { event.preventDefault(); setQuery(search.trim()); select(); }}>
          <button className="icon-btn" aria-label="Search messages" title="Search messages"><Search size={19} /></button>
          <input ref={searchInput} aria-label="Search messages" placeholder="Search messages" maxLength={120} value={search}
            onChange={(event) => { setSearch(event.target.value); if (!event.target.value.trim()) setQuery(''); }} />
          {search && <button type="button" className="icon-btn" aria-label="Clear message search" title="Clear search" onClick={() => {
            setSearch(''); setQuery(''); select(); searchInput.current?.focus();
          }}><X size={17} /></button>}
        </form>
        <div className="inbox-tabs" role="group" aria-label="Inbox filters">{(Object.keys(collections) as Collection[]).map((key) =>
          <button key={key} aria-pressed={view === key} onClick={() => changeView(key)}>
            {collections[key]}{key === 'requests' && requestCount > 0 && <span className="inbox-request-count">{requestCount}</span>}
          </button>)}</div>
        {!snapshot ? <p className="muted inbox-help" role="status">Loading conversations…</p> :
          'error' in snapshot ? <p className="form-error inbox-help" role="alert">{snapshot.error}</p> :
          threads.length ? <ul className="inbox-list">{threads.map((thread) => {
            const date = thread.lastAt ? new Date(thread.lastAt) : null;
            const stamp = date && (date.toDateString() === today.toDateString() ? shortTime.format(date) : messageDay(date, today, yesterday));
            return <li key={thread.id}>
              <button aria-pressed={current === thread.id} onClick={() => { setThreadError(''); select(thread.id); }}>
                <ConversationAvatar thread={thread} me={me} />
                <span className="inbox-list-copy">
                  <span className="inbox-list-title"><strong>{titleFor(thread, me)}</strong>
                    {thread.serviceRequestId && <BriefcaseBusiness size={14} aria-label="Service project" />}
                    {(thread.unread > 0 || thread.markedUnreadAt) && <span className="inbox-unread"><span className="sr-only">
                      {thread.unread > 0 ? `${thread.unread} unread` : 'Marked unread'}</span></span>}
                    {thread.pinnedAt && <Pin size={13} aria-label="Pinned chat" />}
                    {thread.followUpAt && <Clock size={13} aria-label="Follow-up scheduled" />}
                    {thread.muted && <BellOff size={13} aria-label="Muted" />}
                  </span>
                  <small>{thread.preview || 'New conversation'}</small>
                </span>
                {stamp && <time dateTime={thread.lastAt ?? undefined}>{stamp}</time>}
              </button>
            </li>;
          })}</ul> : <p className="muted inbox-help">{query ? 'No messages match this search.' : 'No conversations here yet.'}</p>}
      </aside>
      <div className="inbox-conversation">
        {target && <button className="inbox-back text-link" onClick={() => select()}><ArrowLeft size={17} /> All messages</button>}
        {current ? <InboxThread key={current} id={current} dashboard={dashboard} revision={revision} search={query}
          onMarkUnread={() => select()}
          onDelete={() => { refresh(); requests.refresh(); select(); }}
          onChanged={refresh} onArchive={(archived) => changeView(archived ? 'archived' : 'focused')}
          onRequest={() => { requests.refresh(); setView('focused'); select(current); }} />
          : person ? <div className="inbox-help">{threadError ? <p className="form-error" role="alert">{threadError}</p> :
            <p className="muted" role="status">Opening conversation…</p>}</div>
          : <div className="thread-empty"><MessageCircle size={24} /><p>Choose a conversation</p></div>}
      </div>
    </section>
    {compose && <NewConversation dashboard={dashboard} close={() => setCompose(false)} open={(id) => {
      setCompose(false); setView('focused'); setSearch(''); setQuery(''); refresh(); select(id);
    }} />}
  </div>;
}

function InboxProject({ project, changed }: { project: InboxServiceProject; changed: () => void }) {
  const { save, busy, error } = useApiMutation();
  const [changing, setChanging] = useState(false);
  const quote = project.quote;
  const label = project.changesRequested ? 'Changes requested'
    : project.status === 'quoted' && project.role === 'provider' ? 'Proposal sent' : requestLabels[serviceProgress(project)];

  async function decide(action: 'accept' | 'reject') {
    const confirmation = action === 'reject' ? 'Reject this proposal and close the request?' : project.fromBrief || project.quoteGroupId
      ? 'Accept this proposal and close the other requests for this project?' : 'Accept this proposal and create the project?';
    if (!window.confirm(confirmation)) return;
    if (await save(`services/requests/${project.id}/decision`, { action, ...(action === 'accept' ? { version: quote?.version } : {}) })) changed();
  }

  return <section className="inbox-project-bar" aria-label="Service project">
    <div className="inbox-project-line"><span className="inbox-project-icon"><BriefcaseBusiness size={17} /></span>
      <div><strong>{label}</strong>{quote && <small>{quoteAmount(quote)} · Delivery by {serviceDate(quote.delivery)}</small>}</div>
      <Link className="text-link" href={serviceRequestHref(project.id)}>View Project</Link>
    </div>
    {quote && project.role === 'client' && project.status === 'quoted' && <div className="inbox-project-proposal">
      <details><summary>Proposal scope</summary><p>{quote.scope}</p></details>
      <div className="service-actions">
        {project.canAccept && <button type="button" className="button primary compact" disabled={busy} onClick={() => void decide('accept')}>Accept proposal</button>}
        {project.canAccept && <button type="button" className="button secondary compact" disabled={busy} onClick={() => setChanging(true)}>Request changes</button>}
        <button type="button" className="button secondary compact" disabled={busy} onClick={() => void decide('reject')}>Reject proposal</button>
      </div>
    </div>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {changing && quote && <ProposalChangesForm requestId={project.id} version={quote.version} close={() => setChanging(false)}
      saved={() => { setChanging(false); changed(); }} />}
  </section>;
}

function NewConversation({ dashboard, close, open }: { dashboard: Dashboard; close: () => void; open: (id: number) => void }) {
  const [group, setGroup] = useState(false);
  const [members, setMembers] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const mutation = useApiMutation();
  const access = useApiResource<{ inMailLimit: number; remaining: number }>('inbox/access').snapshot;
  const plan = access && 'data' in access ? access.data : undefined;
  const profileSearch = query.trim().length >= 2 ? `inbox/people?q=${encodeURIComponent(query.trim())}` : null;
  const { snapshot } = useApiResource<{ id: string; name: string; connection: boolean }[]>(profileSearch);
  const people = (snapshot && 'data' in snapshot ? snapshot.data : dashboard.people
    .filter((item) => item.connection === 'connected').map((item) => ({ ...item, connection: true })))
    .filter((item) => !group || item.connection);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const result = await mutation.save<{ id: number }>(group ? 'inbox/groups' : 'inbox/direct', group
      ? { title: form.get('title'), members } : { person: members[0] });
    if (result) open(result.id);
  }
  return <Dialog title="New message" close={close} error={mutation.error}>
    <form className="field-form" onSubmit={submit}>
      <div className="filter-tabs"><button type="button" aria-pressed={!group} onClick={() => { setGroup(false); setMembers([]); }}>Direct message</button>
        <button type="button" aria-pressed={group} onClick={() => { setGroup(true); setMembers([]); }}>Group chat</button></div>
      {group && <label>Group name<input name="title" required maxLength={80} /></label>}
      <label>Find a member<input value={query} maxLength={120} onChange={(event) => setQuery(event.target.value)} placeholder="Type a name" /></label>
      {!group && <small className="muted">{plan?.inMailLimit ? `${plan.remaining} of ${plan.inMailLimit} InMail requests available this month` : 'InMail to people outside your network is available on eligible Premium plans.'}</small>}
      <fieldset className="inbox-picker"><legend>{group ? 'Select 2–15 connections' : 'Select one member'}</legend>
        {people.map((person) => <label key={person.id}><input type={group ? 'checkbox' : 'radio'} name={group ? undefined : 'recipient'}
          checked={members.includes(person.id)} disabled={group && members.length >= 15 && !members.includes(person.id)}
          onChange={() => setMembers((previous) => !group ? [person.id] : previous.includes(person.id)
            ? previous.filter((id) => id !== person.id) : [...previous,person.id])} />{person.name}{!person.connection && ' · InMail'}</label>)}
        {!people.length && <p className="muted">No matching members.</p>}
      </fieldset>
      <button className="button primary" disabled={mutation.busy || members.length < (group ? 2 : 1)}>Open conversation</button>
    </form>
  </Dialog>;
}

function InboxThread({ id, dashboard, revision, search, onMarkUnread, onChanged, onArchive, onRequest, onDelete }: {
  id: number; dashboard: Dashboard; revision: number; search: string; onChanged: () => void; onArchive: (archived: boolean) => void;
  onRequest: () => void; onMarkUnread: () => void; onDelete: () => void;
}) {
  const me = dashboard.me;
  const mutation = useApiMutation();
  const [older, setOlder] = useState<Message[]>([]);
  const [loadedAll, setLoadedAll] = useState(false);
  const [fullSearch, setFullSearch] = useState('');
  const [reply, setReply] = useState<MessageReference>();
  const [details, setDetails] = useState<'overview' | InboxDetail>();
  const [reminder, setReminder] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [historyAnchor, setHistoryAnchor] = useState<number>();
  const [jumpTarget, setJumpTarget] = useState<{ id: number }>();
  const [menu, setMenu] = useState<{ message: Message; kind: 'edit' | 'report' | 'forward' }>();
  const [typingClock, setTypingClock] = useState(() => Date.now());
  const lastTyping = useRef(0);
  const lastRead = useRef(0);
  const opened = useRef(false);
  const leavingUnread = useRef(false);
  const loadingOlder = useRef(false);
  const log = useRef<HTMLDivElement>(null);
  const detailsTrigger = useRef<HTMLButtonElement>(null);
  const nearBottom = useRef(true);
  const showingResults = useRef(false);
  const activeQuery = fullSearch === search ? '' : search;
  const endpoint = `inbox/threads/${id}`;
  const { snapshot, refresh } = useApiResource<Conversation>(`${endpoint}?q=${encodeURIComponent(activeQuery)}`,revision,true);
  const history = useApiResource<Conversation>(historyAnchor ? `${endpoint}?around=${historyAnchor}` : null, revision);
  const historicalMessages = history.snapshot && 'data' in history.snapshot ? history.snapshot.data.messages : undefined;
  const data = snapshot && 'data' in snapshot ? snapshot.data : undefined;
  const messages = data?.messages ?? [];
  const lastId = messages.at(-1)?.id;
  const lastSender = messages.at(-1)?.sender;
  const all = (historicalMessages ?? (activeQuery ? messages : [...older,...messages]))
    .filter((message) => message.id > (data?.clearedThrough ?? 0));
  const markedUnreadAt = data?.markedUnreadAt;
  const hasThread = Boolean(data);
  const detailsOpen = Boolean(details);

  useEffect(() => {
    const dismissActions = () => log.current?.querySelector<HTMLElement>('.message-options:popover-open')?.hidePopover();
    window.addEventListener('resize', dismissActions);
    return () => window.removeEventListener('resize', dismissActions);
  }, []);

  useEffect(() => {
    const expiry = Math.max(0,...(data?.members ?? []).filter((peer) => peer.id !== me.id)
      .map((peer) => peer.typingUntil ? Date.parse(peer.typingUntil) : 0));
    if (expiry <= Date.now()) return;
    const timer = window.setTimeout(() => setTypingClock(Date.now()),expiry-Date.now()+50);
    return () => window.clearTimeout(timer);
  }, [data?.members, me.id]);
  useEffect(() => {
    if (historyAnchor || jumpTarget) return;
    if (activeQuery) {
      showingResults.current = true;
      if (log.current) log.current.scrollTop = 0;
      return;
    }
    if (log.current && (showingResults.current || nearBottom.current || lastSender === me.id)) {
      log.current.scrollTop = log.current.scrollHeight;
    }
    showingResults.current = false;
  }, [lastId, lastSender, me.id, activeQuery, historyAnchor, jumpTarget]);
  useEffect(() => {
    if (!hasThread || activeQuery || historyAnchor) return;
    const mark = () => {
      if (document.hidden || leavingUnread.current) return;
      const clearUnreadAt = !opened.current ? markedUnreadAt : undefined;
      const readThrough = lastId && lastId > lastRead.current ? lastId : undefined;
      opened.current = true;
      if (!clearUnreadAt && !readThrough) return;
      if (readThrough) lastRead.current = readThrough;
      void api(endpoint, { method: 'PATCH', body: JSON.stringify({ readThrough, clearUnreadAt }) })
        .catch(() => { lastRead.current = 0; if (clearUnreadAt) opened.current = false; });
    };
    mark();
    document.addEventListener('visibilitychange',mark);
    return () => document.removeEventListener('visibilitychange',mark);
  }, [lastId, endpoint, activeQuery, hasThread, historyAnchor, markedUnreadAt]);

  const jumpReady = !historyAnchor || Boolean(historicalMessages);
  useEffect(() => {
    if (!jumpTarget || !jumpReady) return;
    const viewport = log.current;
    const message = viewport?.querySelector<HTMLElement>(`#inbox-message-${jumpTarget.id}`);
    if (!viewport || !message) return;
    message.focus({ preventScroll: true });
    viewport.scrollTop += message.getBoundingClientRect().top - viewport.getBoundingClientRect().top
      - Math.max(0, (viewport.clientHeight - message.offsetHeight) / 2);
  }, [jumpTarget, jumpReady]);

  function jump(message: number) {
    setDetails(undefined);
    if (!all.some((entry) => entry.id === message)) setHistoryAnchor(message);
    setJumpTarget({ id: message });
  }

  function closeDetails() {
    setDetails(undefined);
    requestAnimationFrame(() => detailsTrigger.current?.focus({ preventScroll: true }));
  }

  function backToLatest() {
    nearBottom.current = true;
    setHistoryAnchor(undefined);
    setJumpTarget(undefined);
  }

  function typing() {
    const now = Date.now();
    if (now-lastTyping.current<3200 || data?.requestStatus !== 'accepted') return;
    lastTyping.current = now;
    void api(endpoint,{ method: 'PATCH', body: JSON.stringify({ typing: true }) }).catch(() => {});
  }

  async function settings(fields: { muted?: boolean; archived?: boolean; request?: string; pinned?: boolean; markUnread?: true }) {
    if (fields.markUnread) leavingUnread.current = true;
    if (await mutation.save(endpoint,fields,'PATCH')) {
      if (fields.markUnread) onMarkUnread();
      refresh(); onChanged();
      if (fields.archived !== undefined) onArchive(fields.archived);
      if (fields.request) onRequest();
    } else if (fields.markUnread) leavingUnread.current = false;
  }

  async function loadMore() {
    const first = all[0]?.id;
    if (!first || loadingOlder.current) return;
    loadingOlder.current = true;
    try {
      const previous = await api<Conversation>(`${endpoint}?before=${first}`);
      setOlder((value) => [...previous.messages,...value]);
      if (previous.messages.length<60) setLoadedAll(true);
    } catch {
      refresh();
    } finally {
      loadingOlder.current = false;
    }
  }

  if (!snapshot) return <p className="muted inbox-help" role="status">Loading conversation…</p>;
  if (!data) return <p className="form-error inbox-help" role="alert">{'error' in snapshot && snapshot.error}</p>;
  const other = data.members.find((peer) => peer.id !== me.id);
  const typingNames = data.members.filter((peer) => peer.id !== me.id && peer.typingUntil && Date.parse(peer.typingUntil)>typingClock)
    .map((peer) => peer.name.split(' ')[0]);
  const pending = data.requestStatus === 'pending';
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const senderName = (member: string) => member === me.id ? 'You' : data.members.find((peer) => peer.id === member)?.name || 'Former member';
  const title = titleFor(data, me.id);
  const detailsId = `conversation-details-${id}`;
  return <div className="inbox-thread-layout" data-details-open={detailsOpen}>
    <div className="inbox-thread" inert={detailsOpen}>
      <header className="thread-heading">
        <div className="thread-heading-main">
          <ConversationAvatar thread={data} me={me.id} />
          <div className="thread-heading-name"><h2>{title}</h2>
            <small>{!data.isGroup && other?.online && <span className="inbox-online" aria-hidden="true" />}
              {data.isGroup ? `${data.members.length} members` : other?.online ? 'Online' : 'Offline'}
              {data.requestKind !== 'connection' && ` · ${data.requestKind === 'inmail' ? 'InMail' : data.requestKind === 'service' ? 'Project chat' : 'Hiring'}`}</small></div>
          <Info className="thread-details-icon" size={17} aria-hidden="true" />
          <button ref={detailsTrigger} type="button" className="thread-details-trigger" title="Shared in this chat"
            aria-label={`Shared in this chat with ${title}`} aria-expanded={detailsOpen} aria-controls={detailsOpen ? detailsId : undefined}
            onClick={() => setDetails('overview')} />
        </div>
        {!data.isGroup && other && <Link className="button secondary compact inbox-profile-link"
          href={`/members/${encodeURIComponent(other.id)}`}>View profile</Link>}
        <ChatActions archived={data.archived} muted={data.muted} disabled={mutation.busy}
          change={(fields) => void settings(fields)} remove={() => setConfirmDelete(true)}>
            {data.isGroup && <p className="inbox-group-members">{data.members.map((member) => member.name).join(', ')}</p>}
            <button disabled={mutation.busy} onClick={(event) => {
              event.currentTarget.closest('details')?.removeAttribute('open'); void settings({ pinned: !data.pinnedAt });
            }}><Pin size={16} /> {data.pinnedAt ? 'Unpin chat' : 'Pin chat'}</button>
            <button disabled={mutation.busy} onClick={(event) => {
              event.currentTarget.closest('details')?.removeAttribute('open'); void settings({ markUnread: true });
            }}><Mail size={16} /> Mark as unread</button>
            <button onClick={(event) => { event.currentTarget.closest('details')?.removeAttribute('open'); setReminder(true); }}>
              <Clock size={16} /> {data.followUpAt ? 'Edit follow-up reminder' : 'Set follow-up reminder'}</button>
            <button onClick={(event) => { event.currentTarget.closest('details')?.removeAttribute('open'); setDetails('pinned'); }}>
              <Pin size={16} /> Pinned messages</button>
            <button onClick={(event) => { event.currentTarget.closest('details')?.removeAttribute('open'); setDetails('files'); }}>
              <Paperclip size={16} /> Shared files and links</button>
        </ChatActions>
      </header>
      {data.serviceProject && <InboxProject project={data.serviceProject} changed={() => { refresh(); onChanged(); }} />}
      {historyAnchor ? <div className="thread-context">
        {history.snapshot && 'error' in history.snapshot ? <span role="alert">{history.snapshot.error}</span> :
          <span>{historicalMessages ? 'Earlier messages' : 'Opening message…'}</span>}
        <button className="text-link" onClick={backToLatest}>{activeQuery ? 'Back to results' : 'Back to latest'}</button>
      </div> : activeQuery && <div className="thread-context"><span>Matches for “{activeQuery}”</span><button className="text-link" onClick={() => setFullSearch(search)}>View full conversation</button></div>}
      <div ref={log} className="thread-messages" role="region" aria-label="Conversation messages" tabIndex={0}
        onScroll={(event) => {
          const viewport = event.currentTarget;
          nearBottom.current = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 80;
          viewport.querySelector<HTMLElement>('.message-options:popover-open')?.hidePopover();
        }}
        onLoadCapture={(event) => {
          if (!activeQuery && !historyAnchor && !jumpTarget && nearBottom.current && event.target instanceof HTMLImageElement) {
            event.currentTarget.scrollTop = event.currentTarget.scrollHeight;
          }
        }}>
        {!activeQuery && !historyAnchor && messages.length===60 && !loadedAll && <button className="text-link thread-load-earlier" onClick={() => void loadMore()}>Load earlier messages</button>}
        {all.map((message, index) => {
          const date = new Date(message.createdAt);
          const previous = all[index - 1];
          const newDay = !previous || new Date(previous.createdAt).toDateString() !== date.toDateString();
          return <Fragment key={message.id}>
            {newDay && <div className="thread-date">{messageDay(date, today, yesterday)}</div>}
            <MessageItem message={message} mine={message.sender === me.id} data={data} me={me.id}
              replyName={message.reply ? senderName(message.reply.sender) : undefined}
              highlighted={jumpTarget?.id === message.id} jump={jump}
              onReply={data.canSend && data.requestStatus === 'accepted' ? () => setReply({
                id: message.id, sender: message.sender, preview: message.body.slice(0,180) || message.file?.name || 'Attachment'
              }) : undefined}
              showAvatar={newDay || previous.sender !== message.sender}
              open={(kind) => setMenu({ message,kind })} update={async (fields, method) => {
                if (await mutation.save(`inbox/messages/${message.id}`,fields,method)) {
                  setOlder((current) => current.map((entry) => entry.id !== message.id ? entry : 'pinned' in fields
                    ? { ...entry, pinnedAt: fields.pinned ? new Date().toISOString() : null }
                    : method === 'DELETE' ? { ...entry, deleted: true, pinnedAt: null } : entry));
                  refresh(); history.refresh(); onChanged();
                }
              }} />
          </Fragment>;
        })}
        {!all.length && <div className="thread-empty"><MessageCircle size={22} /><p>{activeQuery ? 'No matching messages in this conversation.' : 'Start the conversation with a message.'}</p></div>}
      </div>
      {mutation.error && <p className="form-error inbox-help" role="alert">{mutation.error}</p>}
      {!!typingNames.length && <span className="typing-message" role="status">{typingNames.join(', ')} {typingNames.length === 1 ? 'is' : 'are'} typing…</span>}
      {pending && (data.requestSender !== me.id ? <div className="thread-context"><span>Accept the request to reply.</span>
        <button className="button primary compact" onClick={() => void settings({ request: 'accepted' })} disabled={mutation.busy}>Accept request</button>
        <button className="button secondary compact" onClick={() => void settings({ request: 'declined' })} disabled={mutation.busy}>Decline</button>
      </div> : <p className="muted inbox-help">{data.firstSent ? 'Waiting for the recipient to accept your request.' : 'Introduce yourself with a text message.'}</p>)}
      {data.requestStatus==='declined' && <p className="muted inbox-help">This message request was declined.</p>}
      {!pending && data.requestStatus==='accepted' && !data.canSend && <p className="muted inbox-help">
        {data.serviceRequestId ? 'This project conversation is closed.' : 'Reconnect to send another message.'}</p>}
      {data.canSend && <MessageComposer endpoint={endpoint} allowFiles={!pending} ai={me.aiAvailable} onTyping={typing}
        reply={reply} replyName={reply && senderName(reply.sender)} cancelReply={() => setReply(undefined)}
        sent={() => { setReply(undefined); backToLatest(); refresh(); onChanged(); }} />}
      {reminder && <FollowUpReminder endpoint={endpoint} followUpAt={data.followUpAt} close={() => setReminder(false)}
        changed={() => { setReminder(false); refresh(); onChanged(); }} />}
      {menu && <MessageDialog message={menu.message} kind={menu.kind} thread={id} me={me.id} close={() => setMenu(undefined)}
        changed={() => { setMenu(undefined); refresh(); history.refresh(); onChanged(); }} />}
    </div>
    {details && <InboxDetails id={detailsId} endpoint={endpoint} initialSection={details === 'overview' ? undefined : details}
      name={title} avatar={<ConversationAvatar thread={data} me={me.id} />} revision={revision} close={closeDetails} jump={jump} />}
    {confirmDelete && <DeleteChatDialog threadId={id} close={() => setConfirmDelete(false)} deleted={() => {
      setConfirmDelete(false); onDelete();
    }} />}
  </div>;
}

function positionMessageActions(menu: HTMLElement, trigger: HTMLButtonElement, alignRight: boolean) {
  const anchor = trigger.getBoundingClientRect();
  const pane = menu.closest('.thread-messages')?.getBoundingClientRect();
  const { clientWidth, clientHeight } = document.documentElement;
  const padding = 8;
  const gap = 5;
  const spaceAbove = anchor.top - Math.max(0, pane?.top ?? 0) - padding - gap;
  const spaceBelow = Math.min(clientHeight, pane?.bottom ?? clientHeight) - anchor.bottom - padding - gap;
  // Let the menu use the viewport on short chat panes so its controls can still be reached.
  const usePane = Math.max(spaceAbove, spaceBelow) >= 176;
  const above = usePane ? spaceAbove : anchor.top - padding - gap;
  const below = usePane ? spaceBelow : clientHeight - anchor.bottom - padding - gap;
  menu.style.maxHeight = `${Math.max(0, above, below)}px`;
  const { offsetHeight, offsetWidth } = menu;
  const anchorLeft = alignRight ? anchor.right - offsetWidth : anchor.left;
  const left = Math.min(Math.max(anchorLeft, (pane?.left ?? 0) + padding), (pane?.right ?? clientWidth) - padding - offsetWidth);
  const openBelow = below >= offsetHeight || below >= above;
  menu.style.left = `${Math.max(padding, Math.min(left, clientWidth - padding - offsetWidth))}px`;
  menu.style.top = `${openBelow ? anchor.bottom + gap : anchor.top - gap - offsetHeight}px`;
  menu.style.visibility = 'visible';
}

function MessageItem({ message, mine, data, me, showAvatar, replyName, highlighted, jump, onReply, open, update }: {
  message: Message; mine: boolean; data: Conversation; me: string; showAvatar: boolean;
  replyName?: string; highlighted: boolean; jump: (id: number) => void; onReply?: () => void;
  open: (kind: 'edit' | 'report' | 'forward') => void;
  update: (fields: object, method: 'PATCH' | 'DELETE') => Promise<void>;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  const actionsId = `message-actions-${message.id}`;
  const sender = data.members.find((item) => item.id === message.sender);
  const seen = data.members.filter((item) => item.id !== me && item.readThrough >= message.id).length;
  const myReaction = message.reactions.find((item) => item.member === me)?.emoji;
  const attachment = `/api/inbox/messages/${message.id}/file`;
  const date = new Date(message.createdAt);
  const quoted = message.reply;
  const readStatus = data.isGroup ? `Read by ${seen}` : 'Read';
  const sizeLabel = attachmentSize(message.file?.size);
  const dismissActions = () => actions.current?.hidePopover();
  return <article className={`inbox-message ${mine ? 'mine' : ''}`} id={`inbox-message-${message.id}`}
    tabIndex={-1} data-highlighted={highlighted || undefined}>
    {!mine && <div className="message-avatar">{showAvatar && sender && <Avatar person={sender} size={34} />}</div>}
    <div className="message-content">
      {!mine && data.isGroup && showAvatar && <small className="message-sender">{sender?.name || 'Former member'}</small>}
      {message.forwarded && !message.deleted && <small><CornerUpRight size={12} /> Forwarded</small>}
      {message.deleted ? <p className="muted">Message deleted</p> : <>
        {quoted && <button className="message-reply-preview" onClick={() => jump(quoted.id)}>
          <strong>{replyName}</strong><span>{quoted.preview}</span>
        </button>}
        {message.body && <p>{message.body}</p>}
        {message.projectCard && <div className="inbox-project-card">
          <div className="inbox-project-card-heading"><span className="inbox-project-icon"><BriefcaseBusiness size={19} /></span>
            <div><small>{message.projectCard.proposal ? 'Project proposal' : 'Project request'}</small><strong>{message.projectCard.service}</strong></div></div>
          {message.projectCard.title !== message.projectCard.service && <span>{message.projectCard.title}</span>}
          <time dateTime={message.projectCard.createdAt}>{fullDate.format(new Date(message.projectCard.createdAt))} · {shortTime.format(new Date(message.projectCard.createdAt))}</time>
          <Link className="button secondary compact" href={serviceRequestHref(message.projectCard.id)}>View Project</Link>
        </div>}
        {message.file && (message.file.mime.startsWith('image/') ? <a href={attachment} target="_blank" rel="noreferrer"><img className="message-image" src={attachment} alt={message.file.name} /></a>
          : message.file.mime.startsWith('audio/') ? <audio controls preload="metadata" src={attachment} aria-label={message.file.name} />
          : <a className="message-document" href={attachment} download aria-label={`Download ${message.file.name}`}>
            <span className="tile-icon"><FileText size={19} /></span>
            <span><strong>{message.file.name}</strong><small>{message.file.mime === 'application/pdf' ? 'PDF' : 'Document'}
              {sizeLabel && ` · ${sizeLabel}`}</small></span><Download size={16} />
          </a>)}
      </>}
      <div className="message-meta"><small><time dateTime={message.createdAt} title={`${fullDate.format(date)}, ${shortTime.format(date)}`}>{shortTime.format(date)}</time>
        {message.editedAt && !message.deleted && ' · Edited'}</small>
        {message.pinnedAt && <Pin size={13} aria-label="Pinned message" />}
        {mine && seen > 0 && !message.deleted && <span className="message-read" title={readStatus}>
          <CheckCheck size={15} aria-hidden="true" /><span className="sr-only">{readStatus}</span>
        </span>}
        {!message.deleted && <button ref={trigger} className="icon-btn" aria-label="Message actions"
          type="button" popoverTarget={actionsId}><Ellipsis size={16} /></button>}
      </div>
      {!message.deleted && <div ref={actions} id={actionsId} popover="auto" className="message-options"
        role="group" aria-label="Message options" onToggle={(event) => {
          if (event.newState === 'open' && trigger.current) positionMessageActions(event.currentTarget, trigger.current, mine);
          else event.currentTarget.style.visibility = '';
        }}>
        {onReply && <button onClick={() => { dismissActions(); onReply(); }}><Reply size={16} /> Reply</button>}
        {data.requestStatus === 'accepted' && <button onClick={() => {
          dismissActions(); void update({ pinned: !message.pinnedAt }, 'PATCH');
        }}><Pin size={16} /> {message.pinnedAt ? 'Unpin message' : 'Pin message'}</button>}
        <div className="inbox-emojis" aria-label="React to message">{emojis.map((emoji) => <button key={emoji} aria-pressed={myReaction===emoji}
          aria-label={`React ${emoji}`} onClick={() => {
            dismissActions();
            void update({ emoji: myReaction===emoji ? null : emoji },'PATCH');
          }}>{emoji}</button>)}</div>
        {mine && !message.projectCard && <button onClick={() => { dismissActions(); open('edit'); }}>Edit message</button>}
        {data.requestStatus==='accepted' && !message.projectCard && <button onClick={() => { dismissActions(); open('forward'); }}>Forward message</button>}
        {!mine && <button onClick={() => { dismissActions(); open('report'); }}>Report message</button>}
        {mine && !message.projectCard && <button onClick={() => {
          if (window.confirm('Delete this message for everyone in the conversation?')) {
            dismissActions(); void update({},'DELETE');
          }
        }}>Delete message</button>}
      </div>}
      {!message.deleted && !!message.reactions.length && <div className="message-reactions">{emojis.filter((emoji) => message.reactions.some((item) => item.emoji===emoji))
        .map((emoji) => <button key={emoji} aria-pressed={myReaction===emoji} aria-label={`React ${emoji}`}
          onClick={() => void update({ emoji: myReaction===emoji ? null : emoji },'PATCH')}>{emoji} {message.reactions.filter((item) => item.emoji===emoji).length}</button>)}</div>}
    </div>
  </article>;
}

function MessageComposer({ endpoint, allowFiles, ai, onTyping, sent, reply, replyName, cancelReply }: {
  endpoint: string; allowFiles: boolean; ai: boolean; onTyping: () => void; sent: () => void;
  reply?: MessageReference; replyName?: string; cancelReply: () => void;
}) {
  const [text, setText] = useState('');
  const [file, setFile] = useState<File>();
  const [error, setError] = useState('');
  const [recording, setRecording] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);
  const input = useRef<HTMLInputElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const mutation = useApiMutation();

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (timer.current) clearTimeout(timer.current);
      stream.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  useEffect(() => {
    if (reply) editor.current?.focus({ preventScroll: true });
  }, [reply]);

  function choose(next?: File) {
    if (next && next.size>5*1024*1024) {
      setFile(undefined);
      setError('Choose an attachment that is 5 MB or smaller.');
      return;
    }
    setError('');
    setFile(next);
  }

  async function record() {
    if (recorder.current?.state==='recording') {
      recorder.current.stop();
      return;
    }
    setError('');
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setError('Voice recording is unavailable here. You can attach an audio file.');
      return;
    }
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!alive.current) { media.getTracks().forEach((track) => track.stop()); return; }
      stream.current = media;
      const next = new MediaRecorder(media);
      const chunks: Blob[] = [];
      next.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      next.onstop = () => {
        if (timer.current) clearTimeout(timer.current);
        media.getTracks().forEach((track) => track.stop());
        if (!alive.current) return;
        setRecording(false);
        const format = next.mimeType.split(';')[0];
        const extension = format==='audio/mp4' ? 'm4a' : format==='audio/ogg' ? 'ogg' : 'webm';
        if (chunks.length) choose(new File(chunks,`voice-note.${extension}`,{ type: format }));
      };
      recorder.current = next;
      next.start();
      setRecording(true);
      timer.current = setTimeout(() => { if (next.state==='recording') next.stop(); },60000);
    } catch {
      stream.current?.getTracks().forEach((track) => track.stop());
      setError('Allow microphone access to record a voice note.');
    }
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    if (recording || (!text.trim() && !file)) return;
    const payload = new FormData();
    payload.set('body',text);
    if (file) payload.set('file',file);
    if (reply) payload.set('replyTo', String(reply.id));
    if (await mutation.save(`${endpoint}/messages`,payload)) {
      setText(''); setFile(undefined); setError('');
      if (input.current) input.current.value = '';
      sent();
    }
  }

  return <div className="thread-composer">
    {ai && <div className="message-ai-tools"><InlineAiDraft task="message" label="Draft or polish message" context={() => text}
      apply={(value) => setText(value.slice(0, 3000))} /></div>}
    <form className="enhanced-composer" onSubmit={send}>
      {reply && <div className="message-reply-draft">
        <div className="message-reply-preview"><strong>{replyName === 'You' ? 'Replying to yourself' : `Replying to ${replyName}`}</strong>
          <span>{reply.preview}</span></div>
        <button className="icon-btn" type="button" aria-label="Cancel reply" onClick={cancelReply}><X size={16} /></button>
      </div>}
      {file && <div className="message-file-chip"><span>{file.name}</span><button type="button" className="icon-btn" aria-label="Remove attachment"
        onClick={() => { choose(); if (input.current) input.current.value=''; }}><X size={16} /></button></div>}
      {(error || mutation.error) && <p className="form-error" role="alert">{error || mutation.error}</p>}
      <textarea ref={editor} aria-label="Message" placeholder="Write a message…" rows={2} value={text} maxLength={3000}
        onChange={(event) => { setText(event.target.value); if (event.target.value.trim()) onTyping(); }} disabled={mutation.busy}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || window.matchMedia('(pointer: coarse)').matches) return;
          event.preventDefault();
          if (!mutation.busy && !recording && (text.trim() || file)) event.currentTarget.form?.requestSubmit();
        }} />
      <div className="composer-tools">
        {allowFiles && <>
          <input ref={input} type="file" className="sr-only" aria-label="Message attachment" tabIndex={-1}
            accept="image/jpeg,image/png,image/webp,image/gif,application/pdf,audio/webm,audio/ogg,audio/mp4,audio/mpeg,audio/wav"
            onChange={(event) => choose(event.target.files?.[0])} />
          <button type="button" className="icon-btn" aria-label="Attach image, GIF, PDF or audio" title="Attach a file"
            disabled={recording || mutation.busy} onClick={() => input.current?.click()}><Paperclip size={19} /></button>
        </>}
        <details className="post-menu composer-emojis"><summary className="icon-btn" aria-label="Insert emoji" title="Insert emoji"><Smile size={19} /></summary>
          <div className="menu-panel inbox-emojis">{emojis.map((emoji) => <button type="button" key={emoji}
            aria-label={`Insert ${emoji}`} onClick={(event) => {
              event.currentTarget.closest('details')?.removeAttribute('open');
              setText((value) => (value+emoji).slice(0,3000));
            }}>{emoji}</button>)}</div></details>
        {allowFiles && <button type="button" className="icon-btn" aria-label={recording ? 'Stop recording' : 'Record voice note'}
          title={recording ? 'Stop recording' : 'Record voice note'} aria-pressed={recording} disabled={mutation.busy}
          onClick={() => void record()}>{recording ? <Square size={17} /> : <Mic size={19} />}</button>}
        <button className="button primary compact composer-send" disabled={(!text.trim() && !file) || mutation.busy || recording}>
          {mutation.busy ? 'Sending…' : 'Send'}
        </button>
      </div>
      {recording && <span className="typing-message" role="status">Recording · up to 1 minute</span>}
    </form>
  </div>;
}

function MessageDialog({ message, kind, thread, me, close, changed }: {
  message: Message; kind: 'edit' | 'report' | 'forward'; thread: number; me: string; close: () => void; changed: () => void;
}) {
  const mutation = useApiMutation();
  const { snapshot } = useApiResource<Entry[]>(kind==='forward' ? 'inbox?view=focused' : null);
  const choices = snapshot && 'data' in snapshot ? snapshot.data.filter((entry) => entry.id!==thread && entry.requestStatus==='accepted'
    && (entry.serviceRequestId ? entry.serviceCanSend : entry.isGroup || entry.requestKind!=='connection' || entry.connected)) : [];
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const result = kind==='forward' ? await mutation.save(`inbox/threads/${form.get('thread')}/messages`,{ forward: message.id })
      : await mutation.save(`inbox/messages/${message.id}`,kind==='edit' ? { body: form.get('body') } : { reason: form.get('reason') },'PATCH');
    if (result) changed();
  }
  const heading = { edit: 'Edit message', report: 'Report message', forward: 'Forward message' };
  return <Dialog title={heading[kind]} close={close} error={mutation.error}>
    <form className="field-form" onSubmit={submit}>
      {kind==='edit' && <label>Message<textarea aria-label="Message" name="body" defaultValue={message.body} maxLength={3000} required={!message.file} /></label>}
      {kind==='report' && <><p className="muted">A moderator will receive a copy of this message and the reason you select.</p>
        <label>Reason<select name="reason">{['Spam','Harassment','Fraud or impersonation','Other'].map((reason) => <option key={reason}>{reason}</option>)}</select></label></>}
      {kind==='forward' && <label>Conversation<select aria-label="Conversation" name="thread" required defaultValue=""><option value="" disabled>Select a conversation</option>
        {choices.map((entry) => <option key={entry.id} value={entry.id}>{titleFor(entry,me)}</option>)}</select></label>}
      <button className="button primary" disabled={mutation.busy || (kind==='forward' && !choices.length)}>
        {kind==='edit' ? 'Save changes' : kind==='report' ? 'Submit report' : 'Forward'}</button>
    </form>
  </Dialog>;
}
