'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { MapPin, MessageCircle } from 'lucide-react';
import { Avatar, Dialog, PersonAction, ProjectItem } from './components';
import { useApiResource } from './api-resource';
import { sendAnalyticsEvent } from './analytics-events';
import { splitSkills } from './ai-data';
import { InlineAiDraft } from './ai-draft';
import { api, type Action, type Dashboard, type Job, type Person, type Project } from './data';
import { JobListingFields } from './job-listing-fields';
import { ProfileCertificates } from './learning-view';
import { ProfileService } from './services-view';
import { ProfileRecords } from './profile-records';
import { FeedComposer } from './feed-composer';
import { ReportAction } from './platform-report';
import type { Modal } from './views';

const titles = { profile: 'Edit profile', project: 'Add a project', newJob: 'Post a job', editJob: 'Edit listing',
  report: 'Report post', person: 'Member profile', demo: 'Switch demo account' };
const forms = {
  profile: { path: 'profile', method: 'PATCH', done: 'Profile updated', submit: 'Save profile' },
  project: { path: 'projects', method: 'POST', done: 'Project added', submit: 'Add project' },
  newJob: { path: 'jobs', method: 'POST', done: 'Job published', submit: 'Publish job' }
} as const;

export function WorkDialog({ modal, dashboard, action, close, switchDemo, goMessages, error }: {
  modal: Exclude<Modal, { kind: 'job' }>; dashboard: Dashboard; action: Action; close: () => void;
  switchDemo: (value: string) => Promise<void>; goMessages: (id: string) => void; error?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [following, setFollowing] = useState(modal.kind === 'person' && Boolean(modal.network?.following));
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectError, setProjectError] = useState(false);
  const [loadedJob, setLoadedJob] = useState<Job | null>(null);
  const [jobError, setJobError] = useState('');
  const formRef = useRef<HTMLFormElement>(null);
  const profileField = modal.kind === 'profile' ? modal.focus : undefined;
  const profileFocus = useRef<HTMLInputElement | HTMLTextAreaElement>(null);
  function setProfileFocus(field: HTMLInputElement | HTMLTextAreaElement | null) { profileFocus.current = field; }
  const me = dashboard.me;
  const jobId = modal.kind === 'editJob' ? modal.id : null;
  const dashboardJob = dashboard.jobs.find((item) => item.id === jobId);
  const job = dashboardJob ?? (loadedJob?.id === jobId ? loadedJob : null);
  const dashboardPerson = modal.kind === 'person' ? dashboard.people.find((item) => item.id === modal.id) : undefined;
  const { snapshot: member, refresh: refreshMember } = useApiResource<Person>(modal.kind === 'person' && !dashboardPerson ? `profiles/${encodeURIComponent(modal.id)}` : null, dashboard.notifications[0]?.id);
  const person = dashboardPerson ?? (member && 'data' in member ? member.data : undefined);

  function draftContext(fields: [name: string, label?: string][]) {
    if (!formRef.current) return '';
    const data = new FormData(formRef.current);
    return fields.flatMap(([name, label]) => {
      const value = String(data.get(name) ?? '').trim();
      return value ? [label ? `${label}: ${value}` : value] : [];
    }).join('\n');
  }

  function applyDraft(name: string, value: string) {
    const field = formRef.current?.elements.namedItem(name);
    if (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) {
      field.value = value;
      field.focus();
    }
  }

  useEffect(() => {
    if (!jobId || dashboardJob) return;
    const controller = new AbortController();
    void api<Job>(`jobs/${jobId}`, { signal: controller.signal }).then(setLoadedJob).catch((failure) => {
      if (!controller.signal.aborted) setJobError((failure as Error).message);
    });
    return () => controller.abort();
  }, [jobId, dashboardJob]);

  useEffect(() => {
    if (!person?.id) return;
    sendAnalyticsEvent('profile', { id: person.id });
    let active = true;
    api<Project[]>(`profiles/${person.id}/projects`).then((result) => { if (active) setProjects(result); })
      .catch(() => { if (active) setProjectError(true); });
    return () => { active = false; };
  }, [person?.id]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    const form = new FormData(event.currentTarget);
    const fields: Record<string, unknown> = Object.fromEntries(form);
    if (modal.kind === 'profile') fields.skills = splitSkills(form.get('skills'));
    if (modal.kind === 'project') fields.isPublic = fields.visibility === 'public';
    if (modal.kind === 'newJob' || modal.kind === 'editJob') {
      fields.screeningQuestions = form.getAll('screeningQuestion');
      fields.interviewStages = String(form.get('interviewStages') ?? '').split(/\r?\n/).map((stage) => stage.trim()).filter(Boolean);
      fields.salaryMin = fields.salaryMin === '' ? null : Number(fields.salaryMin);
      fields.requiredSkills = splitSkills(form.get('requiredSkills'));
      fields.publiclyListed = form.has('publiclyListed');
      if (modal.kind === 'newJob' && modal.company) fields.companyId = modal.company.id;
      if (modal.kind === 'editJob' && await action(`jobs/${modal.id}/listing`, fields, 'Listing updated', 'PATCH')) close();
    }
    if (modal.kind === 'report' && await action(`posts/${modal.id}/report`, fields, 'Report submitted')) close();
    if (modal.kind in forms) {
      const entry = forms[modal.kind as keyof typeof forms];
      if (await action(entry.path, fields, entry.done, entry.method)) close();
    }
    setBusy(false);
  }

  if (modal.kind === 'create') return <FeedComposer dashboard={dashboard} draft={modal.draft} jobId={modal.jobId} initial={modal.initial}
    action={action} close={close} error={error} />;
  if (modal.kind === 'demo') return <Dialog title={titles.demo} close={close} error={error}>
    <div className="demo-options">{[
      { id: 'alex', name: 'Alex Morgan', headline: 'Candidate and product designer' },
      { id: 'maya', name: 'Maya Chen', headline: 'Project reviewer and moderator' },
      { id: 'jordan', name: 'Jordan Lee', headline: 'Hiring manager at Forma' }
    ].map((item) => <button className="demo-option" key={item.id} disabled={busy} onClick={async () => {
      setBusy(true); await switchDemo(item.id); setBusy(false);
    }}><Avatar person={{ ...item, image: `/images/${item.id}.jpg` }} size={41} /><span><strong>{item.name}</strong><small>{item.headline}</small></span></button>)}</div>
  </Dialog>;
  if (modal.kind === 'person' && !person) return <Dialog title={titles.person} close={close} error={member && 'error' in member ? member.error : error}>
    {!member && <p className="muted" role="status">Loading member profile…</p>}
  </Dialog>;
  if (modal.kind === 'person' && person) return <Dialog title={titles.person} close={close} error={error}>
    <div className="member-summary"><Avatar person={person} size={65} /><div><h3>{person.name}</h3><p>{person.headline}</p>
      {person.location && <small><MapPin size={15} /> {person.location}</small>}</div></div>
    {modal.network && modal.network.suggestionReasons.length > 0 && <ul className="network-reasons" aria-label="Why suggested">
      {modal.network.suggestionReasons.map((reason) => <li key={reason}>{reason}</li>)}
    </ul>}
    {person.about && <p className="body-copy">{person.about}</p>}
    <div className="button-row"><PersonAction person={person} action={async (...args) => {
      const submit = person.connection === 'none' ? modal.network?.requestConnection ?? action : action;
      const ok = await submit(...args);
      if (ok && !dashboardPerson) refreshMember();
      return ok;
    }} />
      <button className="button primary" onClick={() => goMessages(person.id)}><MessageCircle size={17} /> {person.connection === 'connected' ? 'Message' : 'InMail'}</button>
      {modal.network && <button className="button secondary" type="button" disabled={busy} onClick={async () => {
        const follow = modal.network?.follow;
        if (!follow) return;
        setBusy(true);
        try { if (await follow(!following)) setFollowing(!following); }
        finally { setBusy(false); }
      }}>{following ? 'Unfollow' : 'Follow'}</button>}
      {modal.network?.requestIntro && person.connection === 'none' && <button className="button secondary" type="button" onClick={() => {
        close();
        modal.network?.requestIntro?.();
      }}>Request intro</button>}
    </div>
    <ProfileRecords key={person.id} id={person.id} viewer={me.id} action={action} connected={person.connection === 'connected'} close={close} />
    {projectError && <p className="muted">Projects couldn’t be loaded.</p>}
    {projects.length > 0 && <div className="member-projects"><h3>Projects</h3>{projects.map((project) => <ProjectItem key={project.id} project={project} />)}</div>}
    <ProfileCertificates profileId={person.id} close={close} />
    <ProfileService memberId={person.id} close={close} />
    <ReportAction label="Report member" path={`reports/member/${encodeURIComponent(person.id)}`} nested />
  </Dialog>;
  if (jobId && !job) return <Dialog title={titles.editJob} close={close} error={jobError || error}>
    {!jobError && <p className="muted" role="status">Loading job…</p>}
  </Dialog>;
  if (job && (!job.canManage || job.closed)) return <Dialog title={titles.editJob} close={close} error="This listing is unavailable for editing.">{null}</Dialog>;
  const label = modal.kind === 'editJob' ? 'Save listing' : modal.kind === 'report' ? 'Submit report' :
    modal.kind in forms ? forms[modal.kind as keyof typeof forms].submit : '';
  return <Dialog title={titles[modal.kind]} close={close} error={error} initialFocus={profileField ? profileFocus : undefined}>
    <form className="field-form" ref={formRef} onSubmit={submit}>
      {modal.kind === 'profile' && <>
        <label>Full name<input autoFocus={!profileField} name="name" defaultValue={me.name} required maxLength={100} /></label>
        <label>Headline<input ref={profileField === 'headline' ? setProfileFocus : undefined}
          name="headline" defaultValue={me.headline} placeholder="Your role or area of expertise" maxLength={140} /></label>
        {me.aiAvailable && <InlineAiDraft task="headline" label="Suggest a headline" context={() => draftContext([['headline','Current headline'],['skills','Skills'],['about','About']])}
          apply={(value) => applyDraft('headline', value)} />}
        <label>Location<input name="location" defaultValue={me.location} maxLength={100} /></label>
        <label>About<textarea ref={profileField === 'about' ? setProfileFocus : undefined}
          name="about" defaultValue={me.about} rows={3} maxLength={2000} /></label>
        {me.aiAvailable && <InlineAiDraft task="profile" label="Draft profile summary" context={() => draftContext([['headline','Headline'],['skills','Skills'],['about','Current summary']])}
          apply={(value) => applyDraft('about', value)} />}
        <label>Skills<input ref={profileField === 'skills' ? setProfileFocus : undefined}
          name="skills" defaultValue={me.skills.join(', ')} placeholder="Separate skills with commas" /></label>
      </>}
      {modal.kind === 'project' && <>
        <label>Project title<input autoFocus name="title" placeholder="e.g. Field Notes research library" required maxLength={100} /></label>
        <label>Your contribution<textarea name="contribution" placeholder="What did you do, and what was the outcome?" required rows={3} maxLength={2000} /></label>
        <label>Link to your work <small>Optional</small><input type="url" name="url" placeholder="https://…" maxLength={2048} /></label>
        <label>Who can confirm your contribution? <small>Optional</small><select name="verifierId">
          <option value="">Choose a connection</option>{dashboard.people.filter((item) => item.connection === 'connected').map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
        </select></label>
        <label>Visibility<select name="visibility"><option value="public">Show on my profile</option><option value="private">Private unless I share it with an employer</option></select></label>
      </>}
      {(modal.kind === 'newJob' || modal.kind === 'editJob') && <>
        <JobListingFields listing={modal.kind === 'editJob' ? job : null} company={modal.kind === 'newJob' ? modal.company?.name : undefined} />
        {me.aiAvailable && <InlineAiDraft task="job-description" label="Draft job description with AI" context={() => draftContext([
          ['title','Role'],['workMode','Work arrangement'],['employmentType','Type'],['requiredSkills','Skills'],['description','Responsibilities and notes']
        ])} apply={(value) => applyDraft('description', value)} />}
      </>}
      {modal.kind === 'report' && <label>Reason<select autoFocus name="reason" defaultValue="" required>
        <option value="" disabled>Select a reason</option>
        {['Spam', 'Harassment', 'Fraud or impersonation', 'Inappropriate content', 'Other'].map((reason) => <option key={reason}>{reason}</option>)}
      </select></label>}
      {label && <div className="dialog-footer"><button type="button" className="button secondary" onClick={close}>Cancel</button>
        <button className="button primary" disabled={busy}>{busy ? 'Saving…' : label}</button></div>}
    </form>
  </Dialog>;
}
