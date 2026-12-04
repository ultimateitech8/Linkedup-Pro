'use client';

import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { BadgeCheck, Download, ExternalLink, MessageCircle, Users } from 'lucide-react';
import { useApiMutation, useApiResource } from './api-resource';
import { Avatar, Dialog, Empty, ResumeLink } from './components';
import { day, type Action, type Dashboard, type Hiring, type Job, type ScreeningAnswer } from './data';
import { jobPageHref } from './public-data';
import type { Modal } from './views';

const stages = ['Submitted','In review','Shortlisted','Interview','Offer','Hired','Not selected','Role closed'];

export function ScreeningAnswers({ answers }: { answers: ScreeningAnswer[] }) {
  if (!answers.length) return null;
  return <details className="hiring-answers"><summary>Screening answers</summary>
    <dl>{answers.map(({ question,answer }) => <div key={question}><dt>{question}</dt><dd>{answer}</dd></div>)}</dl>
  </details>;
}

export function HiringWorkspace({ dashboard, action, show }: {
  dashboard: Dashboard; action: Action; show: (modal: Modal) => void;
}) {
  const [selected, setSelected] = useState<number>();
  const id = Number(useSearchParams().get('company'));
  const company = Number.isSafeInteger(id) && id > 0 ? id : undefined;
  const owned = dashboard.jobs.filter((job) => job.canManage && (!company || job.companyId===company));
  const job = owned.find((item) => item.id===selected) ?? owned[0];
  if (!job) return <Empty title={company ? 'No jobs to manage at this company' : 'You haven’t posted a job'}>Publish a listing to manage its applicants.</Empty>;
  return <div className="column-stack">
    {company && <Link className="text-link" href={`/companies/${company}`}>Back to {job.company}</Link>}
    <label className="card hiring-job-picker"><strong>Hiring workspace</strong><select aria-label="Choose a job to manage" value={job.id}
      onChange={(event) => setSelected(Number(event.target.value))}>
      {owned.map((item) => <option key={item.id} value={item.id}>{item.title} · {item.company}{item.closed ? ' (Closed)' : item.publicationStatus==='pending' ? ' (In review)' : item.publicationStatus==='changes_requested' ? ' (Changes requested)' : ''}</option>)}
    </select></label>
    <HiringRole key={job.id} job={job} applications={dashboard.hiring.filter((item) => item.jobId===job.id)}
      action={action} show={show} ai={dashboard.me.aiAvailable} />
  </div>;
}

