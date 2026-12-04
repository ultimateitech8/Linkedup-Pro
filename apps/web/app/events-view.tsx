'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, Bell, Bookmark, CalendarDays, Check, Clock3, Download, ImagePlus, Link2, LogOut, Mail, MapPin, MessageCircle, Monitor, Plus, Search, Send, Share2, Sparkles, UsersRound, Video } from 'lucide-react';
import { Avatar, Dialog, Empty, FeedPost } from './components';
import { api, type Action, type Dashboard, type Person, type Post } from './data';
import { EventAttendees, EventManagement, EventOverview, eventDate, type EventAttendee, type EventProgram } from './event-program';
import { ReportAction } from './platform-report';
import { FilterTabs } from './views';

type EventFormat = 'online' | 'in-person';
type EventInfo = {
  id: number; title: string; description: string; category: string; format: EventFormat;
  startsAt: string; endsAt: string; venue: string | null;
  host: Pick<Person, 'id' | 'name' | 'image' | 'headline'>;
  isHost: boolean; ended: boolean; cancelled: boolean; live: boolean;
  registration: 'none' | 'invited' | 'registered' | 'declined'; checkedInAt: string | null; registeredCount: number; hasCover: boolean;
  saved: boolean;
};
type EventDetail = EventProgram & {
  event: EventInfo & { canEdit: boolean; canStartLive: boolean; canEndLive: boolean };
  meetingUrl: string | null; canCheckIn: boolean;
  analytics: { invitedCount: number; registeredCount: number; checkedInCount: number } | null;
  attendees: EventAttendee[];
  posts: Post[];
  canSetReminder: boolean; reminderMinutes: number | null;
  hidden: { id: number; topic: string; body: string; author: string }[];
};
type Modal = 'create' | 'edit' | 'discussion';
const directoryLinks = { Upcoming: '/events', 'My events': '/events?tab=mine', Invitations: '/events?tab=invitations', Saved: '/events?tab=saved' };
const directoryTabs = Object.keys(directoryLinks);
const directoryByParam = new Map([['mine', 'My events'], ['invitations', 'Invitations'], ['saved', 'Saved']]);

