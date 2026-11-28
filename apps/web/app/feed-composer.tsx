'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  AtSign, BriefcaseBusiness, ChartNoAxesColumn, Clock3, Ellipsis, FileText, ImagePlus, Link2,
  PartyPopper, Play, Sparkles, UsersRound, X
} from 'lucide-react';
import { AiDraftPanel } from './ai-draft';
import { useApiResource } from './api-resource';
import { Avatar, Dialog } from './components';
import type { Action, Dashboard } from './data';

type ContentType = 'text' | 'photos' | 'document' | 'video' | 'poll' | 'job' | 'celebration';
type Attachment = { id: number; file: File };

export function localDateTime(value: string) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
}

function ComposerOption({ title, remove, children }: { title: string; remove: () => void; children: ReactNode }) {
  return <section className="compose-option" aria-label={title}>
    <div className="compose-option-heading"><strong>{title}</strong><button type="button" className="icon-btn"
      aria-label={`Remove ${title.toLowerCase()}`} onClick={remove}><X size={17} /></button></div>
    {children}
  </section>;
}

function AttachmentRow({ file, photo, remove }: { file: File; photo: boolean; remove: () => void }) {
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (!image.current) return;
    const url = URL.createObjectURL(file);
    image.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return <li className="compose-attachment">
    {photo ? <img ref={image} className="compose-thumbnail" alt="" /> : <FileText size={23} />}
    <span title={file.name}>{file.name}</span>
    <button type="button" className="icon-btn" aria-label={`Remove ${file.name}`} onClick={remove}><X size={17} /></button>
  </li>;
}

