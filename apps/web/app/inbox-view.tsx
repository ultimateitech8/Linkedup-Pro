'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Archive, BellOff, CornerUpRight, Ellipsis, FileText, MessageCircle, Mic, Paperclip, Plus, Send, Smile, Square, Users, X } from 'lucide-react';
import { InlineAiDraft } from './ai-draft';
import { useApiMutation, useApiResource } from './api-resource';
import { Avatar, Dialog, Empty } from './components';
import { ago, api, type Dashboard } from './data';

const emojis = ['👍', '❤️', '🎉', '👏', '💡', '😊'];
const collections = { focused: 'Focused', requests: 'Requests', archived: 'Archived' };
type Collection = keyof typeof collections;
export type InboxTarget = { id: number } | { person: string; application?: number };
type Peer = { id: string; name: string; image: string | null; readThrough: number; typingUntil: string | null; online: boolean };
type Thread = {
  id: number; title: string; isGroup: boolean; members: Peer[]; requestStatus: 'pending' | 'accepted' | 'declined';
  requestSender: string | null; requestKind: 'connection' | 'inmail' | 'hiring'; archived: boolean; muted: boolean; connected: boolean;
};
type Entry = Thread & { preview: string; unread: number };
type Message = {
  id: number; sender: string; body: string; createdAt: string; editedAt: string | null; deleted: boolean; forwarded: boolean;
  file: { name: string; mime: string } | null; reactions: { emoji: string; member: string }[];
};
type Conversation = Thread & { messages: Message[]; canSend: boolean; firstSent: boolean };
const titleFor = (thread: Thread, me: string) => thread.title || thread.members.find((peer) => peer.id !== me)?.name || 'Conversation';

