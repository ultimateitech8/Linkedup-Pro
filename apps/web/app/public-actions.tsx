'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Bookmark, Copy } from 'lucide-react';
import { useApiMutation, useApiResource } from './api-resource';
import { Dialog } from './components';
import { api, type Dashboard } from './data';
import { applicationData, JobApplicationFields } from './job-application-fields';
import { ReportAction } from './platform-report';
import { companyJobQuery, type CompanyJobAttribution } from './public-data';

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

export function PublicJobActions({ id, saved: initiallySaved, applied: initiallyApplied, canManage, closed, intent, applyUrl, questions, attribution }: {
  id: number; saved: boolean; applied: boolean; canManage: boolean; closed: boolean; intent?: 'apply' | 'save'; applyUrl: string | null;
  questions: string[]; attribution?: CompanyJobAttribution;
}) {
  const [saved, setSaved] = useState(initiallySaved);
  const [applied, setApplied] = useState(initiallyApplied);
  const [applying, setApplying] = useState(intent === 'apply' && !canManage && !closed && !initiallyApplied && !applyUrl);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const applyButton = useRef<HTMLButtonElement>(null);
  const visit = attribution && !canManage && !closed ? JSON.stringify(attribution) : '';
  useEffect(() => {
    if (visit) void api(`jobs/${id}/company-visit`,{ method: 'POST', body: visit }).catch(() => {});
  }, [id,visit]);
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
      {applied ? <Link className="button primary" href="/jobs?tab=applications">View application</Link> :
        !canManage && !closed && (applyUrl ? <a className="button primary" href={applyUrl} target="_blank" rel="noreferrer">Apply on employer website</a> :
          <button className="button primary" ref={applyButton} onClick={() => setApplying(true)}>Apply on Linkedup Pro</button>)}
      <button type="button" className="button secondary" disabled={saving || (closed && !saved)} onClick={() => void save()} aria-pressed={saved}>
        <Bookmark aria-hidden="true" size={16} fill={saved ? 'currentColor' : 'none'} />{saved ? 'Saved' : 'Save job'}
      </button>
      {!closed && <CopyPublicLink path={`/jobs/${id}`} />}
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {intent === 'save' && !saved && !closed && <p className="guest-action-note">Select Save job to add this role to your saved jobs.</p>}
    {!initiallyApplied && applied && <p role="status" className="form-status">Application submitted.</p>}
    {applying && <PublicJobApplication id={id} attribution={attribution} questions={questions} close={closeApplication} submitted={() => { setApplied(true); setApplying(false); }} />}
  </>;
}

export function MemberJobOptions({ id, companyId, canManage, shareable = true }: { id: number; companyId: number | null; canManage: boolean; shareable?:boolean }) {
  const mutation = useApiMutation();
  const [alert, setAlert] = useState(false);
  return <div className="job-listing-actions">
    {shareable && <Link className="text-link" href={`/jobs?share=${id}`}>Share to feed</Link>}
    {canManage ? <Link className="text-link" href={`/jobs?tab=manage&edit=${id}`}>Edit listing</Link> : <>
      {companyId && (alert ? <span className="form-status" role="status">Company job alert created.</span> :
        <button type="button" className="text-link" disabled={mutation.busy} onClick={async () => {
          if (await mutation.save('job-alerts', { companyId })) setAlert(true);
        }}>Alert me about company jobs</button>)}
      <ReportAction label="Report listing" path={`reports/job/${id}`} />
    </>}
    {mutation.error && <p className="form-error" role="alert">{mutation.error}</p>}
  </div>;
}

function PublicJobApplication({ id, questions, attribution, close, submitted }: {
  id: number; questions: string[]; attribution?: CompanyJobAttribution; close: () => void; submitted: () => void;
}) {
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
      const query = attribution ? `?${companyJobQuery(attribution)}` : '';
      await api(`jobs/${id}/apply${query}`, { method: 'POST', body: applicationData(new FormData(event.currentTarget),questions) });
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