export function FeedComposer({ dashboard, draft, jobId, action, close, error }: {
  dashboard: Dashboard; draft?: string; jobId?: number; action: Action; close: () => void; error?: string;
}) {
  const [type, setType] = useState<ContentType>(jobId ? 'job' : 'text');
  const [bodyText, setBodyText] = useState(draft ?? '');
  const [later, setLater] = useState(false);
  const [uploads, setUploads] = useState<Attachment[]>([]);
  const [options, setOptions] = useState(2);
  const [busy, setBusy] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [link, setLink] = useState('');
  const [mentionsOpen, setMentionsOpen] = useState(false);
  const [aiSource, setAiSource] = useState<string | null>(null);
  const [localError, setLocalError] = useState('');
  const text = useRef<HTMLTextAreaElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const pdfInput = useRef<HTMLInputElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const schedule = useRef<HTMLButtonElement>(null);
  const attachmentId = useRef(0);

  const jobs = dashboard.jobs.filter((job) => !job.closed);
  const wantsFiles = type === 'photos' || type === 'document';
  const hasContent = Boolean(bodyText.trim() || link.trim() || uploads.length || (type !== 'text' && !wantsFiles));
  const { snapshot: companies } = useApiResource<{ id: number; name: string }[]>(mentionsOpen ? 'companies' : null);

  function closeMore() {
    setMoreOpen(false);
    more.current?.focus();
  }

  function chooseType(next: ContentType) {
    closeMore();
    if (next === type) return;
    setType(next);
    setUploads([]);
    setOptions(2);
    setLocalError('');
  }

  function attach(files: File[], next: 'photos' | 'document') {
    if (!files.length) return;
    const existing = next === 'photos' && type === 'photos' ? uploads : [];
    if (files.length + existing.length > 5 || files.some((file) => file.size > 5 * 1024 * 1024)) {
      setLocalError('Choose up to five photos or one PDF, up to 5 MB per file.');
      return;
    }
    setUploads([...existing, ...files.map((file) => ({ id: attachmentId.current++, file }))]);
    setType(next);
    setLocalError('');
  }

  function removeAttachment(id: number) {
    const remaining = uploads.filter((item) => item.id !== id);
    setUploads(remaining);
    if (!remaining.length) setType('text');
    setLocalError('');
    text.current?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !hasContent) return;
    setLocalError('');
    const form = new FormData(event.currentTarget);
    const get = (key: string) => String(form.get(key) ?? '').trim();
    const publishAt = later ? new Date(get('publishAt')) : undefined;
    if (publishAt && (!Number.isFinite(publishAt.getTime()) || publishAt.getTime() <= Date.now())) {
      setLocalError('Choose a publish time in the future.');
      return;
    }
    const body = {
      body: get('body'), audience: get('audience'), link: get('link'),
      mentionedMembers: get('mentionedMember') ? [get('mentionedMember')] : [],
      mentionedCompanies: get('mentionedCompany') ? [Number(get('mentionedCompany'))] : [],
      ...(publishAt && { publishAt: publishAt.toISOString() }),
      ...(type === 'poll' && { poll: { question: get('question'), days: Number(get('days')),
        options: Array.from({ length: options }, (_, index) => get(`option-${index}`)) } }),
      ...(type === 'video' && { video: get('video') }),
      ...(type === 'job' && { jobId: Number(get('job')) }),
      ...(type === 'celebration' && { celebration: get('celebration') }),
      attachmentAlts: uploads.map(({ id }) => get(`alt-${id}`))
    };
    const media = new FormData();
    media.set('post', JSON.stringify(body));
    for (const { file } of uploads) media.append('attachments', file);
    setBusy(true);
    try {
      if (await action('posts', uploads.length ? media : body, later ? 'Post scheduled' : 'Post published')) close();
    } finally { setBusy(false); }
  }

  const tools = [
    { label: 'PDF document', Icon: FileText, select: () => { closeMore(); pdfInput.current?.click(); } },
    { label: 'Poll', Icon: ChartNoAxesColumn, select: () => chooseType('poll') },
    { label: 'YouTube video', Icon: Play, select: () => chooseType('video') },
    { label: 'Share a job', Icon: BriefcaseBusiness, select: () => chooseType('job') },
    { label: 'Celebration', Icon: PartyPopper, select: () => chooseType('celebration') },
    { label: 'Add link', Icon: Link2, select: () => { closeMore(); setLinkOpen(true); } },
    { label: 'Mention', Icon: AtSign, select: () => { closeMore(); setMentionsOpen(true); } },
    ...(dashboard.me.aiAvailable ? [{ label: 'Draft with AI', Icon: Sparkles, select: () => { closeMore(); setAiSource(bodyText); } }] : [])
  ];

  return <Dialog title="Create a post" close={close} className="post-composer" initialFocus={text}>
    <form className="field-form post-composer-form" onSubmit={submit}>
      <div className="post-composer-body">
        <div className="compose-person">
          <Avatar person={dashboard.me} size={42} />
          <div className="compose-identity">
            <strong>{dashboard.me.name}</strong>
            <label className="compose-audience">
              <UsersRound size={14} />
              <select name="audience" aria-label="Audience">
                <option value="members">All members</option><option value="connections">Connections only</option>
              </select>
            </label>
          </div>
        </div>
        <textarea className="compose-writing" ref={text} name="body" aria-label="Post" value={bodyText}
          onChange={(event) => setBodyText(event.target.value)} placeholder="What would you like to share?" rows={5} maxLength={3000} />
        <input hidden ref={photoInput} aria-label="Photos" type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={(event) => {
          attach(Array.from(event.target.files ?? []), 'photos');
          event.target.value = '';
        }} />
        <input hidden ref={pdfInput} aria-label="PDF document" type="file" accept=".pdf,application/pdf" onChange={(event) => {
          attach(Array.from(event.target.files ?? []), 'document');
          event.target.value = '';
        }} />

        {wantsFiles && <div className="compose-option">
          <ul className="compose-attachments" aria-label={type === 'photos' ? 'Photos' : 'Document'}>
            {uploads.map(({ id, file }) => <AttachmentRow key={id} file={file} photo={type === 'photos'}
              remove={() => removeAttachment(id)} />)}
          </ul>
          {type === 'photos' && <details className="compose-photo-details">
            <summary>Photo descriptions <small>Optional</small></summary>
            {uploads.map(({ id }, index) => <label key={id}>Photo {index + 1} description
              <input name={`alt-${id}`} maxLength={240} placeholder="Describe the image" />
            </label>)}
          </details>}
        </div>}

        {type === 'video' && <ComposerOption title="YouTube video" remove={() => chooseType('text')}>
          <label>YouTube link<input autoFocus name="video" type="url" required maxLength={2048} placeholder="https://…" /></label>
        </ComposerOption>}
        {type === 'job' && <ComposerOption title="Share a job" remove={() => chooseType('text')}>
          <label>Open job<select autoFocus={!jobId} name="job" defaultValue={jobId ?? ''} required>
            <option value="">Select a job</option>{jobs.map((job) => <option key={job.id} value={job.id}>{job.title} · {job.company}</option>)}
          </select></label>
        </ComposerOption>}
        {type === 'celebration' && <ComposerOption title="Celebration" remove={() => chooseType('text')}>
          <label>Occasion<select autoFocus name="celebration"><option>New role</option><option>Work anniversary</option><option>Milestone</option></select></label>
        </ComposerOption>}
        {type === 'poll' && <ComposerOption title="Poll" remove={() => chooseType('text')}>
          <label>Question<input autoFocus name="question" required maxLength={220} /></label>
          {Array.from({ length: options }, (_, index) => <label key={index}>Option {index + 1}
            <input name={`option-${index}`} maxLength={80} required /></label>)}
          <div className="compose-poll-actions">
            {options < 4 && <button type="button" className="text-link" onClick={() => setOptions(options + 1)}>Add option</button>}
            {options > 2 && <button type="button" className="text-link" onClick={() => setOptions(options - 1)}>Remove last option</button>}
          </div>
          <label>Poll duration<select name="days" defaultValue="3"><option value="1">1 day</option><option value="3">3 days</option>
            <option value="7">7 days</option><option value="14">14 days</option></select></label>
        </ComposerOption>}
        {linkOpen && <ComposerOption title="Link" remove={() => { setLinkOpen(false); setLink(''); more.current?.focus(); }}>
          <label>Link URL<input autoFocus name="link" type="url" maxLength={2048} placeholder="https://…"
            value={link} onChange={(event) => setLink(event.target.value)} /></label>
        </ComposerOption>}
        {mentionsOpen && <ComposerOption title="Mentions" remove={() => { setMentionsOpen(false); more.current?.focus(); }}>
          <label>Mention a member<select autoFocus name="mentionedMember"><option value="">No member mention</option>
            {dashboard.people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
          <label>Mention a company<select name="mentionedCompany"><option value="">No company mention</option>
            {companies && 'data' in companies && companies.data.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}
          </select></label>
          {companies && 'error' in companies && <p className="muted">Company names couldn’t be loaded.</p>}
        </ComposerOption>}
        {aiSource !== null && <AiDraftPanel task="post" label="Draft post with AI" source={aiSource}
          close={() => setAiSource(null)} apply={(value) => { setBodyText(value.slice(0, 3000)); text.current?.focus(); }} />}
        {later && <div className="compose-option">
          <div className="compose-option-heading"><strong>Schedule post</strong><button type="button" aria-label="Cancel scheduling"
            className="icon-btn" onClick={() => { setLater(false); schedule.current?.focus(); }}><X size={17} /></button></div>
          <label>Publish time <small>Your local time</small><input autoFocus name="publishAt" type="datetime-local" step="1" required /></label>
        </div>}
        {moreOpen && <div className="compose-options" role="group" aria-label="Post options">
          {tools.map(({ label, Icon, select }, index) => <button key={label} type="button" autoFocus={index === 0}
            className="compose-tool" onClick={select}><Icon size={18} />{label}</button>)}
        </div>}
      </div>
      <div className="compose-footer">
        {(localError || error) && <p className="dialog-error" role="alert">{localError || error}</p>}
        <div className="compose-toolbar">
          <div className="compose-tool-group">
            <button type="button" className="compose-tool" aria-label="Add photos" title="Add photos" disabled={busy}
              onClick={() => { setMoreOpen(false); photoInput.current?.click(); }}><ImagePlus size={19} /><span>Photos</span></button>
            <button type="button" ref={more} className="compose-tool" aria-label="More post options" title="More post options"
              aria-expanded={moreOpen} disabled={busy} onClick={() => setMoreOpen(!moreOpen)}>
              <Ellipsis size={20} /><span>More</span>
            </button>
          </div>
          <div className="compose-tool-group">
            <button type="button" ref={schedule} className="compose-tool compose-schedule" aria-label="Schedule for later" title="Schedule for later"
              aria-expanded={later} disabled={busy} onClick={() => { setMoreOpen(false); setLater(!later); }}><Clock3 size={19} /></button>
            <button type="submit" className="button primary compose-submit" disabled={busy || !hasContent}>
              {busy ? 'Saving…' : later ? 'Schedule post' : 'Post'}
            </button>
          </div>
        </div>
      </div>
    </form>
  </Dialog>;
}
