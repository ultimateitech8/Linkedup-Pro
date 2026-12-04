'use client';

import Link from 'next/link';
import { useState, type FormEvent, type ReactNode } from 'react';
import { CalendarDays, Check, ChevronRight, Globe2, MapPin, Megaphone, MessageCircle, Mic, Pencil, Plus, Search, Send, Star, Trash2, UserRoundPlus } from 'lucide-react';
import { Avatar, Dialog } from './components';
import { api, type Action, type Person } from './data';

type Speaker = { id: number; name: string; headline: string; bio: string };
type AgendaItem = { id: number; title: string; description: string; startsAt: string; endsAt: string; speakerId: number | null; speakerName: string | null };
type Feedback = { rating: number; comment: string };
type Invitee = Pick<Person, 'id' | 'name' | 'image' | 'headline'>;

export type EventProgram = {
  event: { id: number; format: 'online' | 'in-person'; venue: string | null; startsAt: string; endsAt: string; cancelled: boolean; ended: boolean };
  speakers: Speaker[];
  agenda: AgendaItem[];
  announcements: { id: number; body: string; createdAt: string }[];
  similar: { id: number; title: string; category: string; startsAt: string }[];
  feedback: Feedback | null;
  feedbackResponses: (Feedback & { updatedAt: string })[];
  invitees: Invitee[];
  inviteGroups: { id: number; name: string }[];
  inviteCompanies: { id: number; name: string }[];
};

export type EventAttendee = Invitee & { connection: Person['connection']; checkedInAt: string | null };

export function eventDate(value: string, timeZone?: string) {
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short', timeZone
  }).format(new Date(value));
}

function EventSection({ title, icon, control, children }: { title: string; icon: ReactNode; control?: ReactNode; children: ReactNode }) {
  return <section className="card content-card event-section">
    <div className="event-section-heading"><div><span className="event-section-icon">{icon}</span><h2>{title}</h2></div>{control}</div>
    {children}
  </section>;
}

function FeedbackForm({ id, feedback, action }: { id: number; feedback: Feedback | null; action: Action }) {
  const [pending, setPending] = useState(false);
  const [rating, setRating] = useState(feedback?.rating ?? 0);
  const [comment, setComment] = useState(feedback?.comment ?? '');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || rating < 1) return;
    setPending(true);
    try { await action(`events/${id}/feedback`, { rating, comment }, 'Feedback saved'); }
    finally { setPending(false); }
  }

  return <EventSection title="Event feedback" icon={<Star size={18} />}>
    <p className="muted">The host can read your feedback. Your name is hidden.</p>
    <form className="field-form" onSubmit={submit}>
      <fieldset className="event-rating"><legend>How was the event?</legend>
        <div>{[1, 2, 3, 4, 5].map((value) => <label key={value} className={rating >= value ? 'selected' : ''}>
          <input className="sr-only" type="radio" name="rating" checked={rating === value} onChange={() => setRating(value)} required />
          <Star size={20} /><span className="sr-only">{value} out of 5</span>
        </label>)}</div>
      </fieldset>
      <label>Comment <small>Optional</small><textarea rows={3} maxLength={1000} value={comment} onChange={(event) => setComment(event.target.value)} /></label>
      <div className="button-row"><button type="submit" className="button primary compact" disabled={pending || rating < 1}>
        {feedback ? 'Update feedback' : 'Submit feedback'}</button></div>
    </form>
  </EventSection>;
}

