'use client';

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, ExternalLink, FileText, Image, Link2, MessageSquare, Mic } from 'lucide-react';
import { useApiMutation, useApiResource } from './api-resource';
import { Dialog } from './components';
import { localDateTime } from './feed-composer';

export type InboxDetail = 'pinned' | 'files' | 'links';
type DetailItem = {
  id: number; body: string; senderName: string; createdAt: string; links: string[];
  file: { name: string; mime: string; size: number } | null;
};
const sections = {
  pinned: { label: 'Pinned messages', limit: 3, empty: 'No pinned messages.' },
  files: { label: 'Media & files', limit: 4, empty: 'No shared media or files.' },
  links: { label: 'Links', limit: 3, empty: 'No shared links.' }
};
const views = Object.keys(sections) as InboxDetail[];
const timestamp = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const fileSize = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

export function attachmentSize(bytes?: number) {
  if (!bytes) return '';
  if (bytes >= 1024 * 1024) return `${fileSize.format(bytes / (1024 * 1024))} MB`;
  if (bytes >= 1024) return `${fileSize.format(bytes / 1024)} KB`;
  return `${bytes} B`;
}

function linkLabel(url: URL, caption: string) {
  if (url.origin === window.location.origin) {
    const destination = url.pathname === '/sign-in' ? url.searchParams.get('next') : url.pathname + url.search;
    if (destination?.startsWith('/feed?')) {
      const search = new URLSearchParams(destination.slice('/feed?'.length));
      if (search.has('post')) return 'Linkedup Pro post';
    }
  }
  if (caption && caption.length <= 75) return caption;
  try {
    const slug = decodeURIComponent(url.pathname.split('/').filter(Boolean).at(-1) ?? '')
      .replace(/[-_]+/g, ' ');
    if (slug.length >= 3 && slug.length <= 54 && /\p{L}/u.test(slug) && /\s/.test(slug) && !/[a-f\d]{8}/i.test(slug)) {
      return slug[0].toUpperCase() + slug.slice(1);
    }
  } catch { /* A malformed path can still be shown by domain. */ }
  return url.hostname.replace(/^www\./i, '');
}

function SharedAttachment({ id, file }: { id: number; file: NonNullable<DetailItem['file']> }) {
  const fileUrl = `/api/inbox/messages/${id}/file`;
  const photo = file.mime.startsWith('image/');
  const Icon = photo ? Image : file.mime.startsWith('audio/') ? Mic : FileText;
  const type = file.mime.split('/')[1]?.toUpperCase();
  const size = attachmentSize(file.size);
  return <a className="inbox-shared-item" href={fileUrl} target="_blank" rel="noreferrer" title={file.name}>
    <span className={`inbox-shared-icon ${photo ? 'is-photo' : ''}`}>
      <Icon size={23} aria-hidden="true" />
      {photo && <img src={fileUrl} alt="" loading="lazy" decoding="async" onError={(event) => { event.currentTarget.hidden = true; }} />}
    </span>
    <span className="inbox-shared-copy"><strong>{file.name}</strong><small>{[type, size].filter(Boolean).join(' · ')}</small></span>
  </a>;
}