export function Messages({ dashboard, target, revision, select }: {
  dashboard: Dashboard; target: InboxTarget | null; revision: number; select: (id?: number) => void;
}) {
  const [view, setView] = useState<Collection>('focused');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [compose, setCompose] = useState(false);
  const [threadError, setThreadError] = useState('');
  const person = target && 'person' in target ? target.person : '';
  const application = target && 'application' in target ? target.application : undefined;
  const me = dashboard.me.id;
  const { snapshot, refresh } = useApiResource<Entry[]>(`inbox?view=${view}&q=${encodeURIComponent(query)}`, revision, true);
  const threads = snapshot && 'data' in snapshot ? snapshot.data : [];
  const current = target && 'id' in target ? target.id : person ? undefined : threads[0]?.id;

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

  return <>
    <header className="page-intro"><div><h1>Messages</h1><p>Chat with your network and review message requests.</p></div>
      <button className="button primary" onClick={() => setCompose(true)}><Plus size={17} /> New message</button></header>
    <div className="filter-tabs" aria-label="Inbox filters">{Object.entries(collections).map(([key,label]) =>
      <button key={key} aria-pressed={view === key} onClick={() => changeView(key as Collection)}>{label}</button>)}</div>
    <section className="card inbox inbox-workspace">
      <aside className="inbox-sidebar">
        <form className="inbox-search" onSubmit={(event) => { event.preventDefault(); setQuery(search.trim()); select(); }}>
          <input aria-label="Search messages" placeholder="Search messages" maxLength={120} value={search} onChange={(event) => setSearch(event.target.value)} />
          <button className="button secondary compact">Search</button>
          {query && <button type="button" className="icon-btn" aria-label="Clear message search" onClick={() => { setSearch(''); setQuery(''); }}><X size={17} /></button>}
        </form>
        {snapshot && 'error' in snapshot ? <p className="form-error" role="alert">{snapshot.error}</p> :
          <div className="inbox-list">{threads.map((thread) => {
            const peer = thread.members.find((item) => item.id !== me);
            return <button key={thread.id} aria-pressed={current === thread.id} onClick={() => { setThreadError(''); select(thread.id); }}>
              {thread.isGroup ? <span className="tile-icon"><Users size={18} /></span> : peer && <Avatar person={peer} size={40} />}
              <span className="inbox-list-copy"><strong>{titleFor(thread,me)}</strong><small>{thread.preview || 'New conversation'}</small></span>
              {thread.unread > 0 && <span className="inbox-unread" aria-label={`${thread.unread} unread`}>{thread.unread}</span>}
              {thread.muted && <BellOff size={14} aria-label="Muted" />}
            </button>;
          })}</div>}
        {snapshot && 'data' in snapshot && !threads.length && <p className="muted inbox-help">{query ? 'No messages match this search.' : 'No conversations here yet.'}</p>}
      </aside>
      {current ? <InboxThread key={current} id={current} dashboard={dashboard} revision={revision} search={query}
        onChanged={refresh} onArchive={(archived) => changeView(archived ? 'archived' : 'focused')}
        onRequest={() => { setView('focused'); select(current); }} />
        : person ? <div className="inbox-help">{threadError ? <p className="form-error" role="alert">{threadError}</p> :
          <p className="muted" role="status">Opening conversation…</p>}</div>
        : <Empty title="Choose a conversation"><MessageCircle size={20} /></Empty>}
    </section>
    {compose && <NewConversation dashboard={dashboard} close={() => setCompose(false)} open={(id) => {
      setCompose(false); setView('focused'); setSearch(''); setQuery(''); refresh(); select(id);
    }} />}
  </>;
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

function InboxThread({ id, dashboard, revision, search, onChanged, onArchive, onRequest }: {
  id: number; dashboard: Dashboard; revision: number; search: string; onChanged: () => void; onArchive: (archived: boolean) => void;
  onRequest: () => void;
}) {
  const me = dashboard.me;
  const mutation = useApiMutation();
  const [older, setOlder] = useState<Message[]>([]);
  const [loadedAll, setLoadedAll] = useState(false);
  const [fullSearch, setFullSearch] = useState('');
  const [menu, setMenu] = useState<{ message: Message; kind: 'edit' | 'report' | 'forward' }>();
  const [typingClock, setTypingClock] = useState(() => Date.now());
  const lastTyping = useRef(0);
  const lastRead = useRef(0);
  const bottom = useRef<HTMLDivElement>(null);
  const activeQuery = fullSearch === search ? '' : search;
  const endpoint = `inbox/threads/${id}`;
  const { snapshot, refresh } = useApiResource<Conversation>(`${endpoint}?q=${encodeURIComponent(activeQuery)}`,revision,true);
  const data = snapshot && 'data' in snapshot ? snapshot.data : undefined;
  const messages = data?.messages ?? [];
  const lastId = messages.at(-1)?.id;
  const all = activeQuery ? messages : [...older,...messages];

  useEffect(() => {
    const expiry = Math.max(0,...(data?.members ?? []).filter((peer) => peer.id !== me.id)
      .map((peer) => peer.typingUntil ? Date.parse(peer.typingUntil) : 0));
    if (expiry <= Date.now()) return;
    const timer = window.setTimeout(() => setTypingClock(Date.now()),expiry-Date.now()+50);
    return () => window.clearTimeout(timer);
  }, [data?.members, me.id]);
  useEffect(() => {
    if (!lastId || activeQuery) return;
    if (bottom.current?.parentElement) bottom.current.parentElement.scrollTop = bottom.current.parentElement.scrollHeight;
    const mark = () => {
      if (document.hidden || lastId <= lastRead.current) return;
      lastRead.current = lastId;
      void api(endpoint, { method: 'PATCH', body: JSON.stringify({ readThrough: lastId }) })
        .catch(() => { lastRead.current = 0; });
    };
    mark();
    document.addEventListener('visibilitychange',mark);
    return () => document.removeEventListener('visibilitychange',mark);
  }, [lastId, endpoint, activeQuery]);

  function typing() {
    const now = Date.now();
    if (now-lastTyping.current<3200 || data?.requestStatus !== 'accepted') return;
    lastTyping.current = now;
    void api(endpoint,{ method: 'PATCH', body: JSON.stringify({ typing: true }) }).catch(() => {});
  }

  async function settings(fields: { muted?: boolean; archived?: boolean; request?: string }) {
    if (await mutation.save(endpoint,fields,'PATCH')) {
      refresh(); onChanged();
      if (fields.archived !== undefined) onArchive(fields.archived);
      if (fields.request) onRequest();
    }
  }

  async function loadMore() {
    const first = all[0]?.id;
    if (!first) return;
    try {
      const previous = await api<Conversation>(`${endpoint}?before=${first}`);
      setOlder((value) => [...previous.messages,...value]);
      if (previous.messages.length<60) setLoadedAll(true);
    } catch {
      refresh();
    }
  }

  if (!snapshot) return <p className="muted inbox-help" role="status">Loading conversation…</p>;
  if (!data) return <p className="form-error inbox-help" role="alert">{'error' in snapshot && snapshot.error}</p>;
  const other = data.members.find((peer) => peer.id !== me.id);
  const typingNames = data.members.filter((peer) => peer.id !== me.id && peer.typingUntil && Date.parse(peer.typingUntil)>typingClock)
    .map((peer) => peer.name.split(' ')[0]);
  const pending = data.requestStatus === 'pending';
  return <div className="inbox-thread">
    <header className="thread-heading">
      {data.isGroup ? <span className="tile-icon"><Users size={19} /></span> : other && <Avatar person={other} size={38} />}
      <div className="thread-heading-name"><strong>{titleFor(data,me.id)}</strong>
        <small>{data.isGroup ? `${data.members.length} members` : other?.online ? 'Online' : 'Offline'}
          {data.requestKind !== 'connection' && ` · ${data.requestKind === 'inmail' ? 'InMail' : 'Hiring'}`}</small></div>
      <details className="post-menu thread-actions"><summary className="icon-btn" aria-label="Conversation settings"><Ellipsis size={20} /></summary>
        <div className="menu-panel">
          {data.isGroup && <p className="inbox-group-members">{data.members.map((member) => member.name).join(', ')}</p>}
          <button onClick={(event) => { event.currentTarget.closest('details')?.removeAttribute('open'); void settings({ muted: !data.muted }); }}><BellOff size={16} /> {data.muted ? 'Unmute' : 'Mute'} conversation</button>
          <button onClick={(event) => { event.currentTarget.closest('details')?.removeAttribute('open'); void settings({ archived: !data.archived }); }}><Archive size={16} /> {data.archived ? 'Move to Focused' : 'Archive'} conversation</button>
        </div></details>
    </header>
    {activeQuery && <div className="thread-context"><span>Matches for “{activeQuery}”</span><button className="text-link" onClick={() => setFullSearch(search)}>View full conversation</button></div>}
    <div className="thread-messages" aria-label="Conversation messages">
      {!activeQuery && messages.length===60 && !loadedAll && <button className="text-link" onClick={() => void loadMore()}>Load earlier messages</button>}
      {all.map((message) => <MessageItem key={message.id} message={message} mine={message.sender === me.id}
        data={data} me={me.id} open={(kind) => setMenu({ message,kind })} update={async (fields, method) => {
          if (await mutation.save(`inbox/messages/${message.id}`,fields,method)) { refresh(); onChanged(); }
        }} />)}
      {!all.length && <div className="thread-empty"><MessageCircle size={22} /><p>{activeQuery ? 'No matching messages in this conversation.' : 'Start the conversation with a message.'}</p></div>}
      <div ref={bottom} />
    </div>
    {mutation.error && <p className="form-error inbox-help" role="alert">{mutation.error}</p>}
    {!!typingNames.length && <span className="typing-message" role="status">{typingNames.join(', ')} {typingNames.length === 1 ? 'is' : 'are'} typing…</span>}
    {pending && (data.requestSender !== me.id ? <div className="thread-context"><span>Accept the request to reply.</span>
      <button className="button primary compact" onClick={() => void settings({ request: 'accepted' })} disabled={mutation.busy}>Accept request</button>
      <button className="button secondary compact" onClick={() => void settings({ request: 'declined' })} disabled={mutation.busy}>Decline</button>
    </div> : <p className="muted inbox-help">{data.firstSent ? 'Waiting for the recipient to accept your request.' : 'Introduce yourself with a text message.'}</p>)}
    {data.requestStatus==='declined' && <p className="muted inbox-help">This message request was declined.</p>}
    {!pending && data.requestStatus==='accepted' && !data.canSend && <p className="muted inbox-help">Reconnect to send another message.</p>}
    {data.canSend && <MessageComposer endpoint={endpoint} allowFiles={!pending} ai={me.aiAvailable} onTyping={typing}
      sent={() => { refresh(); onChanged(); }} />}
    {menu && <MessageDialog message={menu.message} kind={menu.kind} thread={id} me={me.id} close={() => setMenu(undefined)}
      changed={() => { setMenu(undefined); refresh(); onChanged(); }} />}
  </div>;
}

function MessageItem({ message, mine, data, me, open, update }: {
  message: Message; mine: boolean; data: Conversation; me: string; open: (kind: 'edit' | 'report' | 'forward') => void;
  update: (fields: object, method: 'PATCH' | 'DELETE') => Promise<void>;
}) {
  const [openActions, setOpenActions] = useState(false);
  const sender = data.members.find((item) => item.id === message.sender);
  const seen = data.members.filter((item) => item.id !== me && item.readThrough >= message.id).length;
  const myReaction = message.reactions.find((item) => item.member === me)?.emoji;
  const attachment = `/api/inbox/messages/${message.id}/file`;
  return <article className={`message inbox-message ${mine ? 'mine' : ''}`}>
    {!mine && data.isGroup && <small className="message-sender">{sender?.name || 'Former member'}</small>}
    {message.forwarded && !message.deleted && <small><CornerUpRight size={12} /> Forwarded</small>}
    {message.deleted ? <p className="muted">Message deleted</p> : <>
      {message.body && <p>{message.body}</p>}
      {message.file && (message.file.mime.startsWith('image/') ? <a href={attachment} target="_blank" rel="noreferrer"><img className="message-image" src={attachment} alt={message.file.name} /></a>
        : message.file.mime.startsWith('audio/') ? <audio controls preload="metadata" src={attachment} aria-label={message.file.name} />
        : <a className="message-document" href={attachment} download><FileText size={16} /> {message.file.name}</a>)}
    </>}
    <div className="message-meta"><small>{ago(message.createdAt)}{message.editedAt && !message.deleted && ' · Edited'}
      {mine && seen>0 && !message.deleted && (data.isGroup ? ` · Read by ${seen}` : ' · Read')}</small>
      {!message.deleted && <button className="icon-btn" aria-label="Message actions" aria-expanded={openActions}
        onClick={() => setOpenActions(!openActions)}><Ellipsis size={16} /></button>}
    </div>
    {!message.deleted && openActions && <div className="message-options">
      <div className="inbox-emojis" aria-label="React to message">{emojis.map((emoji) => <button key={emoji} aria-pressed={myReaction===emoji}
        aria-label={`React ${emoji}`} onClick={() => {
          setOpenActions(false);
          void update({ emoji: myReaction===emoji ? null : emoji },'PATCH');
        }}>{emoji}</button>)}</div>
      {mine && <button onClick={() => { setOpenActions(false); open('edit'); }}>Edit message</button>}
      {data.requestStatus==='accepted' && <button onClick={() => { setOpenActions(false); open('forward'); }}>Forward message</button>}
      {!mine && <button onClick={() => { setOpenActions(false); open('report'); }}>Report message</button>}
      {mine && <button onClick={() => {
        if (window.confirm('Delete this message for everyone in the conversation?')) {
          setOpenActions(false); void update({},'DELETE');
        }
      }}>Delete message</button>}
    </div>}
    {!message.deleted && !!message.reactions.length && <div className="message-reactions">{emojis.filter((emoji) => message.reactions.some((item) => item.emoji===emoji))
      .map((emoji) => <button key={emoji} aria-pressed={myReaction===emoji} aria-label={`React ${emoji}`}
        onClick={() => void update({ emoji: myReaction===emoji ? null : emoji },'PATCH')}>{emoji} {message.reactions.filter((item) => item.emoji===emoji).length}</button>)}</div>}
  </article>;
}

function MessageComposer({ endpoint, allowFiles, ai, onTyping, sent }: {
  endpoint: string; allowFiles: boolean; ai: boolean; onTyping: () => void; sent: () => void;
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
  const mutation = useApiMutation();

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (timer.current) clearTimeout(timer.current);
      stream.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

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
    if (await mutation.save(`${endpoint}/messages`,payload)) {
      setText(''); setFile(undefined); setError('');
      if (input.current) input.current.value = '';
      sent();
    }
  }

  return <>
    {ai && <div className="message-ai-tools"><InlineAiDraft task="message" label="Draft or polish message" context={() => text}
      apply={(value) => setText(value.replace(/\s*\r?\n\s*/g,' '))} /></div>}
    <form className="message-form enhanced-composer" onSubmit={send}>
      {file && <div className="message-file-chip"><span>{file.name}</span><button type="button" className="icon-btn" aria-label="Remove attachment"
        onClick={() => { choose(); if (input.current) input.current.value=''; }}><X size={16} /></button></div>}
      {(error || mutation.error) && <p className="form-error" role="alert">{error || mutation.error}</p>}
      <div className="message-write"><input aria-label="Message" placeholder="Write a message…" value={text} maxLength={3000}
        onChange={(event) => { setText(event.target.value); if (event.target.value.trim()) onTyping(); }} disabled={mutation.busy} />
        <button className="button primary" disabled={(!text.trim() && !file) || mutation.busy || recording}><Send size={17} /><span>Send</span></button></div>
      <div className="composer-tools">
        {allowFiles && <>
          <input ref={input} type="file" className="sr-only" aria-label="Message attachment" tabIndex={-1}
            accept="image/jpeg,image/png,image/webp,image/gif,application/pdf,audio/webm,audio/ogg,audio/mp4,audio/mpeg,audio/wav"
            onChange={(event) => choose(event.target.files?.[0])} />
          <button type="button" className="icon-btn" aria-label="Attach image, GIF, PDF or audio" disabled={recording || mutation.busy} onClick={() => input.current?.click()}><Paperclip size={19} /></button>
          <button type="button" className="icon-btn" aria-label={recording ? 'Stop recording' : 'Record voice note'} aria-pressed={recording}
            disabled={mutation.busy} onClick={() => void record()}>{recording ? <Square size={17} /> : <Mic size={19} />}</button>
          {recording && <span role="status">Recording · up to 1 minute</span>}
        </>}
        <details className="post-menu composer-emojis"><summary className="icon-btn" aria-label="Insert emoji"><Smile size={19} /></summary>
          <div className="menu-panel inbox-emojis">{emojis.map((emoji) => <button type="button" key={emoji}
            aria-label={`Insert ${emoji}`} onClick={(event) => {
              event.currentTarget.closest('details')?.removeAttribute('open');
              setText((value) => (value+emoji).slice(0,3000));
            }}>{emoji}</button>)}</div></details>
      </div>
    </form>
  </>;
}

function MessageDialog({ message, kind, thread, me, close, changed }: {
  message: Message; kind: 'edit' | 'report' | 'forward'; thread: number; me: string; close: () => void; changed: () => void;
}) {
  const mutation = useApiMutation();
  const { snapshot } = useApiResource<Entry[]>(kind==='forward' ? 'inbox?view=focused' : null);
  const choices = snapshot && 'data' in snapshot ? snapshot.data.filter((entry) => entry.id!==thread && entry.requestStatus==='accepted'
    && (entry.isGroup || entry.requestKind!=='connection' || entry.connected)) : [];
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
