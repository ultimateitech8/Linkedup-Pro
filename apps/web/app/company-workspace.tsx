'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { BadgeCheck, Bell, BriefcaseBusiness, Camera, Clock, MessageSquare, Plus, Search, SlidersHorizontal } from 'lucide-react';
import { useApiMutation, useApiResource } from './api-resource';
import { Avatar, Dialog, Empty, JobListItem } from './components';
import { day, type Action, type Dashboard } from './data';
import { companyPermissions, companySizes, type CompanyDetail, type CompanyMember, type CompanyPage, type CompanyPermission, type CompanyResponse, type TeamProject } from './company-data';
import { salaryCurrencies, workModes } from './job-listing-fields';
import { companyJobHref } from './public-data';

type DirectoryPage = { items: CompanyPage[]; next: number | null };

export function CompanyDirectory({ view, revision, card }: {
  view: 'discover'|'following'|'managed'; revision: number; card: (company:CompanyPage) => React.ReactNode;
}) {
  const params = useSearchParams();
  const defaults = new URLSearchParams();
  for (const [key, limit] of Object.entries({ q:120, industry:80, location:120, size:40 })) {
    const value = params.get(key)?.trim().slice(0,limit);
    if (value) defaults.set(key,value);
  }
  for (const key of ['verified','hiring']) if (params.get(key) === 'yes') defaults.set(key,'yes');
  const query = defaults.toString();
  const requestedOffset = Number(params.get('offset'));
  const offset = Number.isInteger(requestedOffset) && requestedOffset > 0 && requestedOffset <= 100_000 ? requestedOffset : 0;
  const [filters,setFilters] = useState(() => [...defaults.keys()].some((key) => key !== 'q'));
  const path = `companies/directory?view=${view}&offset=${offset}${query ? '&'+query : ''}`;
  const { snapshot, refresh } = useApiResource<DirectoryPage>(path,revision);

  function navigate(values: URLSearchParams, offset = 0) {
    if (view !== 'discover') values.set('tab',view);
    if (offset) values.set('offset',String(offset));
    const href = values.size ? '/companies?' + values.toString() : '/companies';
    if (window.location.pathname + window.location.search !== href) window.history.pushState(null,'',href);
  }

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new URLSearchParams();
    for (const [name,value] of new FormData(event.currentTarget)) {
      if (typeof value === 'string' && value.trim()) values.set(name,value.trim());
    }
    navigate(values);
  }

  return <div className="company-directory">
    <form className="card company-search-panel" key={query} onSubmit={search}>
      <div className="company-search-row">
        <label><span className="sr-only">Search companies</span><input name="q" type="search" maxLength={120} defaultValue={defaults.get('q') ?? ''} placeholder="Company name, industry, or city" /></label>
        <button className="button secondary" type="button" aria-expanded={filters} onClick={() => setFilters(!filters)}>
          <SlidersHorizontal size={16} /> Filters
        </button>
        <button className="button primary"><Search size={17} /> Search</button>
      </div>
      <div className="company-search-filters" hidden={!filters}>
        <label>Industry<input name="industry" maxLength={80} defaultValue={defaults.get('industry') ?? ''} /></label>
        <label>Location<input name="location" maxLength={120} defaultValue={defaults.get('location') ?? ''} /></label>
        <label>Company size<select name="size" defaultValue={defaults.get('size') ?? ''}><option value="">Any size</option>{companySizes.map((size) => <option key={size}>{size}</option>)}</select></label>
        <label className="guest-check"><input type="checkbox" name="verified" value="yes" defaultChecked={defaults.has('verified')} /> Verified domain</label>
        <label className="guest-check"><input type="checkbox" name="hiring" value="yes" defaultChecked={defaults.has('hiring')} /> Hiring now</label>
        <button type="button" className="text-link" onClick={(event) => { event.currentTarget.form?.reset(); navigate(new URLSearchParams()); }}>Clear filters</button>
      </div>
    </form>
    {!snapshot ? <div className="job-list-more" role="status"><div className="loading-indicator" /><span className="sr-only">Loading companies…</span></div> :
      'error' in snapshot ? <div role="alert"><p className="form-error">{snapshot.error}</p><button type="button" className="text-link" onClick={refresh}>Try again</button></div> :
      snapshot.data.items.length ? <div className="company-grid">{snapshot.data.items.map(card)}</div> : <Empty title={query ? 'No matching companies' :
        view === 'following' ? 'No followed companies' : view === 'managed' ? 'No managed companies' : 'No companies yet'} />}
    {(offset>0 || (snapshot && 'data' in snapshot && snapshot.data.next !== null)) && <div className="button-row">
      <button className="button secondary" type="button" disabled={!offset} onClick={() => navigate(defaults,Math.max(0,offset-24))}>Previous</button>
      <button className="button secondary" type="button" disabled={!snapshot || 'error' in snapshot || snapshot.data.next === null}
        onClick={() => { if (snapshot && 'data' in snapshot && snapshot.data.next !== null) navigate(defaults,snapshot.data.next); }}>Next</button>
    </div>}
  </div>;
}

