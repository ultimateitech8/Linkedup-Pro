'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { BadgeCheck, Pencil, Plus, Trash2 } from 'lucide-react';
import { Dialog } from './components';
import { useApiMutation } from './api-resource';
import { type CaseStudy, type Provider } from './service-data';

export function CaseStudyCards({ items, memberId, edit, remove, busy }: {
  items: CaseStudy[]; memberId: string; edit?: (item: CaseStudy) => void; remove?: (item: CaseStudy) => void; busy?: boolean;
}) {
  if (!items.length) return <p className="muted">No case studies yet.</p>;
  return <div className="service-portfolio-grid">{items.map((item) => <article className="service-case-study" key={item.id}>
    <h3>{item.title}</h3>{item.offeringTitle && <small>{item.offeringTitle}</small>}
    <p className="service-copy">{item.summary}</p>
    {item.outcome && <div className="service-case-outcome"><strong>Outcome</strong><p className="service-copy">{item.outcome}</p></div>}
    {item.project && <div className="service-actions"><span className="status green"><BadgeCheck size={15} /> Verified LinkedUp project</span>
      <Link className="text-link" href={`/members/${encodeURIComponent(memberId)}#member-projects`}>{item.project.title}</Link></div>}
    {item.sampleUrl && <a className="text-link" href={item.sampleUrl} target="_blank" rel="noopener noreferrer">View work sample</a>}
    {(edit || remove) && <div className="service-actions">
      {edit && <button type="button" className="button secondary compact" onClick={() => edit(item)}><Pencil size={15} /> Edit</button>}
      {remove && <button type="button" className="icon-btn" disabled={busy} aria-label={`Remove ${item.title}`} onClick={() => remove(item)}><Trash2 size={16} /></button>}
    </div>}
  </article>)}</div>;
}

function CaseStudyForm({ item, provider, close, done }: { item?: CaseStudy; provider: Provider; close: () => void; done: () => void }) {
  const { save, busy, error } = useApiMutation();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const result = await save(item ? `services/portfolio/${item.id}` : 'services/portfolio', {
      title: fields.get('title'), summary: fields.get('summary'), outcome: fields.get('outcome'),
      sampleUrl: String(fields.get('sampleUrl') ?? '').trim() || null,
      offeringId: Number(fields.get('offeringId')) || null, projectId: Number(fields.get('projectId')) || null
    }, item ? 'PATCH' : 'POST');
    if (result) done();
  }

  return <Dialog title={item ? 'Edit case study' : 'Add case study'} error={error} close={() => { if (!busy) close(); }}>
    <form className="field-form" onSubmit={submit}>
      <label>Title<input name="title" defaultValue={item?.title} required maxLength={120} autoFocus /></label>
      <label>Project and your contribution<textarea name="summary" defaultValue={item?.summary} required maxLength={1800} rows={4} /></label>
      <label>Outcome <small>Optional</small><textarea name="outcome" defaultValue={item?.outcome} maxLength={800} rows={3} /></label>
      <label>Work sample link <small>Optional</small><input type="url" name="sampleUrl" placeholder="https://" maxLength={2048} defaultValue={item?.sampleUrl ?? ''} /></label>
      <label>Related service<select name="offeringId" defaultValue={item?.offeringId ?? ''}><option value="">All services</option>
        {provider.offerings.map(({ id,title,active }) => <option key={id} value={id}>{title}{active ? '' : ' (hidden)'}</option>)}</select></label>
      <label>LinkedUp verified project <small>Optional</small><select name="projectId" defaultValue={item?.project?.id ?? ''}>
        <option value="">No linked project</option>{provider.projects?.map(({ id,title }) => <option key={id} value={id}>{title}</option>)}
      </select></label>
      <div className="dialog-footer"><button className="button secondary" type="button" disabled={busy} onClick={close}>Cancel</button>
        <button className="button primary" type="submit" disabled={busy}>Save case study</button></div>
    </form>
  </Dialog>;
}

export function ManageServicePortfolio({ provider, refresh }: { provider: Provider; refresh: () => void }) {
  const [editor, setEditor] = useState<{ item?: CaseStudy } | null>(null);
  const { save, busy, error } = useApiMutation();
  async function remove(item: CaseStudy) {
    if (!window.confirm(`Remove “${item.title}” from your service page?`)) return;
    if (await save(`services/portfolio/${item.id}`, {}, 'DELETE')) refresh();
  }

  return <section className="card content-card service-detail-card">
    <div className="section-heading"><h2>Portfolio and case studies</h2>
      <button type="button" className="button secondary compact" onClick={() => setEditor({})}><Plus size={16} /> Add case study</button></div>
    {error && <p className="form-error" role="alert">{error}</p>}
    <CaseStudyCards items={provider.portfolio} memberId={provider.memberId} edit={(item) => setEditor({ item })} remove={remove} busy={busy} />
    {editor && <CaseStudyForm item={editor.item} provider={provider} close={() => setEditor(null)} done={() => { setEditor(null); refresh(); }} />}
  </section>;
}