function HiringRole({ job, applications, action, show, ai }: {
  job: Job; applications: Hiring[]; action: Action; show: (modal: Modal) => void; ai: boolean;
}) {
  const [panel, setPanel] = useState<'pipeline'|'discover'|'pool'>('pipeline');
  const [stage, setStage] = useState('All stages');
  const [query, setQuery] = useState('');
  const [notes, setNotes] = useState<Hiring>();
  const visible = applications.filter((item) => (stage==='All stages' || item.status===stage)
    && item.applicant.toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <section className="card content-card hiring-role">
      <div className="section-heading"><div><h2>{job.title}</h2><p className="muted">{job.company} · {applications.length} {applications.length===1 ? 'applicant' : 'applicants'}</p></div>
        {job.closed && <span className="status">{job.hiddenByModeration ? 'Hidden by moderation' : 'Closed'}</span>}
        {!job.closed && job.publicationStatus==='pending' && <span className="status violet">In publication review</span>}
        {!job.closed && job.publicationStatus==='changes_requested' && <span className="status violet">Changes requested</span>}
      </div>
      {job.publicationNote && <p className="body-copy">{job.publicationNote}</p>}
      <div className="button-row">
        <Link className="button secondary compact" href={jobPageHref(job.id,'manage')} prefetch={false}>View listing</Link>
        {!job.closed && <button className="button secondary compact" onClick={() => show({ kind: 'editJob', id: job.id })}>{job.publicationStatus==='changes_requested' ? 'Edit and resubmit' : 'Edit listing'}</button>}
        {!job.closed && job.companyId && (!job.publicationStatus || job.publicationStatus==='published') && <Link className="button secondary compact"
          href={`/advertising?new=1&company=${job.companyId}&job=${job.id}`}>Promote listing</Link>}
        {applications.length>0 && <a className="button secondary compact" href={`/api/hiring/jobs/${job.id}/export`} download><Download size={16} /> Applicants CSV</a>}
        {!job.closed && <button className="button secondary compact" onClick={() => {
          if (window.confirm('Close this listing and notify its applicants?')) void action(`jobs/${job.id}/close`,undefined,'Job closed');
        }}>Close listing</button>}
      </div>
    </section>
    <div className="filter-tabs" aria-label="Hiring workspace sections">
      <button aria-pressed={panel==='pipeline'} onClick={() => setPanel('pipeline')}>Applicants</button>
      <button aria-pressed={panel==='discover'} onClick={() => setPanel('discover')}>Find candidates</button>
      <button aria-pressed={panel==='pool'} onClick={() => setPanel('pool')}>Talent pool</button>
    </div>
    {panel==='pipeline' ? <section className="card content-card">
      <div className="section-heading"><h2>Applicant pipeline</h2></div>
      <div className="hiring-pipeline" aria-label="Filter by hiring stage">
        <button className="status" aria-pressed={stage==='All stages'} onClick={() => setStage('All stages')}>All stages <b>{applications.length}</b></button>
        {stages.map((name) => <button key={name} className="status" aria-pressed={stage===name} onClick={() => setStage(name)}>
          {name} <b>{applications.filter((item) => item.status===name).length}</b></button>)}
      </div>
      <label className="hiring-applicant-filter"><span className="sr-only">Search applicants</span>
        <input placeholder="Search applicants by name" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      {!visible.length && <p className="muted">{applications.length ? 'No applicants match these filters.' : 'Applications will appear here as candidates apply.'}</p>}
      {visible.map((item) => <article className="candidate hiring-applicant" key={item.id}>
        <div className="candidate-details"><a className="text-link" href={`#member?person=${encodeURIComponent(item.applicantId)}`}>{item.applicant}</a>
          {item.note && <p className="candidate-note">{item.note}</p>}
          <ResumeLink application={item} />
          <ScreeningAnswers answers={item.screeningAnswers} />
          {item.project && <div className="candidate-project"><strong>{item.project.title}</strong>
            {item.project.verified && <BadgeCheck className="verified-icon" size={17} aria-label="Confirmed project" />}<p>{item.project.contribution}</p>
            {item.project.url && <a className="text-link" href={item.project.url} target="_blank" rel="noreferrer">View work <ExternalLink size={13} /></a>}
          </div>}
          <div className="button-row">
            <Link className="button secondary compact" href={`/messages?person=${encodeURIComponent(item.applicantId)}&application=${item.id}`}><MessageCircle size={16} /> Message applicant</Link>
            <button className="button secondary compact" onClick={() => setNotes(item)}>Team notes</button>
          </div>
        </div>
        <select aria-label={`Update status for ${item.applicant}`} value={item.status} disabled={job.closed}
          onChange={(event) => void action(`applications/${item.id}`,{ status: event.target.value },'Application status updated','PATCH')}>
          {stages.map((name) => <option key={name} disabled={name==='Submitted' || name==='Role closed'}>{name}</option>)}
        </select>
      </article>)}
    </section> : <CandidateDiscovery key={panel} job={job} view={panel} show={show} ai={ai} />}
    {notes && <TeamNotes applicant={notes} close={() => setNotes(undefined)} />}
  </>;
}

type Note = { id: number; author: string | null; body: string; createdAt: string };
function TeamNotes({ applicant, close }: { applicant: Hiring; close: () => void }) {
  const endpoint = `hiring/applications/${applicant.id}/notes`;
  const { snapshot, refresh } = useApiResource<Note[]>(endpoint);
  const mutation = useApiMutation();
  const [text, setText] = useState('');
  return <Dialog title={`Team notes · ${applicant.applicant}`} close={close}
    error={mutation.error || (snapshot && 'error' in snapshot ? snapshot.error : '')}>
    <p className="muted">Visible to managers of this listing.</p>
    {snapshot && 'data' in snapshot && <ul className="hiring-notes">{snapshot.data.map((note) => <li key={note.id}>
      <div><strong>{note.author || 'Former member'}</strong><small>{day(note.createdAt)}</small></div><p>{note.body}</p>
    </li>)}</ul>}
    <form className="field-form" onSubmit={async (event) => {
      event.preventDefault();
      if (await mutation.save(endpoint,{ text })) { setText(''); refresh(); }
    }}>
      <label>Private team note<textarea rows={3} maxLength={1600} value={text} onChange={(event) => setText(event.target.value)} required /></label>
      <button className="button primary" disabled={!text.trim() || mutation.busy}>Add team note</button>
    </form>
  </Dialog>;
}

type Candidate = {
  id: string; name: string; image: string | null; headline: string; location: string; skills: string[];
  careerStatus: string; pooled: boolean; matchedSkills: number; hasVerifiedWork: boolean;
};
type CandidateSearch = { q: string; skill: string; location: string };
function CandidateDiscovery({ job, view, show, ai }: { job: Job; view: 'discover' | 'pool'; show: (modal: Modal) => void; ai: boolean }) {
  const [query, setQuery] = useState('');
  const [fields, setFields] = useState<CandidateSearch>({ q: '', skill: '', location: '' });
  const [brief, setBrief] = useState('');
  const [page, setPage] = useState(1);
  const mutation = useApiMutation();
  const { snapshot, refresh } = useApiResource<{ candidates: Candidate[]; more: boolean }>(
    `hiring/jobs/${job.id}/candidates?view=${view}&page=${page}${query ? '&'+query : ''}`);
  const result = snapshot && 'data' in snapshot ? snapshot.data : undefined;
  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const params = new URLSearchParams();
    for (const [key,value] of Object.entries(fields)) if (value.trim()) params.set(key,value.trim());
    setQuery(params.toString()); setPage(1);
  }
  return <section className="card content-card">
    <div className="section-heading"><div><h2>{view==='discover' ? 'Find candidates' : 'Talent pool'}</h2>
      <p className="muted">{view==='discover' ? 'Members who opted into recruiter search, ranked by matching skills.' : 'Candidates saved by your hiring team for this role.'}</p></div>
      <span className="tile-icon"><Users size={19} /></span></div>
    {view==='discover' && ai && <details className="candidate-brief"><summary>Suggest filters with AI</summary>
      <form className="field-form" onSubmit={async (event) => {
        event.preventDefault();
        const suggested = await mutation.save<CandidateSearch>(`hiring/jobs/${job.id}/search-suggestions`,{ brief });
        if (suggested) setFields(suggested);
      }}>
        <label>Search brief<input maxLength={500} minLength={5} value={brief} required onChange={(event) => setBrief(event.target.value)}
          placeholder="e.g. A designer in Mumbai with Figma experience" /></label>
        <button className="button secondary" disabled={mutation.busy || brief.trim().length<5}>Suggest filters</button>
      </form>
    </details>}
    <form className="candidate-search" onSubmit={search}>
      <label>Keyword<input name="q" maxLength={100} placeholder="Name, headline or skill" value={fields.q}
        onChange={(event) => setFields({ ...fields, q: event.target.value })} /></label>
      <label>Skill<input name="skill" maxLength={50} placeholder="e.g. Figma" value={fields.skill}
        onChange={(event) => setFields({ ...fields, skill: event.target.value })} /></label>
      <label>Location<input name="location" maxLength={100} value={fields.location}
        onChange={(event) => setFields({ ...fields, location: event.target.value })} /></label>
      <button className="button secondary">Search candidates</button>
    </form>
    {(mutation.error || (snapshot && 'error' in snapshot && snapshot.error)) &&
      <p className="form-error" role="alert">{mutation.error || (snapshot && 'error' in snapshot && snapshot.error)}</p>}
    {result && !result.candidates.length && <p className="muted">No matching candidates.</p>}
    {result?.candidates.map((candidate) => <article className="hiring-candidate" key={candidate.id}>
      <Avatar person={candidate} size={42} />
      <div className="candidate-details"><a className="text-link" href={`#member?person=${encodeURIComponent(candidate.id)}`}>{candidate.name}</a>
        <p className="muted">{[candidate.headline,candidate.location].filter(Boolean).join(' · ')}</p>
        <div className="skill-list">
          {candidate.matchedSkills>0 && <span className="status violet">{candidate.matchedSkills} matching {candidate.matchedSkills===1 ? 'skill' : 'skills'}</span>}
          {candidate.hasVerifiedWork && <span className="status">Confirmed project</span>}
          {candidate.careerStatus==='open-to-work' && <span className="status">Open to work</span>}
        </div>
        {!!candidate.skills.length && <small>{candidate.skills.join(', ')}</small>}
        <div className="button-row"><Link href={`/messages?person=${encodeURIComponent(candidate.id)}`} className="button secondary compact">Message</Link>
          <button className="button secondary compact" disabled={mutation.busy} onClick={async () => {
            if (await mutation.save(`hiring/jobs/${job.id}/talent`,{ member: candidate.id, saved: !candidate.pooled },'PATCH')) refresh();
          }}>{candidate.pooled ? 'Remove from talent pool' : 'Save to talent pool'}</button></div>
      </div>
    </article>)}
    {(page>1 || result?.more) && <div className="button-row"><button className="button secondary" disabled={page===1} onClick={() => setPage(page-1)}>Previous</button>
      <button className="button secondary" disabled={!result?.more} onClick={() => setPage(page+1)}>Next</button></div>}
  </section>;
}
