'use client';

import { useState, type FormEvent } from 'react';
import { Clock3, Pencil, Trash2 } from 'lucide-react';
import { useApiMutation, useApiResource } from './api-resource';
import { Dialog } from './components';
import { localDateTime } from './feed-composer';

type ScheduledPost = { id: number; publishAt: string; body: string; audience: string; question: string | null; celebration: string | null; attachmentCount: number };

export function ScheduledFeed({ close, revision }: { close: () => void; revision?: number }) {
  const { snapshot, refresh } = useApiResource<ScheduledPost[]>('feed/scheduled', revision, true);
  const { save, error, busy } = useApiMutation();
  const [editing, setEditing] = useState<number>();
  const [localError, setLocalError] = useState('');

  async function reschedule(event: FormEvent<HTMLFormElement>, id: number) {
    event.preventDefault();
    const date = new Date(String(new FormData(event.currentTarget).get('publishAt') ?? ''));
    if (!Number.isFinite(date.getTime()) || date.getTime() <= Date.now()) { setLocalError('Choose a publish time in the future.'); return; }
    setLocalError('');
    if (await save(`feed/scheduled/${id}`, { publishAt: date.toISOString() }, 'PATCH')) { setEditing(undefined); refresh(); }
  }

  const posts = snapshot && 'data' in snapshot ? snapshot.data : [];
  return <Dialog title="Scheduled posts" close={close} error={localError || error}>
    {!snapshot && <p className="muted" role="status">Loading scheduled posts…</p>}
    {snapshot && 'error' in snapshot && <p role="alert">{snapshot.error} <button className="text-link" onClick={refresh}>Try again</button></p>}
    {snapshot && 'data' in snapshot && !posts.length && <p className="muted">You have no scheduled posts.</p>}
    <ul className="scheduled-list">{posts.map((post) => <li key={post.id}>
      <p className="scheduled-time"><Clock3 size={16} /><time dateTime={post.publishAt}>
        {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(post.publishAt))}
      </time> · {post.audience === 'connections' ? 'Connections only' : 'All members'}</p>
      <p className="body-copy">{post.body || post.question || post.celebration || (post.attachmentCount ? 'Post with attachments' : 'Scheduled post')}</p>
      {editing === post.id ? <form className="field-form" onSubmit={(event) => void reschedule(event, post.id)}>
        <label>New publish time <small>Your local time</small><input type="datetime-local" name="publishAt" step="1" required defaultValue={localDateTime(post.publishAt)} /></label>
        <div className="button-row"><button type="button" className="button secondary" onClick={() => { setEditing(undefined); setLocalError(''); }}>Cancel</button>
          <button className="button primary" disabled={busy}>Save time</button></div>
      </form> : <div className="button-row">
        <button className="button secondary compact" onClick={() => setEditing(post.id)}><Pencil size={16} /> Reschedule</button>
        <button className="button secondary compact" disabled={busy} onClick={async () => {
          if (window.confirm('Cancel this scheduled post?') && await save(`feed/scheduled/${post.id}`, {}, 'DELETE')) refresh();
        }}><Trash2 size={16} /> Cancel scheduled post</button>
      </div>}
    </li>)}</ul>
  </Dialog>;
}