export function CompanyJobList({ detail, dashboard, run, manageJobs, postJob, busy, management = false }: {
  detail: CompanyDetail; dashboard: Dashboard; run: Action; manageJobs: () => void; postJob: () => void;
  busy: boolean; management?: boolean;
}) {
  const [mode,setMode] = useState('');
  const [salary,setSalary] = useState('');
  const [currency,setCurrency] = useState('INR');
  const [saving,setSaving] = useState<number>();
  const [notice,setNotice] = useState('');
  const alert = useApiMutation();
  const { company } = detail;
  const candidate = !management && !company.permissions.hiring;
  const { snapshot: alerts, refresh: refreshAlerts } = useApiResource<{
    id:number; companyId:number | null; q:string; location:string; mode:string; type:string;
  }[]>(candidate ? 'job-alerts' : null);
  const currentAlert = alerts && 'data' in alerts ? alerts.data.find((item) =>
    item.companyId === company.id && !item.q && !item.location && !item.mode && !item.type) : undefined;
  const jobs = detail.jobs.filter((job) => (!mode || mode === job.workMode) &&
    (!salary || (job.salaryMin !== null && job.salaryCurrency === currency && job.salaryMin >= Number(salary))));
  return <div className="column-stack">
    <div className="section-heading group-section-heading"><h2>Open jobs</h2><div className="company-row-actions">
      {management ? <>
        <button className="button secondary compact" onClick={manageJobs}>Manage applicants</button>
        <button className="button primary compact" onClick={postJob}><Plus size={17} /> Post a job</button>
      </> : candidate && <>
        <button className="button secondary compact" type="button" aria-pressed={Boolean(currentAlert)}
          disabled={alert.busy || !alerts || 'error' in alerts} onClick={async () => {
            setNotice('');
            const saved = currentAlert ? await alert.save(`job-alerts/${currentAlert.id}`,{},'DELETE') :
              await alert.save('job-alerts',{companyId:company.id});
            if (saved) { setNotice(currentAlert ? 'Job alert turned off.' : 'Job alert created.'); refreshAlerts(); }
          }}><Bell size={16} /> {currentAlert ? 'Job alert on' : 'Create job alert'}</button>
        <button className="button primary compact" type="button" disabled={busy} aria-pressed={detail.interested} onClick={() =>
          void run(`companies/${company.id}/interest`,{ active:!detail.interested },detail.interested ? 'Interest withdrawn' : 'Interest shared privately')}>
          {detail.interested ? 'Withdraw interest' : 'I’m interested'}
        </button>
      </>}
    </div></div>
    {candidate && <p className="muted">Interest is shared privately with the hiring team.</p>}
    {notice && <p className="form-status" role="status">{notice}</p>}
    {alerts && 'error' in alerts && <p className="form-error" role="alert">{alerts.error} <button className="text-link" onClick={refreshAlerts}>Try again</button></p>}
    {alert.error && <p className="form-error" role="alert">{alert.error}</p>}
    {detail.response && <CompanyHiringHistory history={detail.response} />}
    <div className="card company-search-filters">
      <label>Work mode<select value={mode} onChange={(event) => setMode(event.target.value)}><option value="">Any</option>{workModes.map((value) => <option key={value}>{value}</option>)}</select></label>
      <label>Annual minimum<input type="number" min={0} value={salary} placeholder="Any amount" onChange={(event) => setSalary(event.target.value)} /></label>
      <label>Currency<select value={currency} onChange={(event) => setCurrency(event.target.value)}>{salaryCurrencies.map((value) => <option key={value}>{value}</option>)}</select></label>
    </div>
    {jobs.length ? <div className="jobs-grid">{jobs.map((job) => <JobListItem key={job.id} job={job} saving={saving===job.id}
      companySource={!management ? { source: 'jobs' } : undefined}
      application={dashboard.applications.find((item) => item.jobId===job.id)} save={async () => {
        setSaving(job.id);
        try { await run(`jobs/${job.id}/save`,{ active:!job.saved },job.saved ? 'Job removed from saved' : 'Job saved'); }
        finally { setSaving(undefined); }
      }} />)}</div> : <Empty title={detail.jobs.length ? 'No matching roles' : 'No open roles'} />}
  </div>;
}