function localInput(value?: string) {
  if (!value) return '';
  const time = new Date(value);
  return new Date(time.getTime() - time.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function EventDate({ event }: { event: EventInfo }) {
  const date = new Date(event.startsAt);
  return <div className={`event-date ${event.format}`} aria-hidden="true">
    <span>{new Intl.DateTimeFormat(undefined, { month: 'short' }).format(date)}</span><strong>{date.getDate()}</strong>
  </div>;
}

function EventStatus({ event }: { event: EventInfo }) {
  if (event.cancelled) return <span className="status">Cancelled</span>;
  if (event.live) return <span className="status event-live">Live now</span>;
  if (event.ended) return <span className="status">Ended</span>;
  if (event.isHost) return <span className="status violet">Hosting</span>;
  if (event.registration === 'registered') return <span className="status green">Registered</span>;
  if (event.registration === 'invited') return <span className="status violet">Invited</span>;
  return null;
}

function EventFormatLabel({ event }: { event: EventInfo }) {
  return event.format === 'online' ? <span><Video size={16} /> Online</span> : <span><MapPin size={16} /> {event.venue}</span>;
}

function LeaveEventButton({ event, leave, busy, compact }: {
  event: EventInfo; leave: (event: EventInfo) => void; busy: boolean; compact?: boolean;
}) {
  if (event.isHost || event.cancelled || event.ended || event.registration !== 'registered') return null;
  return <button type="button" className={`button secondary event-leave-button${compact ? ' compact' : ''}`} disabled={busy}
    aria-label={`Leave event ${event.title}`} onClick={() => leave(event)}><LogOut size={16} /> Leave event</button>;
}

type EventCardProps = {
  event: EventInfo; open: (id: number) => void; share: (event: EventInfo) => void;
  leave: (event: EventInfo) => void; busy: boolean;
};

function EventCard({ event, open, share, leave, busy }: EventCardProps) {
  return <article className="card event-card">
    {event.hasCover && <button type="button" className="event-card-cover" onClick={() => open(event.id)} aria-label={`View ${event.title}`}>
      <img src={`/api/events/${event.id}/cover`} alt="" loading="lazy" />
    </button>}
    <div className="event-card-heading"><EventDate event={event} />
      <div><span className="status violet">{event.category}</span>
        <h2><button className="group-title-link" onClick={() => open(event.id)}>{event.title}</button></h2></div>
      <EventStatus event={event} />
    </div>
    <p className="event-card-description">{event.description}</p>
    <div className="event-card-meta"><span><Clock3 size={16} />{eventDate(event.startsAt)}</span><EventFormatLabel event={event} /></div>
    <div className="event-card-footer"><span className="event-host"><Avatar person={event.host} size={28} />{event.host.name}</span>
      <div className="event-card-footer-actions"><button type="button" className="icon-btn event-share-trigger" aria-label={`Share ${event.title}`}
        title="Share event" onClick={() => share(event)}><Share2 size={18} /></button>
        <button className="button secondary compact" onClick={() => open(event.id)}>View event<span className="sr-only"> {event.title}</span></button>
        <LeaveEventButton event={event} leave={leave} busy={busy} compact /></div>
    </div>
  </article>;
}

function FeaturedEvent({ event, open, share, register, leave, busy }: EventCardProps & { register: (event: EventInfo) => void }) {
  const joined = event.isHost || event.registration === 'registered';
  return <article className="card event-featured-card">
    <button type="button" className={`event-featured-media${event.hasCover ? '' : ' empty'}`} onClick={() => open(event.id)} aria-label={`View ${event.title}`}>
      {event.hasCover ? <img src={`/api/events/${event.id}/cover`} alt="" /> : <><CalendarDays size={38} /><span>{event.category}</span></>}
      <span className="event-featured-label"><Sparkles size={14} /> Featured event</span>
    </button>
    <div className="event-featured-content"><div className="event-featured-title"><EventDate event={event} /><div>
      <span className="status violet">{event.category}</span><h2><button onClick={() => open(event.id)}>{event.title}</button></h2>
    </div></div>
      <div className="event-card-meta event-featured-meta"><span><Clock3 size={16} />{eventDate(event.startsAt)}</span><EventFormatLabel event={event} /></div>
      <p>{event.description}</p>
      <div className="event-featured-host"><Avatar person={event.host} size={32} /><span>Hosted by <strong>{event.host.name}</strong></span></div>
      <div className="event-featured-bottom"><span><UsersRound size={17} /> {event.registeredCount} registered</span><div>
        <button type="button" className="icon-btn event-share-trigger" title="Share event" aria-label={`Share ${event.title}`} onClick={() => share(event)}><Share2 size={18} /></button>
        <button type="button" className="button secondary" onClick={() => open(event.id)}>View event</button>
        {!joined && !event.cancelled && !event.ended && <button type="button" className="button primary" disabled={busy} onClick={() => register(event)}>
          {event.registration === 'invited' ? 'Accept invitation' : 'Register'}</button>}
        <LeaveEventButton event={event} leave={leave} busy={busy} />
      </div></div>
    </div>
  </article>;
}

function EventsSidebar({ events, open }: { events: EventInfo[]; open: (id: number) => void }) {
  const upcoming = [...events].filter((event) => !event.cancelled && !event.ended)
    .sort((left,right) => +new Date(left.startsAt) - +new Date(right.startsAt));
  const focus = upcoming[0] ? new Date(upcoming[0].startsAt) : new Date();
  const year = focus.getFullYear();
  const month = focus.getMonth();
  const firstDay = new Date(year,month,1).getDay();
  const days = new Date(year,month + 1,0).getDate();
  const marked = new Set(upcoming.filter((event) => { const date = new Date(event.startsAt); return date.getFullYear() === year && date.getMonth() === month; })
    .map((event) => new Date(event.startsAt).getDate()));
  const schedule = upcoming.filter((event) => event.isHost || event.registration === 'registered').slice(0,3);
  const recommended = upcoming.filter((event) => !event.isHost && event.registration !== 'registered').slice(0,3);
  return <aside className="events-discovery-aside" aria-label="Event discovery">
    <section className="card events-schedule-card"><div className="events-aside-title"><CalendarDays size={19} /><h2>Your schedule</h2></div>
      <div className="events-mini-calendar"><div className="events-calendar-month">{new Intl.DateTimeFormat(undefined,{ month:'long',year:'numeric' }).format(focus)}</div>
        <div className="events-calendar-week">{['S','M','T','W','T','F','S'].map((day,index) => <span key={`${day}-${index}`}>{day}</span>)}</div>
        <div className="events-calendar-days">{Array.from({ length:firstDay },(_,index) => <span key={`blank-${index}`} />)}
          {Array.from({ length:days },(_,index) => <span className={marked.has(index + 1) ? 'marked' : ''} key={index + 1}>{index + 1}</span>)}</div>
      </div>
      <div className="events-aside-list">{schedule.length ? schedule.map((event) => <button type="button" key={event.id} onClick={() => open(event.id)}>
        <span className={`events-aside-accent ${event.format}`} /><span><strong>{event.title}</strong><small>{eventDate(event.startsAt)}</small></span></button>) :
        <p className="events-aside-empty">Events you register for will appear here.</p>}</div>
    </section>
    <section className="card events-recommended-card"><div className="events-aside-title"><Sparkles size={19} /><h2>Recommended for you</h2></div>
      <div className="events-recommendations">{recommended.length ? recommended.map((event) => <button type="button" key={event.id} onClick={() => open(event.id)}>
        <span className="events-recommendation-mark">{event.format === 'online' ? <Monitor size={18} /> : <MapPin size={18} />}</span>
        <span><strong>{event.title}</strong><small>{event.format === 'online' ? 'Online' : event.venue || 'In person'} · {event.registeredCount} registered</small></span>
      </button>) : <p className="events-aside-empty">New recommendations will appear as events are published.</p>}</div>
    </section>
  </aside>;
}

export function EventsView({ id: eventId, dashboard, action, showPerson, showReport }: {
  id?: number; dashboard: Dashboard; action: Action; showPerson: (id: string) => void; showReport: (id: number) => void;
}) {
  const [events, setEvents] = useState<EventInfo[] | null>(null);
  const id = eventId ?? null;
  const router = useRouter();
  const params = useSearchParams();
  const [detail, setDetail] = useState<EventDetail | null>(null);
  const directory = directoryByParam.get(params.get('tab') ?? '') ?? 'Upcoming';
  const savedDirectory = directory === 'Saved' && id === null;
  const [savedEvents, setSavedEvents] = useState<EventInfo[] | null>(null);
  const [tab, setTab] = useState('Overview');
  const [query, setQuery] = useState('');
  const [formatFilter, setFormatFilter] = useState('all');
  const [timeFilter,setTimeFilter] = useState<'all'|'week'>('all');
  const [modal, setModal] = useState<Modal | null>(null);
  const [formFormat, setFormFormat] = useState<EventFormat>('online');
  const [coverPreview,setCoverPreview] = useState('');
  const [error, setError] = useState('');
  const [dialogError, setDialogError] = useState('');
  const [shareEvent,setShareEvent] = useState<EventInfo | null>(null);
  const [shareQuery,setShareQuery] = useState('');
  const [shareBusy,setShareBusy] = useState('');
  const [shareCopied,setShareCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const eventNotice = dashboard.notifications.find((notice) => notice.category === 'Events')?.id;

  const load = useCallback(async (eventId: number | null, signal?: AbortSignal) => {
    try {
      const [list, data, saved] = await Promise.all([
        api<EventInfo[]>('events', { signal }),
        eventId ? api<EventDetail>(`events/${eventId}`, { signal }) : null,
        savedDirectory ? api<EventInfo[]>('events?view=saved', { signal }) : null
      ]);
      if (signal?.aborted) return;
      setEvents(list);
      setDetail(data);
      setSavedEvents(saved);
      setError('');
    } catch (failure) {
      if (!signal?.aborted) setError((failure as Error).message);
    }
  }, [savedDirectory]);
  useEffect(() => {
    setTab('Overview');
    setModal(null);
    setShareEvent(null);
  }, [id]);
  useEffect(() => {
    const controller = new AbortController();
    void load(id, controller.signal);
    const timer = window.setInterval(() => { if (!document.hidden) void load(id, controller.signal); }, 45_000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [id, load, eventNotice]);

  const event = detail?.event.id === id ? detail.event : null;
  const queryText = query.trim().toLowerCase();
  const shown = (savedDirectory ? savedEvents : events)?.filter((item) => {
    if (directory === 'Upcoming' && (item.cancelled || item.ended)) return false;
    if (directory === 'My events' && !item.isHost && item.registration !== 'registered') return false;
    if (directory === 'Invitations' && (item.registration !== 'invited' || item.cancelled || item.ended)) return false;
    if (formatFilter !== 'all' && item.format !== formatFilter) return false;
    if (timeFilter === 'week') { const starts = new Date(item.startsAt).getTime(); const now = Date.now(); if (starts < now || starts > now + 7 * 86_400_000) return false; }
    return !queryText || `${item.title} ${item.category} ${item.venue ?? 'online'} ${item.host.name}`.toLowerCase().includes(queryText);
  });

  function open(next: number | null) {
    router.push(next ? `/events/${next}` : '/events');
  }

  function show(next: Modal | null) {
    setDialogError('');
    setFormFormat(next === 'edit' && event ? event.format : 'online');
    setCoverPreview(next === 'edit' && event?.hasCover ? `/api/events/${event.id}/cover` : '');
    setModal(next);
  }

  function previewCover(file?: File) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setCoverPreview(typeof reader.result === 'string' ? reader.result : '');
    reader.readAsDataURL(file);
  }

  const refreshAfter: Action = async (path, data, notice, method) => {
    const ok = await action(path, data, notice, method);
    if (ok && window.location.pathname === (id ? `/events/${id}` : '/events')) await load(id);
    return ok;
  };

  async function run(path: string, fields: object, notice: string) {
    setBusy(true);
    try { return await refreshAfter(path, fields, notice); }
    finally { setBusy(false); }
  }

  function leave(selected: EventInfo) {
    if (busy || !window.confirm(`Leave “${selected.title}”? This will cancel your registration.`)) return;
    void run(`events/${selected.id}/registration`, { action: 'withdraw' }, 'You left the event');
  }

  async function save(eventForm: FormEvent<HTMLFormElement>) {
    eventForm.preventDefault();
    if (!modal || busy) return;
    setBusy(true);
    setDialogError('');
    try {
      const form = new FormData(eventForm.currentTarget);
      const fields = Object.fromEntries(form);
      if (modal !== 'discussion') {
        fields.startsAt = new Date(String(fields.startsAt)).toISOString();
        fields.endsAt = new Date(String(fields.endsAt)).toISOString();
        form.set('startsAt',String(fields.startsAt));
        form.set('endsAt',String(fields.endsAt));
      }
      const path = modal === 'create' ? 'events' : modal === 'edit' ? `events/${id}` : `events/${id}/posts`;
      const response = await api<{ id?: number }>(path, { method: modal === 'edit' ? 'PATCH' : 'POST',
        body: modal === 'discussion' ? JSON.stringify(fields) : form });
      setModal(null);
      if (modal === 'create' && response.id) open(response.id);
      else await load(id);
    } catch (failure) {
      setDialogError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function openShare(selected:EventInfo) {
    setDialogError(''); setShareEvent(selected); setShareQuery(''); setShareBusy(''); setShareCopied(false);
  }

  function eventUrl() {
    return new URL(`/events/${shareEvent?.id ?? ''}`,window.location.origin).href;
  }

  async function copyEventLink() {
    try { await navigator.clipboard.writeText(eventUrl()); setShareCopied(true); }
    catch { setDialogError('Copy the event link from your browser address bar.'); }
  }

  async function shareInMessage(person:Person) {
    if (!shareEvent || shareBusy) return;
    setShareBusy(person.id);
    try {
      const sent = await action(`messages/${encodeURIComponent(person.id)}`,
        { body:`You may be interested in ${shareEvent.title}:\n${eventUrl()}` },`Event sent to ${person.name}`);
      if (sent) setShareEvent(null);
    } finally { setShareBusy(''); }
  }

  function shareExternally(destination:'linkedin'|'whatsapp'|'facebook'|'x'|'email') {
    if (!shareEvent) return;
    const url = eventUrl();
    const text = `Join ${shareEvent.title} on LinkedUp`;
    const links = {
      linkedin:`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`,
      whatsapp:`https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}`,
      facebook:`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`,
      x:`https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`,
      email:`mailto:?subject=${encodeURIComponent(shareEvent.title)}&body=${encodeURIComponent(`${text}\n\n${url}`)}`
    };
    if (destination === 'email') window.location.href=links.email;
    else window.open(links[destination],'_blank','noopener,noreferrer');
  }

  let content;
  if (error) {
    content = <section className="card content-card"><p className="form-error" role="alert">{error}</p><div className="button-row">
      <button className="button secondary" onClick={() => void load(id)}>Try again</button>
      {id && <button className="button secondary" onClick={() => open(null)}><ArrowLeft size={17} /> Back to events</button>}</div></section>;
  } else if (id && event && detail) {
    const registered = event.registration === 'registered';
    const participant = registered || event.isHost;
    const available = !event.cancelled && !event.ended;
    const tabs = event.isHost ? ['Overview', 'Discussions', 'Attendees', 'Manage'] : ['Overview', 'Discussions', 'Attendees'];
    const currentTab = tabs.includes(tab) ? tab : 'Overview';
    const registration = (decision: string, notice: string) => run(`events/${id}/registration`, { action: decision }, notice);
    const host = (decision: string, notice: string) => run(`events/${id}/host`, { action: decision }, notice);
    content = <>
      <button className="text-link group-back" onClick={() => open(null)}><ArrowLeft size={17} /> Back to events</button>
      <section className="card event-detail">
        {event.hasCover && <img className="event-detail-cover" src={`/api/events/${event.id}/cover`} alt="" />}
        <div className="event-detail-heading"><EventDate event={event} /><div>
          <div className="event-tags"><span className="status violet">{event.category}</span><EventStatus event={event} /></div>
          <h1>{event.title}</h1>
        </div></div>
        <div className="event-card-meta event-detail-meta"><span><Clock3 size={17} />{eventDate(event.startsAt)} – {eventDate(event.endsAt)}</span>
          <EventFormatLabel event={event} /><span><UsersRound size={17} />{event.registeredCount} registered</span></div>
        <p className="body-copy event-detail-description">{event.description}</p>
        <div className="event-host"><Avatar person={event.host} size={34} /><div><strong>{event.host.name}</strong><small>Host</small></div></div>
        <div className="event-actions">
          {available && !event.isHost && !registered && <button className="button primary" disabled={busy}
            onClick={() => void registration('register', 'Registration confirmed')}>{event.registration === 'invited' ? 'Accept invitation' : 'Register'}</button>}
          {available && event.registration === 'invited' && <button className="button secondary" disabled={busy}
            onClick={() => void registration('decline', 'Invitation declined')}>Decline invitation</button>}
          <LeaveEventButton event={event} leave={leave} busy={busy} />
          {available && detail.meetingUrl && <a className="button primary" href={detail.meetingUrl} target="_blank" rel="noreferrer"
            onClick={() => { if (detail.canCheckIn && !event.checkedInAt) void registration('check-in', 'Checked in'); }}>
            <Video size={18} /> {event.live ? 'Join live session' : 'Open meeting link'}</a>}
          {available && event.format === 'in-person' && detail.canCheckIn && !event.checkedInAt &&
            <button className="button primary" disabled={busy} onClick={() => void registration('check-in', 'Checked in')}><Check size={17} /> Check in</button>}
          {event.checkedInAt && <span className="status green"><Check size={15} /> Checked in</span>}
          {available && <a className="button secondary" href={`/api/events/${id}/calendar`} download><Download size={17} /> Add to calendar</a>}
          <button type="button" className={`button secondary${event.saved ? ' event-save-active' : ''}`} disabled={busy}
            onClick={() => void run(`events/${id}/save`, { saved: !event.saved }, event.saved ? 'Event removed from saved' : 'Event saved')}>
            <Bookmark size={17} fill={event.saved ? 'currentColor' : 'none'} /> {event.saved ? 'Unsave event' : 'Save event'}</button>
          <button className="button secondary" onClick={() => openShare(event)}><Share2 size={17} /> Share event</button>
          {!event.isHost && <ReportAction label="Report event" path={`reports/event/${event.id}`} />}
        </div>
        {detail.canSetReminder && <label className="event-reminder"><Bell size={17} /><span>Remind me</span>
          <select value={detail.reminderMinutes ?? ''} disabled={busy} onChange={(change) => {
            const minutes = change.target.value ? Number(change.target.value) : null;
            void run(`events/${id}/reminder`, { minutes }, minutes ? 'Event reminder updated' : 'Event reminder turned off');
          }}><option value="">Off</option><option value="15">15 minutes before</option><option value="60">1 hour before</option>
            <option value="1440">1 day before</option></select></label>}
        {registered && available && event.format === 'online' && !detail.meetingUrl && !event.checkedInAt &&
          <p className="field-hint event-share-notice">The meeting link opens 15 minutes before the scheduled start, or when the host goes live.</p>}
      </section>
      {participant && <FilterTabs values={tabs} current={currentTab} change={setTab} />}
      {(!participant || currentTab === 'Overview') && <EventOverview key={id} detail={detail} registered={registered} action={refreshAfter} />}
      {participant && <>
        {currentTab === 'Discussions' && <>
          <div className="section-heading group-section-heading"><h2>Discussions</h2>
            {!event.cancelled && <button className="button primary compact" onClick={() => show('discussion')}><Plus size={17} /> Start a discussion</button>}</div>
          {detail.posts.length ? <div className="post-stack">{detail.posts.map((post) => <FeedPost key={post.id}
            post={post} dashboard={dashboard} action={refreshAfter} showPerson={showPerson} showReport={showReport}
            hideDiscussion={event.isHost ? (postId) => { if (!busy) void run(`events/${id}/posts/${postId}`, { action: 'hide' }, 'Discussion hidden'); } : undefined} />)}</div> :
            <Empty title="No discussions yet" />}
        </>}
        {currentTab === 'Attendees' && <EventAttendees key={id} people={detail.attendees} viewer={dashboard.me.id} isHost={event.isHost}
          showPerson={showPerson} action={refreshAfter} />}
        {currentTab === 'Manage' && event.isHost && detail.analytics && <div className="column-stack">
          <section className="card content-card"><h2>Event activity</h2><dl className="event-metrics">
            <div><dt>Registered</dt><dd>{detail.analytics.registeredCount}</dd></div>
            <div><dt>Invitations pending</dt><dd>{detail.analytics.invitedCount}</dd></div>
            <div><dt>Checked in</dt><dd>{detail.analytics.checkedInCount}</dd></div>
          </dl></section>
          {(available || event.canEndLive) && <section className="card content-card"><h2>Host controls</h2>
            {event.format === 'online' && available && !event.canStartLive && !event.canEndLive &&
              <p className="muted">You can start a live session within 30 minutes of the scheduled start.</p>}
            <div className="button-row">
              {event.canEdit && <button className="button secondary" onClick={() => show('edit')}>Edit event</button>}
              {event.canStartLive && <button className="button primary" disabled={busy} onClick={() => void host('start-live', 'Event is live')}>Go live</button>}
              {event.canEndLive && <button className="button secondary" disabled={busy} onClick={() => void host('end-live', 'Live session ended')}>End live session</button>}
              {available && <button className="text-link" disabled={busy} onClick={() => {
                if (window.confirm(`Cancel ${event.title} and notify attendees?`)) void host('cancel', 'Event cancelled');
              }}>Cancel event</button>}
            </div>
          </section>}
          <EventManagement key={id} detail={detail} available={available} action={refreshAfter} refresh={() => load(id)} />
          <section className="card content-card"><h2>Hidden discussions</h2>
            {detail.hidden.length ? detail.hidden.map((post) => <div className="group-hidden-row" key={post.id}><div>
              <h3>{post.topic}</h3><p className="muted">{post.author}</p><p className="review-excerpt">{post.body}</p></div>
              <button className="button secondary compact" disabled={busy} onClick={() => void run(
                `events/${id}/posts/${post.id}`, { action: 'restore' }, 'Discussion restored'
              )}>Restore</button></div>) : <p className="muted">No hidden discussions.</p>}
          </section>
        </div>}
      </>}
    </>;
  } else if (id || !events || (savedDirectory && !savedEvents)) {
    content = <p className="muted" role="status">Loading events…</p>;
  } else {
    const ordered = savedDirectory ? shown ?? [] : [...(shown ?? [])].sort((left,right) => +new Date(left.startsAt) - +new Date(right.startsAt));
    const featured = directory === 'Saved' ? undefined : ordered[0];
    const remaining = featured ? ordered.slice(1) : ordered;
    const register = (selected:EventInfo) => { void run(`events/${selected.id}/registration`, { action:'register' },
      selected.registration === 'invited' ? 'Invitation accepted' : 'Registration confirmed'); };
    content = <div className="events-directory-page">
      <div className="page-intro events-page-intro"><div><h1>Events</h1><p>Discover professional events and communities.</p></div>
        <button className="button primary" onClick={() => show('create')}><Plus size={18} /> Create event</button></div>
      <div className="events-directory-layout"><main className="events-directory-main">
        <FilterTabs values={directoryTabs} current={directory} change={(next) => router.push(directoryLinks[next as keyof typeof directoryLinks], { scroll: false })} />
        <div className="event-discovery-tools"><label className="group-search"><Search size={18} /><span className="sr-only">Search events</span><input
          placeholder="Search events" value={query} onChange={(change) => setQuery(change.target.value)} /></label>
          <div className="event-filter-chips" aria-label="Filter events">
            <button type="button" className={formatFilter === 'all' ? 'active' : ''} onClick={() => setFormatFilter('all')}>All formats</button>
            <button type="button" className={formatFilter === 'online' ? 'active' : ''} onClick={() => setFormatFilter('online')}><Monitor size={15} /> Online</button>
            <button type="button" className={formatFilter === 'in-person' ? 'active' : ''} onClick={() => setFormatFilter('in-person')}><MapPin size={15} /> In person</button>
            <button type="button" className={timeFilter === 'week' ? 'active' : ''} onClick={() => setTimeFilter(timeFilter === 'week' ? 'all' : 'week')}><CalendarDays size={15} /> This week</button>
          </div></div>
        {featured && <FeaturedEvent event={featured} open={open} share={openShare} register={register} leave={leave} busy={busy} />}
        {remaining.length > 0 && <><div className="events-list-heading"><h2>{directory === 'Upcoming' ? 'Upcoming events' : directory === 'Saved' ? 'Saved events' : directory}</h2>
          <span>{remaining.length} event{remaining.length === 1 ? '' : 's'}</span></div>
          <div className="event-grid">{remaining.map((item) => <EventCard key={item.id} event={item} open={open} share={openShare} leave={leave} busy={busy} />)}</div></>}
        {!ordered.length &&
          <Empty title={queryText ? 'No matching events' : directory === 'Invitations' ? 'No event invitations' :
            directory === 'My events' ? 'No events on your list' : directory === 'Saved' ? 'No saved events' : 'No upcoming events'} />}
      </main><EventsSidebar events={events} open={open} /></div>
    </div>;
  }

  const editing = modal === 'edit' ? event : null;
  const modalTitle = modal === 'create' ? 'Create an event' : modal === 'edit' ? 'Edit event' : 'Start a discussion';
  const shareLookup = shareQuery.trim().toLowerCase();
  const shareContacts = dashboard.people.filter((person) => person.connection === 'connected' &&
    (!shareLookup || `${person.name} ${person.headline} ${person.location}`.toLowerCase().includes(shareLookup)));
  return <>{content}{modal && <Dialog title={modalTitle} close={() => show(null)} error={dialogError}><form className="field-form" onSubmit={save}>
    {modal === 'discussion' ? <>
      <label>Topic<input autoFocus name="topic" required maxLength={140} /></label>
      <label>Post<textarea name="body" rows={5} required maxLength={3000} /></label>
    </> : <>
      <div className={`event-cover-editor${coverPreview ? ' selected' : ''}`}
        style={coverPreview ? { backgroundImage:`url(${coverPreview})` } : undefined}>
        <label title={coverPreview ? 'Change event cover' : 'Add event cover'}><ImagePlus size={19} />
          <span>{coverPreview ? 'Change cover' : 'Add cover image'}</span>
          <input type="file" name="coverImage" accept="image/jpeg,image/png,image/webp"
            onChange={(change) => previewCover(change.target.files?.[0])} />
        </label>
      </div>
      <p className="field-hint event-cover-hint">JPG, PNG or WebP · up to 5 MB</p>
      <label>Event title<input autoFocus name="title" defaultValue={editing?.title} required maxLength={100} /></label>
      <label>Description<textarea name="description" defaultValue={editing?.description} rows={3} required maxLength={3000} /></label>
      <div className="event-form-grid">
        <label>Event type<select name="category" defaultValue={editing?.category ?? 'Meetup'}><option>Meetup</option><option>Webinar</option><option>Conference</option></select></label>
        <label>Format<select name="format" value={formFormat} onChange={(change) => setFormFormat(change.target.value as EventFormat)}>
          <option value="online">Online</option><option value="in-person">In person</option></select></label>
      </div>
      <div className="event-form-grid">
        <label>Starts<input type="datetime-local" name="startsAt" defaultValue={localInput(editing?.startsAt)} required /></label>
        <label>Ends<input type="datetime-local" name="endsAt" defaultValue={localInput(editing?.endsAt)} required /></label>
      </div>
      <p className="field-hint">Times are in {Intl.DateTimeFormat().resolvedOptions().timeZone}.</p>
      {formFormat === 'online' ? <label>Meeting or livestream link<input type="url" name="meetingUrl"
        defaultValue={editing?.format === 'online' ? detail?.meetingUrl ?? undefined : undefined} placeholder="https://…" required maxLength={2048} /></label> :
        <label>Venue or address<input name="venue" defaultValue={editing?.venue ?? undefined} required maxLength={220} /></label>}
    </>}
    <div className="dialog-footer"><button type="button" className="button secondary" onClick={() => show(null)}>Cancel</button>
      <button className="button primary" disabled={busy}>{modal === 'discussion' ? 'Publish discussion' : modal === 'edit' ? 'Save changes' : 'Publish event'}</button></div>
  </form></Dialog>}{shareEvent && <Dialog title="Share event" close={() => setShareEvent(null)} error={dialogError} className="event-share-dialog">
    <div className="event-share-panel">
      <div className="event-share-summary">{shareEvent.hasCover ? <img src={`/api/events/${shareEvent.id}/cover`} alt="" /> : <EventDate event={shareEvent} />}
        <span><strong>{shareEvent.title}</strong><small>{eventDate(shareEvent.startsAt)}</small></span></div>
      <div className="event-share-message">
        <h3>Send in a message</h3>
        <label className="post-share-search"><Search size={16} /><span className="sr-only">Search contacts</span>
          <input autoFocus value={shareQuery} onChange={(change) => setShareQuery(change.target.value)} placeholder="Search your contacts" maxLength={120} /></label>
        <div className="post-share-contacts">{shareContacts.map((person) => <button type="button" key={person.id} disabled={Boolean(shareBusy)}
          onClick={() => void shareInMessage(person)}><Avatar person={person} size={38} /><span><strong>{person.name}</strong>
            <small>{person.headline || 'LinkedUp contact'}</small></span><Send size={17} /></button>)}
          {!shareContacts.length && <p className="muted">No matching contacts.</p>}</div>
      </div>
      <div className="event-share-destinations">
        <button type="button" className="post-copy-link" onClick={() => void copyEventLink()}><span className="post-share-app-icon copy"><Link2 size={19} /></span>
          <span><strong>Copy link</strong><small>{shareCopied ? 'Copied' : 'Copy event URL'}</small></span></button>
        <div className="event-share-apps"><strong>Share using</strong>
          <div className="post-share-apps" aria-label="Share using another app">
            <button type="button" className="post-share-app linkedin" onClick={() => shareExternally('linkedin')}><span className="event-linkedin-mark">in</span><span>LinkedIn</span></button>
            <button type="button" className="post-share-app whatsapp" onClick={() => shareExternally('whatsapp')}><span className="post-share-app-icon"><MessageCircle size={19} /></span><span>WhatsApp</span></button>
            <button type="button" className="post-share-app facebook" onClick={() => shareExternally('facebook')}><span className="post-share-app-icon brand-letter">f</span><span>Facebook</span></button>
            <button type="button" className="post-share-app x-app" onClick={() => shareExternally('x')}><span className="post-share-app-icon brand-letter">X</span><span>X</span></button>
            <button type="button" className="post-share-app email" onClick={() => shareExternally('email')}><span className="post-share-app-icon"><Mail size={18} /></span><span>Email</span></button>
          </div>
        </div>
      </div>
    </div>
  </Dialog>}</>;
}