export function EventOverview({ detail, registered, action }: { detail: EventProgram; registered: boolean; action: Action }) {
  const [timeZone, setTimeZone] = useState('');
  const [showUpdates, setShowUpdates] = useState(false);
  const { event, announcements, speakers, agenda, similar } = detail;
  const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zones = [...new Set(['UTC', ...(Intl.supportedValuesOf?.('timeZone') ?? ['Asia/Kolkata', 'Europe/London', 'America/New_York', 'America/Los_Angeles'])])]
    .filter((zone) => zone !== localZone);
  const format = (value: string) => eventDate(value, timeZone || undefined);
  return <div className="event-overview-layout">
    <div className="column-stack">
      {announcements.length > 0 && <EventSection title="Organizer updates" icon={<Megaphone size={18} />}>
        <ul className="event-section-list">{(showUpdates ? announcements : announcements.slice(0, 3)).map((update) => <li key={update.id}>
          <time dateTime={update.createdAt}>{eventDate(update.createdAt)}</time><p>{update.body}</p>
        </li>)}</ul>
        {announcements.length > 3 && <button type="button" className="text-link event-more-updates" onClick={() => setShowUpdates(!showUpdates)}>
          {showUpdates ? 'Show fewer updates' : 'Show all updates'}</button>}
      </EventSection>}
      {registered && event.ended && !event.cancelled && <FeedbackForm id={event.id} feedback={detail.feedback} action={action} />}
      <EventSection title="Agenda" icon={<CalendarDays size={18} />}>
        {agenda.length ? <ol className="event-section-list event-agenda-list">{agenda.map((item) => <li key={item.id}>
          <span className="event-time-range"><time dateTime={item.startsAt}>{format(item.startsAt)}</time> – <time dateTime={item.endsAt}>{format(item.endsAt)}</time></span>
          <h3>{item.title}</h3>{item.speakerName && <small>{item.speakerName}</small>}
          {item.description && <p>{item.description}</p>}
        </li>)}</ol> : <p className="muted">The host hasn’t published an agenda yet.</p>}
      </EventSection>
      <EventSection title="Speakers" icon={<Mic size={18} />}>
        {speakers.length ? <ul className="event-speaker-grid">{speakers.map((person) => <li key={person.id}>
          <Avatar person={{ name: person.name, image: null }} size={38} />
          <div><h3>{person.name}</h3>{person.headline && <small>{person.headline}</small>}{person.bio && <p>{person.bio}</p>}</div>
        </li>)}</ul> : <p className="muted">The host hasn’t added speakers yet.</p>}
      </EventSection>
    </div>
    <aside className="column-stack" aria-label="Event logistics and discovery">
      <EventSection title="Time and location" icon={<Globe2 size={18} />}>
        <label className="event-zone">Display time zone<select value={timeZone} onChange={(change) => setTimeZone(change.target.value)}>
          <option value="">Local time ({localZone.replaceAll('_', ' ')})</option>
          {zones.map((zone) => <option key={zone} value={zone}>{zone.replaceAll('_', ' ').replaceAll('/', ' / ')}</option>)}
        </select></label>
        <dl className="event-logistics"><div><dt>Starts</dt><dd><time dateTime={event.startsAt}>{format(event.startsAt)}</time></dd></div>
          <div><dt>Ends</dt><dd><time dateTime={event.endsAt}>{format(event.endsAt)}</time></dd></div>
          <div><dt>{event.venue ? 'Venue' : 'Format'}</dt><dd>{event.venue ?? 'Online'}</dd></div></dl>
        {event.venue && <a className="button secondary compact" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.venue)}`} target="_blank" rel="noreferrer">
          <MapPin size={16} /> Open in Google Maps</a>}
      </EventSection>
      {similar.length > 0 && <EventSection title="Similar events" icon={<CalendarDays size={18} />}>
        <ul className="event-section-list event-related-list">{similar.map((item) => <li key={item.id}>
          <Link href={`/events/${item.id}`}><div><small>{item.category}</small><strong>{item.title}</strong>
            <time dateTime={item.startsAt}>{eventDate(item.startsAt)}</time></div><ChevronRight size={17} /></Link>
        </li>)}</ul>
      </EventSection>}
    </aside>
  </div>;
}

export function EventAttendees({ people, viewer, isHost, showPerson, action }: {
  people: EventAttendee[]; viewer: string; isHost: boolean; showPerson: (id: string) => void; action: Action;
}) {
  const [query, setQuery] = useState('');
  const [pending, setPending] = useState('');
  const search = query.trim().toLowerCase();
  const shown = people.filter((person) => `${person.name} ${person.headline}`.toLowerCase().includes(search));

  async function connect(person: EventAttendee) {
    setPending(person.id);
    try { await action(`connections/${encodeURIComponent(person.id)}`, { action: person.connection === 'received' ? 'accept' : 'request' },
      person.connection === 'received' ? 'Connection accepted' : 'Connection request sent'); }
    finally { setPending(''); }
  }

  return <EventSection title="Attendees" icon={<UserRoundPlus size={18} />}>
    {people.length > 0 && <label className="group-invite-search"><Search size={17} /><span className="sr-only">Search attendees</span>
      <input type="search" placeholder="Search attendees" value={query} onChange={(event) => setQuery(event.target.value)} /></label>}
    {shown.length ? shown.map((person) => <div className="group-person-row event-attendee-row" key={person.id}>
      <div className="group-person-summary"><button type="button" aria-label={`View ${person.name}`} onClick={() => showPerson(person.id)}><Avatar person={person} size={38} /></button>
        <div><button type="button" className="group-title-link" onClick={() => showPerson(person.id)}><strong>{person.name}</strong></button><small>{person.headline}</small></div></div>
      {isHost && person.checkedInAt && <span className="status green">Checked in</span>}
      {person.id !== viewer && (person.connection === 'connected'
        ? <Link className="button secondary compact" href={`/messages?person=${encodeURIComponent(person.id)}`}><MessageCircle size={16} /> Message</Link>
        : person.connection === 'sent' ? <span className="status violet">Request sent</span>
          : <button type="button" className="button secondary compact" disabled={Boolean(pending)} onClick={() => void connect(person)}>
            <UserRoundPlus size={16} /> {person.connection === 'received' ? 'Accept' : 'Connect'}</button>)}
    </div>) : <p className="muted">{people.length ? 'No attendees match your search.' : 'No registrations yet.'}</p>}
  </EventSection>;
}

const inviteTabs = ['Connections', 'Group members', 'Company followers'] as const;
type InviteTab = typeof inviteTabs[number];

function InviteDialog({ detail, close, refresh }: { detail: EventProgram; close: () => void; refresh: () => Promise<void> }) {
  const [tab, setTab] = useState<InviteTab>('Connections');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [audience, setAudience] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(0);
  const audienceOptions = tab === 'Group members' ? detail.inviteGroups : detail.inviteCompanies;
  const isConnections = tab === 'Connections';
  const lookup = query.trim().toLowerCase();
  const matches = detail.invitees.filter((person) => `${person.name} ${person.headline}`.toLowerCase().includes(lookup));
  const selectedPeople = detail.invitees.filter((person) => selected.includes(person.id));

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || (isConnections ? !selectedPeople.length : !audience)) return;
    setPending(true);
    setError('');
    setSent(0);
    try {
      const body = isConnections ? { memberIds: selectedPeople.map(({ id }) => id) } :
        tab === 'Group members' ? { groupId: Number(audience) } : { companyId: Number(audience) };
      const result = await api<{ sent: number }>(`events/${detail.event.id}/invites`, { method: 'POST', body: JSON.stringify(body) });
      setSelected([]);
      setAudience('');
      setSent(result.sent);
      await refresh();
    } catch (failure) { setError((failure as Error).message); }
    finally { setPending(false); }
  }

  function toggle(id: string) {
    setSelected((previous) => previous.includes(id) ? previous.filter((value) => value !== id) : previous.length < 50 ? [...previous, id] : previous);
  }

  return <Dialog title="Invite people" close={() => { if (!pending) close(); }} error={error} className="group-invite-dialog">
    <form className="group-invite-connections" onSubmit={send}>
      <div className="event-filter-chips" role="group" aria-label="Invitation audience">{inviteTabs.map((option) => <button type="button" key={option}
        className={tab === option ? 'active' : ''} aria-pressed={tab === option} disabled={pending} onClick={() => { setTab(option); setAudience(''); setError(''); setSent(0); }}>
        {option}</button>)}</div>
      {isConnections ? <>
        <label className="group-invite-search"><Search size={17} /><span className="sr-only">Search connections</span>
          <input type="search" placeholder="Search connections" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        {selectedPeople.length > 0 && <div className="group-invite-chips">{selectedPeople.map((person) => <span key={person.id}>
          <span>{person.name}</span><button type="button" disabled={pending} aria-label={`Remove ${person.name}`} onClick={() => toggle(person.id)}>×</button>
        </span>)}</div>}
        <fieldset className="group-invite-picker" disabled={pending}><legend className="sr-only">Eligible connections</legend>
          {matches.map((person) => <label key={person.id}><input type="checkbox" checked={selected.includes(person.id)}
            disabled={selectedPeople.length >= 50 && !selected.includes(person.id)} onChange={() => toggle(person.id)} />
            <Avatar person={person} size={35} /><span><strong>{person.name}</strong><small>{person.headline}</small></span></label>)}
          {!matches.length && <p className="group-invite-empty">{lookup ? 'No eligible connections match your search.' : 'No eligible connections are available.'}</p>}
        </fieldset>
      </> : audienceOptions.length ? <label className="event-zone">{tab === 'Group members' ? 'Choose a group you manage' : 'Choose a company you manage'}
        <select value={audience} onChange={(event) => setAudience(event.target.value)} disabled={pending} required>
          <option value="">Select an audience</option>{audienceOptions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select><small>Eligible {tab.toLowerCase()} will get a LinkedUp notification.</small>
      </label> : <p className="group-invite-empty">{tab === 'Group members' ? 'No managed groups are available.' : 'No managed companies are available.'}</p>}
      {sent > 0 && <p className="event-invite-success" role="status"><Check size={16} /> {sent} {sent === 1 ? 'invitation' : 'invitations'} sent.</p>}
      <div className="dialog-footer"><button type="button" className="button secondary" disabled={pending} onClick={close}>Close</button>
        <button type="submit" className="button primary" disabled={pending || (isConnections ? !selectedPeople.length : !audience)}>
          <Send size={16} /> {pending ? 'Sending…' : isConnections && selectedPeople.length ? `Send ${selectedPeople.length} ${selectedPeople.length === 1 ? 'invite' : 'invites'}` : 'Send invitations'}
        </button></div>
    </form>
  </Dialog>;
}

type Editor = { kind: 'speaker'; item?: Speaker } | { kind: 'agenda'; item?: AgendaItem } | { kind: 'announcement' };

function localDateTime(value: string) {
  const time = new Date(value);
  return new Date(+time - time.getTimezoneOffset() * 60_000).toISOString().slice(0, -1);
}

function ProgramEditor({ editor, detail, close, refresh }: { editor: Editor; detail: EventProgram; close: () => void; refresh: () => Promise<void> }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const { event } = detail;
  const item = 'item' in editor ? editor.item : undefined;
  const base = editor.kind === 'speaker' ? 'speakers' : editor.kind === 'agenda' ? 'agenda' : 'announcements';
  const title = editor.kind === 'announcement' ? 'Post an organizer update' :
    `${item ? 'Edit' : 'Add'} ${editor.kind === 'agenda' ? 'agenda item' : 'speaker'}`;

  async function submit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    if (pending) return;
    setError('');
    setPending(true);
    try {
      const fields = Object.fromEntries(new FormData(formEvent.currentTarget));
      if (editor.kind === 'agenda') {
        fields.startsAt = new Date(String(fields.startsAt)).toISOString();
        fields.endsAt = new Date(String(fields.endsAt)).toISOString();
        if (!fields.speakerId) delete fields.speakerId;
      }
      await api(`events/${event.id}/${base}${item ? `/${item.id}` : ''}`, { method: item ? 'PATCH' : 'POST', body: JSON.stringify(fields) });
      await refresh();
      close();
    } catch (failure) { setError((failure as Error).message); }
    finally { setPending(false); }
  }

  const defaultEnd = new Date(Math.min(+new Date(event.endsAt), +new Date(event.startsAt) + 30 * 60_000)).toISOString();
  return <Dialog title={title} close={() => { if (!pending) close(); }} error={error}>
    <form className="field-form" onSubmit={submit}>
      {editor.kind === 'speaker' && <>
        <label>Name<input name="name" defaultValue={editor.item?.name} required maxLength={100} /></label>
        <label>Headline <small>Optional</small><input name="headline" defaultValue={editor.item?.headline} maxLength={160} /></label>
        <label>Bio <small>Optional</small><textarea name="bio" defaultValue={editor.item?.bio} maxLength={1000} rows={4} /></label>
      </>}
      {editor.kind === 'agenda' && <>
        <label>Session title<input name="title" defaultValue={editor.item?.title} required maxLength={140} /></label>
        <div className="event-form-grid"><label>Starts<input type="datetime-local" name="startsAt" step="any" required
          defaultValue={localDateTime(editor.item?.startsAt ?? event.startsAt)} min={localDateTime(event.startsAt)} max={localDateTime(event.endsAt)} /></label>
          <label>Ends<input type="datetime-local" name="endsAt" step="any" required
            defaultValue={localDateTime(editor.item?.endsAt ?? defaultEnd)} min={localDateTime(event.startsAt)} max={localDateTime(event.endsAt)} /></label></div>
        <p className="field-hint">Times are in {Intl.DateTimeFormat().resolvedOptions().timeZone}.</p>
        <label>Speaker <small>Optional</small><select name="speakerId" defaultValue={editor.item?.speakerId ?? ''}>
          <option value="">No speaker</option>{detail.speakers.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select></label>
        <label>Description <small>Optional</small><textarea name="description" defaultValue={editor.item?.description} maxLength={1000} rows={3} /></label>
      </>}
      {editor.kind === 'announcement' && <>
        <p className="field-hint">This update appears on the event page. Registered and invited members receive a notification.</p>
        <label>Update<textarea name="body" rows={5} required maxLength={2000} /></label>
      </>}
      <div className="dialog-footer"><button type="button" className="button secondary" onClick={close} disabled={pending}>Cancel</button>
        <button type="submit" className="button primary" disabled={pending}>{editor.kind === 'announcement' ? 'Post update' : 'Save'}</button></div>
    </form>
  </Dialog>;
}

export function EventManagement({ detail, action, refresh, available }: { detail: EventProgram; action: Action; refresh: () => Promise<void>; available: boolean }) {
  const [editor, setEditor] = useState<Editor | null>(null);
  const [inviting, setInviting] = useState(false);
  const [removing, setRemoving] = useState(false);
  const { event } = detail;

  async function remove(kind: 'speaker' | 'agenda item', id: number, name: string) {
    if (removing || !window.confirm(`Remove “${name}” from this event?`)) return;
    setRemoving(true);
    try { await action(`events/${event.id}/${kind === 'speaker' ? 'speakers' : 'agenda'}/${id}`, undefined, `${kind === 'speaker' ? 'Speaker' : 'Agenda item'} removed`, 'DELETE'); }
    finally { setRemoving(false); }
  }

  return <>
    {!event.cancelled && <>
      <EventSection title="Speakers" icon={<Mic size={18} />} control={<button type="button" className="button secondary compact" onClick={() => setEditor({ kind: 'speaker' })}>
        <Plus size={16} /> Add speaker</button>}>
        {detail.speakers.length ? <ul className="event-section-list">{detail.speakers.map((item) => <li className="event-manage-row" key={item.id}>
          <div><h3>{item.name}</h3>{item.headline && <small>{item.headline}</small>}</div>
          <div className="event-row-actions"><button type="button" className="icon-btn" aria-label={`Edit ${item.name}`} onClick={() => setEditor({ kind: 'speaker', item })}><Pencil size={16} /></button>
            <button type="button" className="icon-btn" disabled={removing} aria-label={`Remove ${item.name}`} onClick={() => void remove('speaker', item.id, item.name)}><Trash2 size={16} /></button></div>
        </li>)}</ul> : <p className="muted">No speakers added.</p>}
      </EventSection>
      <EventSection title="Agenda" icon={<CalendarDays size={18} />} control={<button type="button" className="button secondary compact" onClick={() => setEditor({ kind: 'agenda' })}>
        <Plus size={16} /> Add session</button>}>
        {detail.agenda.length ? <ul className="event-section-list">{detail.agenda.map((item) => <li className="event-manage-row" key={item.id}>
          <div><h3>{item.title}</h3><time dateTime={item.startsAt}>{eventDate(item.startsAt)}</time></div>
          <div className="event-row-actions"><button type="button" className="icon-btn" aria-label={`Edit ${item.title}`} onClick={() => setEditor({ kind: 'agenda', item })}><Pencil size={16} /></button>
            <button type="button" className="icon-btn" disabled={removing} aria-label={`Remove ${item.title}`} onClick={() => void remove('agenda item', item.id, item.title)}><Trash2 size={16} /></button></div>
        </li>)}</ul> : <p className="muted">No sessions added.</p>}
      </EventSection>
      <EventSection title="Organizer updates" icon={<Megaphone size={18} />} control={<button type="button" className="button secondary compact" onClick={() => setEditor({ kind: 'announcement' })}>
        <Plus size={16} /> Post update</button>}>
        {detail.announcements[0] ? <ul className="event-section-list"><li><time dateTime={detail.announcements[0].createdAt}>{eventDate(detail.announcements[0].createdAt)}</time>
          <p>{detail.announcements[0].body}</p></li></ul> : <p className="muted">No updates posted.</p>}
      </EventSection>
    </>}
    {available && <EventSection title="Invitations" icon={<Send size={18} />} control={<button type="button" className="button secondary compact" onClick={() => setInviting(true)}>
      <Plus size={16} /> Invite people</button>}>
      <p className="muted">Invite connections or reach eligible members of a group or company page you manage.</p>
    </EventSection>}
    {event.ended && !event.cancelled && <EventSection title="Attendee feedback" icon={<Star size={18} />}>
      {detail.feedbackResponses.length ? <ul className="event-section-list">{detail.feedbackResponses.map((item, index) => <li key={`${item.updatedAt}-${index}`}>
        <span className="event-feedback-score"><Star size={15} fill="currentColor" /> {item.rating} / 5</span>
        {item.comment && <p>{item.comment}</p>}
      </li>)}</ul> : <p className="muted">No feedback received yet.</p>}
    </EventSection>}
    {editor && <ProgramEditor editor={editor} detail={detail} close={() => setEditor(null)} refresh={refresh} />}
    {inviting && <InviteDialog detail={detail} close={() => setInviting(false)} refresh={refresh} />}
  </>;
}