function SharedSection({ endpoint, view, revision, jump }: {
  endpoint: string; view: InboxDetail; revision: number; jump: (id: number) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [cursors, setCursors] = useState<number[]>([]);
  const before = cursors.at(-1);
  const { snapshot } = useApiResource<{ items: DetailItem[]; next?: number }>(
    `${endpoint}/details?view=${view}${before ? `&before=${before}` : ''}`, revision);
  const data = snapshot && 'data' in snapshot ? snapshot.data : undefined;
  const next = data?.next;
  const { label, limit, empty } = sections[view];
  const items = expanded ? data?.items : data?.items.slice(0, limit);
  const more = Boolean(next || (data && data.items.length > limit));

  function toggleExpanded() {
    if (!expanded && data && data.items.length <= limit && next) {
      setCursors([next]);
    } else if (expanded) {
      setCursors([]);
    }
    setExpanded(!expanded);
  }

  return <>
    {(more || expanded) && <div className="inbox-shared-controls">
      <button type="button" className="text-link" aria-expanded={expanded}
        aria-label={`${expanded ? 'Show less' : 'Show more'} ${label.toLowerCase()}`} onClick={toggleExpanded}>
        {expanded ? 'Show less' : 'Show more'}
      </button>
    </div>}
    {!snapshot && <p className="muted" role="status">Loading…</p>}
    {snapshot && 'error' in snapshot && <p className="form-error" role="alert">{snapshot.error}</p>}
    {items && (items.length ? <ul className={`inbox-detail-list inbox-shared-${view}`}>{items.map((item) => {
      const caption = item.links.length === 1 ? item.body.split(/https?:\/\//i, 1)[0].trim().replace(/[:\s-]+$/, '') : '';
      const source = `${item.senderName} · ${timestamp.format(new Date(item.createdAt))}`;
      if (view === 'pinned') return <li className="inbox-shared-pin" key={item.id}>
        <strong title={source}>{item.body || item.file?.name || 'Attachment'}</strong>
        <button type="button" className="text-link" onClick={() => jump(item.id)}>Go to message <ArrowRight size={15} aria-hidden="true" /></button>
      </li>;
      if (view === 'files' && item.file) return <li className="inbox-shared-card" key={item.id}>
        <SharedAttachment id={item.id} file={item.file} />
        <button type="button" className="icon-btn inbox-shared-jump" title="Go to message"
          aria-label={`Go to message for ${item.file.name}`} onClick={() => jump(item.id)}><MessageSquare size={16} /></button>
      </li>;
      return item.links.map((link) => {
        const url = new URL(link);
        const title = linkLabel(url, caption);
        return <li className="inbox-shared-card" key={`${item.id}-${link}`}>
          <a className="inbox-shared-item" href={link} title={link} target="_blank" rel="noreferrer">
            <span className="inbox-shared-icon"><Link2 size={18} aria-hidden="true" /></span>
            <span className="inbox-shared-copy"><strong>{title}</strong>{title !== url.host && <small>{url.host}</small>}</span>
            <ExternalLink size={16} aria-hidden="true" />
          </a>
          <button type="button" className="icon-btn inbox-shared-jump" title="Go to message"
            aria-label={`Go to message for ${title}`} onClick={() => jump(item.id)}><MessageSquare size={16} /></button>
        </li>;
      });
    })}</ul> : <p className="muted">{empty}</p>)}
    {expanded && (cursors.length > 0 || next) && <div className="button-row inbox-detail-pagination">
      <button type="button" className="button secondary compact" disabled={!cursors.length} onClick={() => {
        setCursors((current) => current.slice(0, -1));
      }}>Previous</button>
      <button type="button" className="button secondary compact" disabled={!next} onClick={() => {
        if (next) setCursors((current) => [...current, next]);
      }}>Next</button>
    </div>}
  </>;
}

export function InboxDetails({ id, endpoint, initialSection, name, avatar, revision, close, jump }: {
  id: string; endpoint: string; initialSection?: InboxDetail; name: string; avatar: ReactNode;
  revision: number; close: () => void; jump: (id: number) => void;
}) {
  const back = useRef<HTMLButtonElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [activeView, setActiveView] = useState<InboxDetail>(initialSection ?? 'pinned');
  const heading = `${id}-heading`;
  useEffect(() => {
    if (initialSection) document.getElementById(`${id}-${initialSection}-tab`)?.focus({ preventScroll: true });
    else back.current?.focus({ preventScroll: true });
  }, [id, initialSection]);

  function choose(view: InboxDetail) {
    if (view === activeView) return;
    setActiveView(view);
    if (content.current) content.current.scrollTop = 0;
  }

  function moveTab(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let view: InboxDetail;
    switch (event.key) {
      case 'ArrowRight': view = views[(index + 1) % views.length]; break;
      case 'ArrowLeft': view = views[(index + views.length - 1) % views.length]; break;
      case 'Home': view = views[0]; break;
      case 'End': view = views[views.length - 1]; break;
      default: return;
    }
    event.preventDefault();
    choose(view);
    document.getElementById(`${id}-${view}-tab`)?.focus({ preventScroll: true });
  }

  return <section id={id} className="inbox-details-panel" aria-labelledby={heading} onKeyDown={(event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  }}>
    <header className="inbox-details-heading">
      <button ref={back} type="button" className="text-link" onClick={close}><ArrowLeft size={17} /> Back to chat</button>
    </header>
    <div ref={content} className="inbox-details-content">
      <h2 id={heading}>Shared in this chat</h2>
      <div className="inbox-details-identity">{avatar}<strong>{name}</strong></div>
      <div className="inbox-shared-tabs-bar">
        <div className="filter-tabs inbox-shared-tabs" role="tablist" aria-label="Shared in this chat">
          {views.map((view, index) => <button key={view} type="button" id={`${id}-${view}-tab`} role="tab"
            aria-selected={view === activeView} aria-controls={`${id}-${view}-panel`}
            tabIndex={view === activeView ? 0 : -1} onClick={() => choose(view)} onKeyDown={(event) => moveTab(event, index)}>
            {sections[view].label}
          </button>)}
        </div>
      </div>
      {views.map((view) => <div key={view} id={`${id}-${view}-panel`} className="inbox-shared-panel" role="tabpanel"
        aria-labelledby={`${id}-${view}-tab`} hidden={view !== activeView} tabIndex={0}>
        <SharedSection endpoint={endpoint} view={view} revision={revision} jump={jump} />
      </div>)}
    </div>
  </section>;
}

export function FollowUpReminder({ endpoint, followUpAt, close, changed }: {
  endpoint: string; followUpAt: string | null; close: () => void; changed: () => void;
}) {
  const mutation = useApiMutation();
  const [error, setError] = useState('');
  const [initial] = useState(() => {
    if (followUpAt) return localDateTime(followUpAt).slice(0,16);
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    return localDateTime(tomorrow.toISOString()).slice(0,16);
  });

  async function save(value: string | null) {
    setError('');
    if (await mutation.save(endpoint, { followUpAt: value }, 'PATCH')) changed();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const time = new Date(String(new FormData(event.currentTarget).get('followUpAt')));
    if (!Number.isFinite(time.getTime()) || time.getTime() <= Date.now()) {
      setError('Choose a reminder time in the future.');
      return;
    }
    void save(time.toISOString());
  }

  return <Dialog title={followUpAt ? 'Edit follow-up reminder' : 'Set a follow-up reminder'} close={close} error={error || mutation.error}>
    <form className="field-form" onSubmit={submit}>
      <p className="muted">You’ll get a private in-app notification at the time you choose.</p>
      <label>Reminder time <input name="followUpAt" type="datetime-local" defaultValue={initial} max="9999-12-31T23:59" required /></label>
      <div className="button-row">
        <button className="button primary" disabled={mutation.busy}>Save reminder</button>
        {followUpAt && <button className="button secondary" type="button" disabled={mutation.busy}
          onClick={() => void save(null)}>Remove reminder</button>}
      </div>
    </form>
  </Dialog>;
}
