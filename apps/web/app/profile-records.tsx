'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { BadgeCheck, Mail, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useApiResource } from './api-resource';
import { Dialog } from './components';
import { type Action } from './data';
import { EntryList, ProfilePublications, RecommendationList } from './profile-entry-list';
import { profilePicture, profileStatus, recordTypes, type ProfileDetails, type ProfileEntry, type RecordKind } from './profile-records-data';

function RecordEditor({ entry, initialKind, action, close, done }: { entry?: ProfileEntry; initialKind?: RecordKind; action: Action; close: () => void; done: () => void }) {
  const [kind, setKind] = useState<RecordKind>(entry?.kind ?? initialKind ?? 'experience');
  const [current, setCurrent] = useState(Boolean(entry?.current));
  const [busy, setBusy] = useState(false);
  const fields = recordTypes[kind];
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const get = (key: string) => String(data.get(key) ?? '').trim();
    const body = {
      kind, title: get('title'), organization: get('organization'), description: get('description'), url: get('url'),
      startMonth: get('startMonth') || null, endMonth: get('endMonth') || null, current: data.has('current')
    };
    setBusy(true);
    try {
      if (await action(entry ? `profile/entries/${entry.id}` : 'profile/entries', body, 'Profile section saved', entry ? 'PATCH' : 'POST')) {
        done(); close();
      }
    } finally { setBusy(false); }
  }
  return <Dialog title={entry ? 'Edit profile section' : initialKind ? `Add ${recordTypes[initialKind].heading.toLowerCase()}` : 'Add profile section'} close={close}>
    <form className="field-form" onSubmit={submit}>
      {!entry && !initialKind && <label>Section<select value={kind} onChange={(event) => { setKind(event.target.value as RecordKind); setCurrent(false); }}>
        {Object.entries(recordTypes).map(([id, type]) => <option key={id} value={id}>{type.heading}</option>)}
      </select></label>}
      <label>{fields.title}<input name="title" key={kind} maxLength={120} defaultValue={entry?.title} required /></label>
      {fields.organization && <label>{fields.organization}<input name="organization" maxLength={120}
        defaultValue={entry?.organization} required={kind === 'experience' || kind === 'education'} /></label>}
      {fields.dates && <><div className="field-grid">
        <label>Start month<input type="month" name="startMonth" defaultValue={entry?.startMonth ?? ''} /></label>
        <label>End month<input type="month" name="endMonth" disabled={current} defaultValue={entry?.endMonth ?? ''} /></label>
      </div>
      {fields.current && <label className="guest-check"><input type="checkbox" name="current" checked={current}
        onChange={(event) => setCurrent(event.target.checked)} />{fields.current}</label>}</>}
      <label>{kind === 'translation' ? 'Translated About section' : 'Description'}<textarea name="description" rows={3} maxLength={1600} defaultValue={entry?.description} /></label>
      {kind !== 'translation' && <label>Related link<input type="url" name="url" maxLength={2048} defaultValue={entry?.url} required={kind === 'featured'} /></label>}
      <div className="dialog-footer"><button type="button" className="button secondary" onClick={close}>Cancel</button>
        <button className="button primary" disabled={busy}>Save section</button></div>
    </form>
  </Dialog>;
}

function SkillEditor({ skills, mode, action, close, done }: {
  skills: string[]; mode: 'add' | 'edit'; action: Action; close: () => void; done: () => void;
}) {
  const [items,setItems] = useState(skills);
  const [draft,setDraft] = useState('');
  const [busy,setBusy] = useState(false);
  function addSkill() {
    const value = draft.trim();
    if (!value || items.some((skill) => skill.toLowerCase() === value.toLowerCase()) || items.length >= 20) return;
    setItems((current) => [...current,value]);
    setDraft('');
  }
  async function save() {
    if (busy) return;
    const value = draft.trim();
    const next = value && !items.some((skill) => skill.toLowerCase() === value.toLowerCase()) && items.length < 20
      ? [...items,value] : items;
    setBusy(true);
    try {
      if (await action('profile/skills',{ skills: next },'Skills saved','PATCH')) { done(); close(); }
    } finally { setBusy(false); }
  }
  return <Dialog title={mode === 'add' ? 'Add skills' : 'Edit skills'} close={close} className="profile-skill-editor-dialog">
    <p className="muted profile-skill-editor-copy">Add up to 20 skills that represent your professional strengths.</p>
    <div className="profile-skill-add-row"><input value={draft} maxLength={50} autoFocus placeholder="Enter a skill"
      onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => {
        if (event.key === 'Enter') { event.preventDefault(); addSkill(); }
      }} /><button className="button secondary" type="button" disabled={!draft.trim() || items.length >= 20} onClick={addSkill}><Plus size={16} /> Add</button></div>
    {items.length ? <div className="profile-skill-editor-list">{items.map((skill) => <span key={skill}>{skill}<button type="button"
      aria-label={`Remove ${skill}`} onClick={() => setItems((current) => current.filter((item) => item !== skill))}><X size={14} /></button></span>)}</div> :
      <p className="profile-skill-editor-empty">No skills added yet.</p>}
    <div className="profile-skill-editor-count">{items.length}/20 skills</div>
    <div className="dialog-footer"><button className="button secondary" type="button" onClick={close}>Cancel</button>
      <button className="button primary" type="button" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save skills'}</button></div>
  </Dialog>;
}

