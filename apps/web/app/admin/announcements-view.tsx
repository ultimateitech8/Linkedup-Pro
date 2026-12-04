'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useApiMutation, useApiResource } from '../api-resource';
import { Dialog } from '../components';
import { day } from '../data';

type Announcement = { id:number;title:string;body:string;author:string | null;createdAt:string;publishedAt:string | null;archivedAt:string | null };

export function AnnouncementsView() {
  const { snapshot,refresh } = useApiResource<Announcement[]>('admin/announcements');
  const [editor,setEditor] = useState<{ draft?:Announcement }>();
  const [change,setChange] = useState<{ announcement:Announcement; action:'publish'|'archive' }>();
  if (!snapshot) return <p className="muted" role="status">Loading announcements…</p>;
  if ('error' in snapshot) return <p className="form-error" role="alert">{snapshot.error}</p>;
  return <section className="card content-card">
    <div className="section-heading"><h2>Platform announcements</h2>
      <button type="button" className="button primary compact" onClick={() => setEditor({})}><Plus size={16} /> New announcement</button></div>
    {snapshot.data.length===0 && <p className="muted">No announcements yet.</p>}
    {snapshot.data.map((item) => <article className="admin-row" key={item.id}><header>
      <div><h3>{item.title}</h3><small>{item.author ?? 'Former staff member'} · {day(item.publishedAt ?? item.createdAt)}</small></div>
      <span className="status violet">{item.archivedAt ? 'Archived' : item.publishedAt ? 'Published' : 'Draft'}</span>
    </header><p>{item.body}</p>
    {!item.archivedAt && <div className="button-row">
      {!item.publishedAt && <><button type="button" className="button secondary compact" onClick={() => setEditor({ draft:item })}>Edit draft</button>
        <button type="button" className="button primary compact" onClick={() => setChange({ announcement:item,action:'publish' })}>Publish</button></>}
      <button type="button" className="button secondary compact" onClick={() => setChange({ announcement:item,action:'archive' })}>Archive</button>
    </div>}</article>)}
    {editor && <AnnouncementEditor draft={editor.draft} close={() => setEditor(undefined)} refresh={refresh} />}
    {change && <AnnouncementDecision {...change} close={() => setChange(undefined)} refresh={refresh} />}
  </section>;
}

function AnnouncementEditor({ draft,close,refresh }: { draft?:Announcement;close:()=>void;refresh:()=>void }) {
  const mutation = useApiMutation();
  return <Dialog title={draft ? 'Edit announcement draft' : 'New announcement'} close={close} error={mutation.error}>
    <form className="field-form" onSubmit={async (event) => {
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      const payload = { title:values.get('title'),body:values.get('body') };
      const saved = await mutation.save(draft ? 'admin/announcements/'+draft.id+'/draft' : 'admin/announcements',payload,draft ? 'PATCH' : 'POST');
      if (saved) { refresh();close(); }
    }}>
      <label>Title<input name="title" defaultValue={draft?.title} required minLength={3} maxLength={120} /></label>
      <label>Message<textarea name="body" defaultValue={draft?.body} rows={5} required minLength={3} maxLength={2000} /></label>
      <div className="dialog-footer"><button type="button" className="button secondary" onClick={close}>Cancel</button>
        <button className="button primary" disabled={mutation.busy}>Save draft</button></div>
    </form>
  </Dialog>;
}

function AnnouncementDecision({ announcement,action,close,refresh }: { announcement:Announcement;action:'publish'|'archive';close:()=>void;refresh:()=>void }) {
  const mutation = useApiMutation();
  const label = action==='publish' ? 'Publish announcement' : 'Archive announcement';
  return <Dialog title={label} close={close} error={mutation.error}>
    <p><strong>{announcement.title}</strong></p>
    <p>{action==='publish' ? 'This announcement will appear in the home feed for signed-in members.' : 'Archive this announcement and remove it from member feeds.'}</p>
    <div className="dialog-footer"><button type="button" className="button secondary" onClick={close}>Cancel</button>
      <button type="button" className="button primary" disabled={mutation.busy} onClick={async () => {
        if (await mutation.save('admin/announcements/'+announcement.id,{ action },'PATCH')) { refresh();close(); }
      }}>{label}</button></div>
  </Dialog>;
}