const lifeFields = { benefits: 'Benefits', workPolicy: 'Flexible work policy', hiringProcess: 'Hiring process and interview stages', employeeStories: 'Employee stories' } as const;
export function CompanyHiringHistory({ history }: { history: CompanyResponse }) {
  return <section className="card content-card company-hiring-response"><Clock size={20} aria-hidden="true" /><div><h3>Company response history</h3>
    <p>{history.responseRate}% received a hiring update{history.medianHours !== null && ` · Median first response ${history.medianHours} hours`}.</p>
    <small>Based on {history.sampleSize} Linkedup Pro applications submitted 14 to 90 days ago.</small></div></section>;
}

export function CompanyLife({ detail, refresh, management = false }: { detail: CompanyDetail; refresh: () => void; management?: boolean }) {
  const [editing,setEditing] = useState(false);
  const mutation = useApiMutation();
  const { company, life, photos } = detail;
  const fields = Object.entries(lifeFields) as [keyof typeof lifeFields,string][];
  const filled = fields.filter(([field]) => life[field]);
  return <div className="column-stack">
    <div className="section-heading"><h2>Life at {company.name}</h2>
      {management && <button type="button" className="button secondary compact" onClick={() => setEditing(true)}>Edit Life page</button>}</div>
    {company.culture && <section className="card content-card"><h3>Culture</h3><p className="body-copy">{company.culture}</p></section>}
    {filled.length > 0 && <div className="company-life-grid">{filled.map(([field,label]) =>
      <section className="card content-card" key={field}><h3>{label}</h3><p className="body-copy">{life[field]}</p></section>)}</div>}
    {photos.length > 0 && <div className="company-photo-grid">{photos.map((photo) => <figure key={photo.id}>
      <img src={`/api/companies/${company.id}/life/photos/${photo.id}`} alt={photo.alt} loading="lazy" />
      {management && <button type="button" className="text-link" disabled={mutation.busy} onClick={async () => {
        if (await mutation.save(`companies/${company.id}/life/photos/${photo.id}`,{},'DELETE')) refresh();
      }}>Remove photo</button>}
    </figure>)}</div>}
    {!company.culture && !filled.length && !photos.length && <Empty title="This company hasn’t added its Life page yet" />}
    {management && photos.length<8 && <form className="card content-card field-form" onSubmit={async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      if (await mutation.save(`companies/${company.id}/life/photos`,new FormData(form))) { form.reset(); refresh(); }
    }}><h3>Team photos</h3><label>Photo<input name="photo" type="file" accept="image/png,image/jpeg,image/webp" required /></label>
      <label>Photo description<input name="alt" required maxLength={240} /></label>
      <button className="button secondary compact" disabled={mutation.busy}><Camera size={16} /> Add photo</button>
    </form>}
    {mutation.error && !editing && <p className="form-error" role="alert">{mutation.error}</p>}
    {editing && <Dialog title="Edit Life page" close={() => setEditing(false)} error={mutation.error}><form className="field-form" onSubmit={async (event) => {
      event.preventDefault();
      if (await mutation.save(`companies/${company.id}/life`,Object.fromEntries(new FormData(event.currentTarget)),'PATCH')) {
        setEditing(false); refresh();
      }
    }}>
      {fields.map(([field,label]) => <label key={field}>{label}<textarea name={field} rows={3} maxLength={field === 'employeeStories' ? 2400 : 2000} defaultValue={life[field]} /></label>)}
      <div className="dialog-footer"><button className="button primary" disabled={mutation.busy}>Save changes</button></div>
    </form></Dialog>}
  </div>;
}