function ProfileEditor({ details, hasPhoto, action, close, refresh }: {
  details: ProfileDetails; hasPhoto: boolean; action: Action; close: () => void; refresh: () => void;
}) {
  const [busy, setBusy] = useState(false);
  async function photo(kind: 'photo' | 'banner', file?: File) {
    if (busy) return;
    setBusy(true);
    try {
      const data = new FormData();
      if (file) data.set('image', file);
      if (await action(`profile/media/${kind}`, file ? data : undefined, file ? 'Profile image saved' : 'Profile image removed', file ? 'PUT' : 'DELETE')) refresh();
    } finally { setBusy(false); }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    try {
      if (await action('profile/details', Object.fromEntries(data), 'Profile details saved', 'PATCH')) { refresh(); close(); }
    } finally { setBusy(false); }
  }
  return <Dialog title="Profile details and photos" close={close}>
    <div className="profile-media-controls">
      {(['photo', 'banner'] as const).map((kind) => <div key={kind}>
        <label>{kind === 'photo' ? 'Profile photo' : 'Profile banner'}
          <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(event) => {
            if (event.currentTarget.files?.[0]) void photo(kind, event.currentTarget.files[0]);
            event.currentTarget.value = '';
          }} />
        </label>
        {(kind === 'photo' ? hasPhoto : details.hasBanner) && <button type="button" className="text-link"
          disabled={busy} onClick={() => void photo(kind)}>Remove {kind}</button>}
      </div>)}
    </div>
    <form className="field-form" onSubmit={submit}>
      <label>Contact email<input type="email" name="contactEmail" defaultValue={details.contactEmail} maxLength={254} /></label>
      <label>Website<input type="url" name="website" defaultValue={details.website} maxLength={2048} /></label>
      <label>Career status<select name="careerStatus" defaultValue={details.careerStatus}><option value="">None</option>
        {Object.entries(profileStatus).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label>Public profile address <small>3 to 24 letters, numbers, or hyphens</small>
        <input name="publicSlug" defaultValue={details.publicSlug ?? ''} maxLength={24} placeholder="your-name" autoCapitalize="none" />
      </label>
      <div className="dialog-footer"><button type="button" className="button secondary" onClick={close}>Close</button>
        <button className="button primary" disabled={busy}>Save details</button></div>
    </form>
  </Dialog>;
}

function Recommend({ id, body, action, refresh }: { id: string; body?: string; action: Action; refresh: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!open) return <button type="button" className="button secondary" onClick={() => setOpen(true)}>{body ? 'Edit recommendation' : 'Write a recommendation'}</button>;
  return <form className="field-form" onSubmit={async (event) => {
    event.preventDefault();
    if (busy) return;
    const body = new FormData(event.currentTarget).get('recommendation');
    setBusy(true);
    try {
      if (await action(`profiles/${encodeURIComponent(id)}/recommendation`, { body }, 'Recommendation sent for approval', 'PUT')) { refresh(); setOpen(false); }
    } finally { setBusy(false); }
  }}>
    <label>Recommendation<textarea name="recommendation" rows={3} maxLength={1200} required defaultValue={body} /></label>
    <p className="muted">They can approve your recommendation before it appears on their profile.</p>
    <div className="button-row"><button type="button" className="button secondary" onClick={() => setOpen(false)}>Cancel</button>
      <button className="button primary" disabled={busy}>Send recommendation</button></div>
  </form>;
}

export function useProfileDetails(id: string | null, revision?: number) {
  return useApiResource<ProfileDetails>(id ? `profiles/${encodeURIComponent(id)}/details` : null,revision);
}

