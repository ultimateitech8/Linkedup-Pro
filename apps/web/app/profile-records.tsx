'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { BadgeCheck, Mail, Pencil, Plus, Trash2 } from 'lucide-react';
import { useApiResource } from './api-resource';
import { Dialog } from './components';
import { type Action } from './data';
import { EntryList, ProfilePublications, RecommendationList } from './profile-entry-list';
import { profilePicture, profileStatus, recordTypes, type ProfileDetails, type ProfileEntry, type RecordKind } from './profile-records-data';

function RecordEditor({ entry, action, close, done }: { entry?: ProfileEntry; action: Action; close: () => void; done: () => void }) {
  const [kind, setKind] = useState<RecordKind>(entry?.kind ?? 'experience');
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
  return <Dialog title={entry ? 'Edit profile section' : 'Add profile section'} close={close}>
    <form className="field-form" onSubmit={submit}>
      {!entry && <label>Section<select value={kind} onChange={(event) => { setKind(event.target.value as RecordKind); setCurrent(false); }}>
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

export function ProfileRecords({ id, viewer, action, connected = false, hasPhoto = false, close,
  showOwnActions = true, addRequest = 0, detailsRequest = 0, hideContact = false }: {
  id: string; viewer: string; action: Action; connected?: boolean; hasPhoto?: boolean; close?: () => void;
  showOwnActions?: boolean; addRequest?: number; detailsRequest?: number; hideContact?: boolean;
}) {
  const own = id === viewer;
  const [editor, setEditor] = useState<'details' | 'new' | ProfileEntry | null>(null);
  const [busySkill, setBusySkill] = useState('');
  const { snapshot, refresh } = useApiResource<ProfileDetails>(`profiles/${encodeURIComponent(id)}/details`);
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
  const recommendation = details.recommendations.find((item) => item.authorId === viewer);
  return <div className="profile-records">
    {!own && details.hasBanner && <img className="profile-member-banner" src={profilePicture(id, 'banner')} alt="" />}
    {own && showOwnActions && <div className="profile-record-actions">
      <button className="button secondary" onClick={() => setEditor('details')}><Pencil size={16} /> Profile details and photos</button>
      <button className="button primary" onClick={() => setEditor('new')}><Plus size={17} /> Add profile section</button>
    </div>}
    {!hideContact && (details.contactEmail || details.website || details.careerStatus) && <section className="card content-card profile-entry-section">
      {details.careerStatus && <span className="status green">{profileStatus[details.careerStatus]}</span>}
      {(details.contactEmail || details.website) && <h2>Contact</h2>}
      {details.contactEmail && <a className="text-link" href={`mailto:${details.contactEmail}`}><Mail size={16} />{details.contactEmail}</a>}
      {details.website && <a className="text-link" href={details.website} target="_blank" rel="noopener noreferrer">Visit website</a>}
    </section>}
    <ProfilePublications entries={details.articles} open={close} />
    <EntryList entries={details.entries} showEmpty={own} controls={own ? (entry) => <div className="profile-record-actions">
      <button className="icon-btn" aria-label={`Edit ${entry.title}`} onClick={() => setEditor(entry)}><Pencil size={17} /></button>
      <button className="icon-btn" aria-label={`Remove ${entry.title}`} onClick={async () => {
        if (window.confirm(`Remove ${entry.title} from your profile?`)  &&
            await action(`profile/entries/${entry.id}`, undefined, 'Profile section removed', 'DELETE')) refresh();
      }}><Trash2 size={16} /></button>
    </div> : undefined} />
    {details.skills.length > 0 && <section className="card content-card profile-entry-section"><h2>Skills</h2>
      <ul className="profile-skill-rows">{details.skills.map(({ skill, count, endorsed }, index) => <li key={skill + index}>
        <span><strong>{skill}</strong><small>{count} {count === 1 ? 'endorsement' : 'endorsements'}</small></span>
        {!own && (connected || endorsed) && <button className="button secondary compact" aria-pressed={endorsed}
          disabled={Boolean(busySkill)} onClick={async () => {
            setBusySkill(skill);
            try {
              if (await action(`profiles/${encodeURIComponent(id)}/endorsements`, { skill, active: !endorsed },
                endorsed ? 'Endorsement removed' : 'Skill endorsed', 'PUT')) refresh();
            } finally { setBusySkill(''); }
          }}><BadgeCheck size={15} />{endorsed ? 'Endorsed' : 'Endorse'}<span className="sr-only"> {skill}</span></button>}
      </li>)}</ul>
    </section>}
    {(details.recommendations.length > 0 || connected) && <section className="card content-card profile-entry-section">
      <h2>Recommendations</h2>
      <RecommendationList entries={details.recommendations} actions={own ? (author, visible) =>
        <button className="button secondary compact" onClick={async () => {
          if (await action(`profile/recommendations/${encodeURIComponent(author)}`, { visible: !visible },
            visible ? 'Recommendation hidden' : 'Recommendation approved', 'PATCH')) refresh();
        }}>{visible ? 'Hide' : 'Approve'}</button> : undefined} />
      {!own && connected && <Recommend id={id} body={recommendation?.body} action={action} refresh={refresh} />}
    </section>}
    {editor === 'details' && <ProfileEditor details={details} hasPhoto={hasPhoto} action={action} close={() => setEditor(null)} refresh={refresh} />}
    {editor && editor !== 'details' && <RecordEditor entry={editor === 'new' ? undefined : editor} action={action} done={refresh} close={() => setEditor(null)} />}
  </div>;
}
