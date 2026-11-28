'use client';

import { useRef, useState, type FormEvent } from 'react';
import { Bookmark, Copy } from 'lucide-react';
import { useApiResource } from './api-resource';
import { Dialog } from './components';
import { api, type Dashboard } from './data';
import { applicationData, JobApplicationFields } from './job-application-fields';

export function CopyPublicLink({ path }: { path: string }) {
  const [status, setStatus] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(new URL(path, window.location.origin).href);
      setStatus('Link copied.');
    } catch {
      setStatus('Copy the page address from your browser to share it.');
    }
  }
  return <span className="guest-copy">
    <button type="button" className="button secondary" onClick={() => void copy()}><Copy aria-hidden="true" size={16} /> Copy link</button>
    <span className="guest-copy-status" role="status">{status}</span>
  </span>;
}

export function PublicJobActions({ id, saved: initiallySaved, applied: initiallyApplied, canManage, intent, applyUrl, questions }: {
  id: number; saved: boolean; applied: boolean; canManage: boolean; intent?: 'apply' | 'save'; applyUrl: string | null; questions: string[];
}) {
  const [saved, setSaved] = useState(initiallySaved);
  const [applied, setApplied] = useState(initiallyApplied);
  const [applying, setApplying] = useState(intent === 'apply' && !canManage && !initiallyApplied && !applyUrl);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const applyButton = useRef<HTMLButtonElement>(null);
  function closeApplication() {
    setApplying(false);
    window.requestAnimationFrame(() => applyButton.current?.focus());
  }

  async function save() {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await api(`jobs/${id}/save`, { method: 'POST', body: JSON.stringify({ active: !saved }) });
      setSaved(!saved);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return <>
    <div className="guest-actions">
      {applied ? <a className="button primary" href="/#jobs?tab=applications">View application</a> :
        !canManage && (applyUrl ? <a className="button primary" href={applyUrl} target="_blank" rel="noreferrer">Apply on employer website</a> :
          <button className="button primary" ref={applyButton} onClick={() => setApplying(true)}>Apply now</button>)}
      <button className="button secondary" disabled={saving} onClick={() => void save()} aria-pressed={saved}>
        <Bookmark aria-hidden="true" size={16} fill={saved ? 'currentColor' : 'none'} />{saved ? 'Saved' : 'Save job'}
      </button>
      <CopyPublicLink path={`/jobs/${id}`} />
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {intent === 'save' && !saved && <p className="guest-action-note">Select Save job to add this role to your saved jobs.</p>}
    {!initiallyApplied && applied && <p role="status" className="form-status">Application submitted.</p>}
    {applying && <PublicJobApplication id={id} questions={questions} close={closeApplication} submitted={() => { setApplied(true); setApplying(false); }} />}
  </>;
}

function PublicJobApplication({ id, questions, close, submitted }: { id: number; questions: string[]; close: () => void; submitted: () => void }) {
  const [fileError, setFileError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { snapshot, refresh } = useApiResource<Pick<Dashboard, 'projects'>>('dashboard');
  const projects = snapshot && 'data' in snapshot ? snapshot.data.projects ?? [] : [];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || fileError) return;
    setBusy(true);
    setError('');
    try {
      await api(`jobs/${id}/apply`, { method: 'POST', body: applicationData(new FormData(event.currentTarget),questions) });
      submitted();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <Dialog title="Apply for this job" close={close} error={error}>
    <form className="field-form" onSubmit={submit}>
      <JobApplicationFields questions={questions} projects={projects} fileError={fileError} setFileError={setFileError} />
      {snapshot && 'error' in snapshot && <p className="field-hint">Projects couldn’t be loaded. <button type="button" className="text-link" onClick={refresh}>Try again</button></p>}
      <div className="dialog-footer">
        <button type="button" className="button secondary" onClick={close}>Cancel</button>
        <button className="button primary" disabled={busy || Boolean(fileError)}>{busy ? 'Submitting…' : 'Submit application'}</button>
      </div>
    </form>
  </Dialog>;
}

export function PublicCompanyFollow({ id, initialFollowing, resume }: { id: number; initialFollowing: boolean; resume: boolean }) {
  const [following, setFollowing] = useState(initialFollowing);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function toggle() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api(`companies/${id}/follow`, { method: 'POST', body: JSON.stringify({ active: !following }) });
      setFollowing(!following);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return <div className="guest-follow">
    <button className="button primary" aria-pressed={following} disabled={busy} onClick={() => void toggle()}>
      {following ? 'Following' : 'Follow company'}
    </button>
    {error && <p className="form-error" role="alert">{error}</p>}
    {resume && !following && !error && <p className="guest-action-note">Select Follow company to get its updates in your feed.</p>}
  </div>;
}