export function ProfileRecords({ id, viewer, action, connected = false, hasPhoto = false, close, resource,
  showOwnActions = true, addRequest = 0, detailsRequest = 0, hideContact = false, hideCareerStatus = false, visitorPage = false,
  evidenceForSkill, evidenceTarget='#member-featured-heading' }: {
  id: string; viewer: string; action: Action; connected?: boolean; hasPhoto?: boolean; close?: () => void;
  resource?: ReturnType<typeof useProfileDetails>;
  showOwnActions?: boolean; addRequest?: number; detailsRequest?: number; hideContact?: boolean; hideCareerStatus?: boolean;
  visitorPage?: boolean;
  evidenceForSkill?: (skill:string) => (() => void) | undefined;
  evidenceTarget?: string;
}) {
  const own = id === viewer;
  const [editor, setEditor] = useState<'details' | 'new' | { newKind: RecordKind } | ProfileEntry | null>(null);
  const [manageKind,setManageKind] = useState<RecordKind | null>(null);
  const [skillEditor,setSkillEditor] = useState<'add' | 'edit' | null>(null);
  const [busySkill, setBusySkill] = useState('');
  const ownResource = useProfileDetails(resource ? null : id);
  const { snapshot, refresh } = resource ?? ownResource;
  useEffect(() => {
    if (own && addRequest > 0) setEditor('new');
  }, [addRequest,own]);
  useEffect(() => {
    if (own && detailsRequest > 0) setEditor('details');
  }, [detailsRequest,own]);
  if (!snapshot) return <p className="muted" role="status">Loading profile sections…</p>;
  if ('error' in snapshot) return <div className="card content-card"><p role="alert">{snapshot.error}</p>
    <button className="text-link" onClick={refresh}>Try again</button></div>;
  const details = snapshot.data;
  const careerStatus = hideCareerStatus ? '' : details.careerStatus;
  const recommendation = details.recommendations.find((item) => item.authorId === viewer);
  const recommendations = visitorPage && !viewer ? details.recommendations.filter((item) => item.visible) : details.recommendations;
  return <div className="profile-records">
    {!own && !visitorPage && details.hasBanner && <img className="profile-member-banner" src={profilePicture(id, 'banner')} alt="" />}
    {own && showOwnActions && <div className="profile-record-actions">
      <button className="button secondary" onClick={() => setEditor('details')}><Pencil size={16} /> Profile details and photos</button>
      <button className="button primary" onClick={() => setEditor('new')}><Plus size={17} /> Add profile section</button>
    </div>}
    {!hideContact && (details.contactEmail || details.website || careerStatus) && <section className="card content-card profile-entry-section">
      {careerStatus && <span className="status green">{profileStatus[careerStatus]}</span>}
      {(details.contactEmail || details.website) && <h2>Contact</h2>}
      {details.contactEmail && <a className="text-link" href={`mailto:${details.contactEmail}`}><Mail size={16} />{details.contactEmail}</a>}
      {details.website && <a className="text-link" href={details.website} target="_blank" rel="noopener noreferrer">Visit website</a>}
    </section>}
    {!visitorPage && <ProfilePublications entries={details.articles} open={close} />}
    <EntryList entries={visitorPage ? details.entries.filter((entry) => entry.kind === 'experience') : details.entries}
      showEmpty={own} add={own ? (kind) => kind === 'experience' || kind === 'education' ?
      <div className="profile-entry-header-actions">
        <button className="icon-btn profile-entry-add" type="button" aria-label={`Add ${kind}`} title={`Add ${kind}`}
          onClick={() => setEditor({ newKind: kind })}><Plus size={18} /></button>
        {kind === 'education' && <button className="icon-btn profile-entry-edit" type="button"
          aria-label="Edit education" title="Edit education" onClick={() => setManageKind('education')}><Pencil size={17} /></button>}
      </div> : null : undefined}
      controls={own ? (entry) => <div className="profile-record-actions">
      <button className="icon-btn" aria-label={`Edit ${entry.title}`} onClick={() => setEditor(entry)}><Pencil size={17} /></button>
      <button className="icon-btn" aria-label={`Remove ${entry.title}`} onClick={async () => {
        if (window.confirm(`Remove ${entry.title} from your profile?`)  &&
            await action(`profile/entries/${entry.id}`, undefined, 'Profile section removed', 'DELETE')) refresh();
      }}><Trash2 size={16} /></button>
    </div> : undefined} />
    {(details.skills.length > 0 || own) && <section className="card content-card profile-entry-section" id={visitorPage ? 'member-skills' : undefined}>
      <div className="profile-entry-heading"><h2>Skills</h2>{own && <div className="profile-entry-header-actions">
        <button className="icon-btn profile-entry-add" type="button" aria-label="Add skill" title="Add skill" onClick={() => setSkillEditor('add')}><Plus size={18} /></button>
        <button className="icon-btn profile-entry-edit" type="button" aria-label="Edit skills" title="Edit skills" onClick={() => setSkillEditor('edit')}><Pencil size={17} /></button>
      </div>}</div>
      {details.skills.length > 0 ? <ul className="profile-skill-rows">{details.skills.map(({ skill, count, endorsed }, index) => {
        const showEvidence = evidenceForSkill?.(skill);
        return <li key={skill + index}>
        <span>{showEvidence ? <a className="text-link" href={evidenceTarget} onClick={showEvidence}
          aria-label={skill+' · View reviewed work'}><strong>{skill}</strong></a> : <strong>{skill}</strong>}
          <small>{count} {count === 1 ? 'endorsement' : 'endorsements'}{showEvidence && ' · Reviewed work'}</small></span>
        {!own && (connected || endorsed) && <button className="button secondary compact" aria-pressed={endorsed}
          disabled={Boolean(busySkill)} onClick={async () => {
            setBusySkill(skill);
            try {
              if (await action(`profiles/${encodeURIComponent(id)}/endorsements`, { skill, active: !endorsed },
                endorsed ? 'Endorsement removed' : 'Skill endorsed', 'PUT')) refresh();
            } finally { setBusySkill(''); }
          }}><BadgeCheck size={15} />{endorsed ? 'Endorsed' : 'Endorse'}<span className="sr-only"> {skill}</span></button>}
      </li>; })}</ul> : <p className="muted">Add skills to highlight your professional strengths.</p>}
    </section>}
    {visitorPage && <EntryList entries={details.entries.filter((entry) => entry.kind !== 'experience' && entry.kind !== 'featured')} />}
    {(recommendations.length > 0 || connected) && <section className="card content-card profile-entry-section">
      <h2>Recommendations</h2>
      <RecommendationList entries={recommendations} actions={own ? (author, visible) =>
        <button className="button secondary compact" onClick={async () => {
          if (await action(`profile/recommendations/${encodeURIComponent(author)}`, { visible: !visible },
            visible ? 'Recommendation hidden' : 'Recommendation approved', 'PATCH')) refresh();
        }}>{visible ? 'Hide' : 'Approve'}</button> : undefined} />
      {!own && connected && <Recommend id={id} body={recommendation?.body} action={action} refresh={refresh} />}
    </section>}
    {visitorPage && <ProfilePublications entries={details.articles} />}
    {editor === 'details' && <ProfileEditor details={details} hasPhoto={hasPhoto} action={action} close={() => setEditor(null)} refresh={refresh} />}
    {manageKind && <Dialog title={`Edit ${recordTypes[manageKind].heading.toLowerCase()}`} close={() => setManageKind(null)} className="profile-section-manager-dialog">
      <p className="muted profile-section-manager-copy">Choose the entry you want to update.</p>
      <div className="profile-section-manager">{details.entries.filter((entry) => entry.kind === manageKind).map((entry) => <button
        type="button" key={entry.id} onClick={() => { setManageKind(null); setEditor(entry); }}>
        <span><strong>{entry.title}</strong>{entry.organization && <small>{entry.organization}</small>}</span><Pencil size={17} />
      </button>)}</div>
      {!details.entries.some((entry) => entry.kind === manageKind) && <div className="profile-section-manager-empty">
        <p>No education entries have been added yet.</p><button className="button secondary" type="button" onClick={() => {
          setManageKind(null); setEditor({ newKind: manageKind });
        }}><Plus size={16} /> Add education</button></div>}
      <div className="dialog-footer"><button className="button secondary" type="button" onClick={() => setManageKind(null)}>Close</button></div>
    </Dialog>}
    {skillEditor && <SkillEditor skills={details.skills.map((item) => item.skill)} mode={skillEditor} action={action}
      done={refresh} close={() => setSkillEditor(null)} />}
    {editor && editor !== 'details' && <RecordEditor
      entry={editor === 'new' || 'newKind' in editor ? undefined : editor}
      initialKind={editor !== 'new' && 'newKind' in editor ? editor.newKind : undefined}
      action={action} done={refresh} close={() => setEditor(null)} />}
  </div>;
}