export function TeamProjectCard({ project, showJob = true }: { project: TeamProject; showJob?: boolean }) {
  return <article className="card content-card company-team-project">
    <span className="status green"><BadgeCheck size={15} /> Confirmed by {project.verifier}</span>
    <h3>{project.title}</h3><p className="muted">{project.name}</p><p className="body-copy">{project.contribution}</p>
    <div className="company-row-actions">
      {project.url && /^https?:\/\//i.test(project.url) && <a className="text-link" href={project.url} target="_blank" rel="noreferrer">View work</a>}
      {showJob && project.jobId && <Link className="text-link" prefetch={false} href={companyJobHref(project.jobId,{ source: 'project', itemId: project.id })}>
        <BriefcaseBusiness size={15} /> {project.jobTitle || 'Related job'}</Link>}
    </div>
  </article>;
}

export function CompanyProjects({ detail, dashboard, refresh, management = false }: {
  detail: CompanyDetail; dashboard: Dashboard; refresh: () => void; management?: boolean;
}) {
  const { company, teamProjects } = detail;
  const mutation = useApiMutation();
  const path = `companies/${company.id}/team-projects`;
  const canReview = management && company.permissions.content;
  const { snapshot, refresh: updateQueue } = useApiResource<(TeamProject & { approved: boolean })[]>(canReview ? path : null);
  const [submitted, setSubmitted] = useState(false);
  const projects = management ? dashboard.projects.filter((item) => item.verifiedAt && item.isPublic) : [];
  const queue = snapshot && 'data' in snapshot ? snapshot.data : [];
  function changed() { updateQueue(); refresh(); }

  return <div className="column-stack">
    <h2>Verified team projects</h2>
    {teamProjects.length ? <div className="company-life-grid">{teamProjects.map((project) => <TeamProjectCard key={project.id} project={project} />)}</div> :
      <Empty title="No verified team projects yet" />}
    {projects.length>0 && <form className="card content-card field-form" onSubmit={async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      if (await mutation.save(path,{project:Number(new FormData(form).get('project'))})) { form.reset(); setSubmitted(true); changed(); }
    }}><h3>Submit a project for review</h3><label>Verified public project<select name="project" required defaultValue="">
      <option value="">Choose a project</option>{projects.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
    </select></label><button className="button secondary compact" disabled={mutation.busy}>Submit project</button>
      {submitted && <p className="form-status" role="status">Project submitted for review.</p>}
    </form>}
    {management && !projects.length && <section className="card content-card"><h3>Submit a project for review</h3>
      <p className="body-copy">Add a public project to your profile and have a collaborator confirm your contribution.</p>
      <Link className="text-link" href="/profile#featured-work">View your projects</Link></section>}
    {canReview && <section className="card content-card column-stack">
      <h3>Project reviews</h3>
      {!snapshot && <p className="muted">Loading project reviews…</p>}
      {snapshot && 'error' in snapshot && <p className="form-error" role="alert">{snapshot.error}</p>}
      {snapshot && 'data' in snapshot && !queue.length && <p className="muted">Submitted projects will appear here.</p>}
      {queue.map((item) => <form className="field-form company-project-review" key={`${item.id}:${item.jobId}`} onSubmit={async (event) => {
        event.preventDefault();
        const job = Number(new FormData(event.currentTarget).get('job')) || null;
        if (await mutation.save(`${path}/${item.id}`,{approve:true,job},'PATCH')) changed();
      }}>
        <strong>{item.title} · {item.name}</strong><small>{item.approved ? 'On company page' : 'Awaiting review'}</small>
        <p className="body-copy">{item.contribution}</p>
        <label>Link an open company job<select name="job" defaultValue={item.jobId ?? ''}>
          <option value="">No job linked</option>{detail.jobs.map((job) => <option key={job.id} value={job.id}>{job.title}</option>)}
        </select></label>
        <div className="company-row-actions">
          <button className="button primary compact" disabled={mutation.busy}>{item.approved ? 'Save job link' : 'Approve'}</button>
          <button type="button" className="button secondary compact" disabled={mutation.busy} onClick={async () => {
            if (await mutation.save(`${path}/${item.id}`,{ approve:false },'PATCH')) changed();
          }}>{item.approved ? 'Remove from page' : 'Decline'}</button>
        </div>
      </form>)}
    </section>}
    {mutation.error && <p className="form-error" role="alert">{mutation.error}</p>}
  </div>;
}

export function CompanyPermissions({ company, member, onChanged }: {
  company: CompanyPage; member: CompanyDetail['team'][number]; onChanged: () => void;
}) {
  const mutation = useApiMutation();
  return <details className="company-permissions"><summary>Page permissions</summary><form className="field-form" onSubmit={async (event) => {
    event.preventDefault();
    const permissions = new FormData(event.currentTarget).getAll('permission') as CompanyPermission[];
    if (await mutation.save(`companies/${company.id}/permissions/${encodeURIComponent(member.id)}`,{ permissions },'PATCH')) onChanged();
  }}>
    {companyPermissions.map((permission) => <label className="guest-check" key={permission}>
      <input name="permission" type="checkbox" value={permission} defaultChecked={member.permissions.includes(permission)} /> {permission}
    </label>)}
    <button className="button secondary compact" disabled={mutation.busy}>Save permissions</button>
    {mutation.error && <p className="form-error" role="alert">{mutation.error}</p>}
  </form></details>;
}

type Thread = { id:number; topic:string; member:string; own:boolean; preview:string; updatedAt:string };
type Conversation = { own:boolean; topic:string; member:string; messages: { id:number; body:string; asCompany:boolean; createdAt:string }[] };

export function CompanyInbox({ company, management, compose = false }: { company:CompanyPage; management: boolean; compose?: boolean }) {
  const [selected,setSelected] = useState<number>();
  const [writing,setWriting] = useState(compose);
  const mutation = useApiMutation();
  const path = `companies/${company.id}/inbox`;
  const { snapshot, refresh } = useApiResource<Thread[]>(`${path}?scope=${management ? 'company' : 'personal'}`,undefined,true);
  const { snapshot: thread, refresh: reload } = useApiResource<Conversation>(selected ? `${path}/${selected}` : null,undefined,!!selected);
  const list = snapshot && 'data' in snapshot ? snapshot.data : [];
  const conversation = thread && 'data' in thread ? thread.data : undefined;
  const Heading = management ? 'h2' : 'h1';

  return <div className="column-stack">
    <div className="section-heading"><Heading>{management ? 'Company inbox' : 'Messages to ' + company.name}</Heading>
      {!management && <button className="button primary compact" type="button" onClick={() => setWriting(true)}><MessageSquare size={16} /> New enquiry</button>}</div>
    {snapshot && 'error' in snapshot && <p className="form-error" role="alert">{snapshot.error}</p>}
    {!snapshot && <p className="muted" role="status">Loading messages…</p>}
    {snapshot && 'data' in snapshot && !list.length && <Empty title="No conversations yet" />}
    {list.length>0 && <div className="company-inbox-layout">
      <div className="card company-inbox-list">{list.map((item) => <button type="button" key={item.id} aria-pressed={selected === item.id} onClick={() => setSelected(item.id)}>
        <strong>{item.topic} · {item.own ? company.name : item.member}</strong>
        <small>{item.preview}</small>
      </button>)}</div>
      {selected && <section className="card content-card column-stack">
        {thread && 'error' in thread && <p className="form-error" role="alert">{thread.error}</p>}
        {!thread && <p className="muted" role="status">Loading conversation…</p>}
        {conversation && <><h3>{conversation.topic} · {conversation.own ? company.name : conversation.member}</h3>
          <ol className="company-messages">{conversation.messages.map((message) => <li key={message.id}>
            <strong>{message.asCompany ? company.name : conversation.member}</strong><small> {day(message.createdAt)}</small><p>{message.body}</p>
          </li>)}</ol>
          <form className="field-form" onSubmit={async (event) => {
            event.preventDefault();
            const form = event.currentTarget;
            if (await mutation.save(`${path}/${selected}`,Object.fromEntries(new FormData(form)))) { form.reset(); reload(); refresh(); }
          }}><label>Reply<textarea name="body" required rows={3} maxLength={2000} /></label>
            <button className="button primary compact" disabled={mutation.busy}>Send reply</button></form>
        </>}
      </section>}
    </div>}
    {mutation.error && !writing && <p className="form-error" role="alert">{mutation.error}</p>}
    {writing && <Dialog title={`Message ${company.name}`} error={mutation.error} close={() => setWriting(false)}>
      <form className="field-form" onSubmit={async (event) => {
        event.preventDefault();
        const result = await mutation.save<{id:number}>(path,Object.fromEntries(new FormData(event.currentTarget)));
        if (result) { setWriting(false); setSelected(result.id); refresh(); reload(); }
      }}>
        <label>Topic<select name="topic"><option>Careers</option><option>Business</option></select></label>
        <label>Message<textarea name="body" required maxLength={2000} rows={4} /></label>
        <div className="dialog-footer"><button className="button primary" disabled={mutation.busy}>Send message</button></div>
      </form>
    </Dialog>}
  </div>;
}

export function InterestedCandidates({ company, showPerson }: { company:CompanyPage; showPerson:(id:string) => void }) {
  const { snapshot, refresh } = useApiResource<(CompanyMember & { interestedAt:string })[]>(`companies/${company.id}/interest`,undefined,true);
  return <section className="card content-card column-stack"><h2>Interested candidates</h2>
    {!snapshot && <p className="muted">Loading candidates…</p>}
    {snapshot && 'error' in snapshot && <div role="alert"><p className="form-error">{snapshot.error}</p>
      <button type="button" className="text-link" onClick={refresh}>Try again</button></div>}
    {snapshot && 'data' in snapshot && (!snapshot.data.length ? <p className="muted">Members who share their interest will appear here.</p> :
      snapshot.data.map((person) => <div key={person.id} className="group-person-row">
        <Avatar person={person} /><div><button type="button" className="text-link" onClick={() => showPerson(person.id)}>{person.name}</button>
          <p className="muted">{person.headline}</p></div><small>{day(person.interestedAt)}</small>
      </div>))}
  </section>;
}
