'use client';

import Link from 'next/link';
import { useState,type FormEvent } from 'react';
import { Award, BriefcaseBusiness, CalendarDays, CheckCircle2, Download, Target } from 'lucide-react';
import { useApiMutation,useApiResource } from './api-resource';
import { Empty } from './components';
import { api,day } from './data';
import { CopyPublicLink } from './public-actions';
import { careerRoles,caseStudyHref,certificateHref,courseHref,issueDate,pathHref,type CaseStudy,type CourseDetail,type LearningHome,type LearningPath,
  type ProjectBrief,type Submission,type TrainingAssignment } from './learning-data';

export function LearningGoal({ data, refresh }: { data:LearningHome; refresh:()=>void }) {
  const [edit,setEdit] = useState(false);
  const mutation = useApiMutation();
  return <section className="card content-card learning-goal">
    <div className="section-heading"><h2><Target size={19} /> Weekly goal</h2>
      <button type="button" className="text-link" onClick={() => setEdit(!edit)} aria-expanded={edit}>{edit ? 'Close' : 'Edit goal'}</button></div>
    <p className="learning-meta">{data.minutesThisWeek} of {data.weeklyMinutes} minutes completed this week</p>
    <progress aria-label="Weekly learning goal" value={Math.min(data.minutesThisWeek,data.weeklyMinutes)} max={data.weeklyMinutes} />
    {data.careerGoal && <p className="learning-meta">Career goal · {data.careerGoal}</p>}
    {edit && <form className="field-form" onSubmit={async (event) => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      if (await mutation.save('learning/goal',{ careerGoal:fields.get('careerGoal'),weeklyMinutes:Number(fields.get('weeklyMinutes')),
        remind:fields.has('remind') },'PUT')) { setEdit(false);refresh(); }
    }}>
      <label>Career goal<input name="careerGoal" list="learning-career-roles" maxLength={100} defaultValue={data.careerGoal} />
        <datalist id="learning-career-roles">{careerRoles.map((role) => <option key={role} value={role} />)}</datalist></label>
      <label>Minutes per week<input type="number" name="weeklyMinutes" required min={15} max={600} defaultValue={data.weeklyMinutes} /></label>
      <label className="learning-check"><input type="checkbox" name="remind" defaultChecked={data.remind} /> Remind me if I’m behind</label>
      <button className="button secondary compact" disabled={mutation.busy}>Save goal</button>
      {mutation.error && <p className="form-error" role="alert">{mutation.error}</p>}
    </form>}
  </section>;
}

const approval = { submitted:'Awaiting review',changes:'Changes requested',resubmitted:'Resubmitted',approved:'Instructor-approved' } as const;

function CaseStudyCopy({ study }: { study:CaseStudy }) {
  return <dl className="learning-case-notes">
    {([['Challenge',study.challenge],['Approach',study.approach],['Outcome',study.outcome]]).map(([label,content]) =>
      <div key={label}><dt>{label}</dt><dd>{content}</dd></div>)}
  </dl>;
}

function RevisionHistory({ project,submission }: { project:ProjectBrief;submission:Submission }) {
  if (!submission.history?.length) return null;
  return <details className="learning-exercise">
    <summary>Revision history ({submission.history.length})</summary>
    <ol className="learning-criteria">{submission.history.map((item) => <li key={item.revision}>
      <strong>Revision {item.revision} · {item.decision ? approval[item.decision] : 'Submitted'}</strong>
      <p className="learning-meta">{day(item.submittedAt)}</p>
      <a className="text-link" href={item.url} target="_blank" rel="noreferrer">Open revision {item.revision}</a>
      <p className="learning-notes">{item.contribution}</p>
      {item.caseStudy && <CaseStudyCopy study={item.caseStudy} />}
      {item.review && <><p className="learning-notes">{item.review.feedback}</p>
        <ul className="learning-criteria">{project.criteria.map((criterion,index) => <li key={index}>
          <strong>{item.review?.criteria[index] ? 'Met' : 'Needs work'}</strong> · {criterion}
          {item.review?.criterionFeedback?.[index] && <p>{item.review.criterionFeedback[index]}</p>}</li>)}</ul>
      </>}
    </li>)}</ol>
  </details>;
}

function ReviewForm({ project,submission,refresh }: { project:ProjectBrief; submission:Submission; refresh:()=>void }) {
  const mutation = useApiMutation();
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const criteria = project.criteria.map((_,index) => form.has('criterion-'+index));
    const decision = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') ?? 'changes';
    if (await mutation.save(`learning/projects/${submission.id}/review`,{
      revision:submission.revision,criteria,decision,feedback:form.get('feedback'),
      criterionFeedback:project.criteria.map((_,index) => form.get('criterion-feedback-'+index) ?? '')
    },'PUT')) refresh();
  }
  return <article className="learning-review-item">
    <div className="section-heading"><h3>{submission.learner}</h3><span className="status violet">{approval[submission.status]}</span></div>
    <a className="text-link" href={submission.url} target="_blank" rel="noreferrer">Open project</a>
    <p className="learning-notes">{submission.contribution}</p>
    {submission.caseStudy && <CaseStudyCopy study={submission.caseStudy} />}
    {['submitted','resubmitted'].includes(submission.status) ? <form className="field-form" onSubmit={submit}>
      <fieldset className="learning-panel"><legend>Rubric criteria</legend>{project.criteria.map((criterion,index) => <div key={index}>
        <label className="learning-check"><input name={'criterion-'+index} type="checkbox" />
          {criterion}{project.criterionSkills?.[index] && <span className="status violet">{project.criterionSkills[index]}</span>}</label>
        <label className="learning-review-feedback"><span className="sr-only">Feedback for criterion {index+1}</span>
          <textarea name={'criterion-feedback-'+index} rows={2} maxLength={700} placeholder="Criterion feedback (optional)" /></label>
      </div>)}</fieldset>
      <label>Feedback<textarea required name="feedback" rows={3} maxLength={1800} /></label>
      <div className="button-row"><button className="button secondary compact" value="changes" disabled={mutation.busy}>Request changes</button>
        <button className="button primary compact" value="approved" disabled={mutation.busy}>Approve project</button></div>
      {mutation.error && <p className="form-error" role="alert">{mutation.error}</p>}
    </form> : submission.review && <p className="learning-notes">{submission.review.feedback}</p>}
    <RevisionHistory project={project} submission={submission} />
  </article>;
}

export function ProjectWorkspace({ course }: { course:CourseDetail }) {
  const brief = course.project;
  const mine = useApiResource<Submission | null>(!course.canManage && brief && course.enrolled ? `learning/courses/${course.id}/project` : null);
  const queue = useApiResource<Submission[]>(course.canManage && brief && course.publishedAt ? `learning/courses/${course.id}/reviews` : null);
  const mutation = useApiMutation();
  if (!brief) return null;
  const submission = mine.snapshot && 'data' in mine.snapshot ? mine.snapshot.data : null;
  const canSubmit = course.completedAt && !course.locked && !course.canManage && mine.snapshot && 'data' in mine.snapshot &&
    (!submission || submission.status==='changes');
  return <section className="card content-card learning-section learning-anchor" id="portfolio-project">
    <div className="section-heading"><h2><BriefcaseBusiness size={19} /> Portfolio project</h2>
      {submission && <span className={'status '+(submission.status==='approved' ? 'green' : 'violet')}>{approval[submission.status]}</span>}</div>
    <h3>{brief.title}</h3><p className="learning-notes">{brief.brief}</p>
    {(brief.samplePack || brief.starter) && <div className="learning-actions">
      {brief.samplePack && <a className="button secondary compact" download href={'/learning/'+brief.samplePack+'-starter.pdf'}><Download size={16} /> Starter worksheet</a>}
      {brief.starter && <a className="button secondary compact" href={brief.starter.url} target="_blank" rel="noreferrer">{brief.starter.title}</a>}
    </div>}
    {(brief.example || brief.exampleUrl) && <details className="learning-exercise"><summary>Example submission</summary>
      {brief.example && <p className="learning-notes">{brief.example}</p>}
      {brief.exampleUrl && <a className="text-link" href={brief.exampleUrl} target="_blank" rel="noreferrer">Open example</a>}
    </details>}
    <h4>Review criteria</h4><ul className="learning-criteria">{brief.criteria.map((item,index) =>
      <li key={index}>{submission?.review?.criteria[index] && <CheckCircle2 size={15} />} {item}
        {brief.criterionSkills?.[index] && <span className="status violet">{brief.criterionSkills[index]}</span>}
        {submission?.review?.criterionFeedback?.[index] && <p className="learning-meta">{submission.review.criterionFeedback[index]}</p>}</li>)}</ul>
    {submission?.review && <div className="learning-exercise">
      <h3>Feedback{(submission.reviewerName && ' from '+submission.reviewerName) || ''}</h3>
      <p className="learning-notes">{submission.review.feedback}</p>
    </div>}
    {submission && <RevisionHistory project={brief} submission={submission} />}
    {canSubmit && <form key={submission?.revision ?? 0} className="field-form" onSubmit={async (event) => {
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      const caseStudy = { challenge:values.get('challenge'),approach:values.get('approach'),outcome:values.get('outcome') };
      if (await mutation.save(`learning/courses/${course.id}/project`,{
        url:values.get('url'),contribution:values.get('contribution'),caseStudy
      })) mine.refresh();
    }}>
      <label>Work link<input name="url" type="url" defaultValue={submission?.url} required maxLength={2048} /></label>
      <label>Your contribution<textarea name="contribution" defaultValue={submission?.contribution} required maxLength={1800} rows={3} /></label>
      <label>Challenge<textarea name="challenge" defaultValue={submission?.caseStudy?.challenge} required maxLength={900} rows={2} /></label>
      <label>Approach<textarea name="approach" defaultValue={submission?.caseStudy?.approach} required maxLength={1500} rows={3} /></label>
      <label>Outcome and next step<textarea name="outcome" defaultValue={submission?.caseStudy?.outcome} required maxLength={1000} rows={2} /></label>
      <button className="button primary" disabled={mutation.busy}>{submission ? 'Resubmit project' : 'Submit for review'}</button>
    </form>}
    {!course.completedAt && !course.canManage && <p className="muted">This project is optional. You can submit it after you {course.assessment ?
      'pass the course assessment' : 'complete all lessons'}.</p>}
    {submission?.status==='approved' && <div className="learning-actions">
      <button type="button" className="button secondary" disabled={mutation.busy} onClick={async () => {
        if (await mutation.save(`learning/projects/${submission.id}/showcase`,{ active:!submission.onProfile },'PUT')) mine.refresh();
      }}>{submission.onProfile ? 'Remove from Featured work' : 'Add to Featured work'}</button>
      {submission.onProfile && submission.projectId && <>
        <Link className="button secondary" href={caseStudyHref(submission.projectId)}>View case study</Link>
        <button type="button" className="button secondary" disabled={mutation.busy} onClick={async () => {
          if (await mutation.save(`learning/projects/${submission.id}/share`,{ active:!submission.publicShare },'PUT')) mine.refresh();
        }}>{submission.publicShare ? 'Turn off public link' : 'Enable public case-study link'}</button>
        {submission.publicShare && <CopyPublicLink path={caseStudyHref(submission.projectId)} />}
      </>}
    </div>}
    {queue.snapshot && 'data' in queue.snapshot && <div className="learning-reviews"><h3>Review queue</h3>
      {queue.snapshot.data.length ? queue.snapshot.data.map((item) => <ReviewForm key={item.id+':'+item.revision} project={brief} submission={item} refresh={queue.refresh} />) :
        <p className="muted">No project submissions yet.</p>}</div>}
    {[mine.snapshot,queue.snapshot].map((snapshot,index) => snapshot && 'error' in snapshot ?
      <p className="form-error" role="alert" key={index}>{snapshot.error}</p> : null)}
    {mutation.error && <p className="form-error" role="alert">{mutation.error}</p>}
  </section>;
}

export function CourseCommunity({ course, refresh }: { course:CourseDetail; refresh:()=>void }) {
  const path = `learning/courses/${course.id}/office-hours`;
  const { snapshot,refresh:refreshHours } = useApiResource<{ id:number; title:string; startsAt:string }[]>(course.publishedAt ? path : null);
  const meetings = snapshot && 'data' in snapshot ? snapshot.data : [];
  const instructorEvents = useApiResource<{ id:number; title:string; isHost:boolean; ended:boolean; cancelled:boolean }[]>(
    course.canManage && course.publishedAt ? 'events' : null);
  const hosted = instructorEvents.snapshot && 'data' in instructorEvents.snapshot ? instructorEvents.snapshot.data : [];
  const choices = hosted.filter((event) => event.isHost && !event.ended && !event.cancelled && !meetings.some((item) => item.id===event.id));
  const rating = useApiMutation();
  const office = useApiMutation();
  if (!course.publishedAt) return null;
  return <>
    {(course.rating.count>0 || (course.completedAt && !course.canManage)) && <section className="card content-card learning-section learning-course-ratings">
      <h2>Course ratings</h2>
      {course.rating.count>0 && <p className="learning-meta">{course.rating.average} / 5 · {course.rating.count} {course.rating.count===1 ? 'rating' : 'ratings'}</p>}
      {course.completedAt && !course.canManage && <form className="learning-actions" onSubmit={async (event) => {
        event.preventDefault();
        const stars = Number(new FormData(event.currentTarget).get('stars'));
        if (await rating.save(`learning/courses/${course.id}/rating`,{ stars },'PUT')) refresh();
      }}><label>Your rating <select name="stars" required defaultValue={course.rating.mine ?? ''}>
        <option value="" disabled>Select a rating</option>{[1,2,3,4,5].map((stars) => <option key={stars} value={stars}>{stars} / 5</option>)}
      </select></label><button className="button secondary compact" disabled={rating.busy}>Save rating</button></form>}
      {rating.error && <p className="form-error" role="alert">{rating.error}</p>}
    </section>}
    {(meetings.length>0 || course.canManage) && <section className="card content-card learning-section learning-course-office-hours">
      <h2><CalendarDays size={19} /> Office hours</h2>
      <ul className="learning-inline-list">{meetings.map((item) => <li key={item.id}>
        <Link className="text-link" href={'/events/'+item.id}>{item.title} · {day(item.startsAt)}</Link>
        {course.canManage && <button type="button" className="text-link" disabled={office.busy} onClick={async () => {
          if (await office.save(path+'/'+item.id,{ active:false },'PUT')) refreshHours();
        }}>Unlink</button>}
      </li>)}</ul>
      {course.canManage && choices.length>0 && <form className="field-form" onSubmit={async (event) => {
        event.preventDefault();
        const id = Number(new FormData(event.currentTarget).get('event'));
        if (await office.save(path+'/'+id,{ active:true },'PUT')) refreshHours();
      }}>
        <label>Event you host<select name="event" required defaultValue=""><option value="" disabled>Select an event</option>
          {choices.map((item) => <option value={item.id} key={item.id}>{item.title}</option>)}</select></label>
        <button className="button secondary compact" disabled={office.busy}>Link event</button>
      </form>}
      {course.canManage && <Link className="text-link" href="/events">Open Events</Link>}
      {office.error && <p className="form-error" role="alert">{office.error}</p>}
    </section>}
  </>;
}

type Team = { companies:{ id:number; name:string }[]; assignments:TrainingAssignment[] };
type CompanyTraining = { employees:{ id:string; name:string }[]; assignments:TrainingAssignment[] };

function Assignments({ items, remove }: { items:TrainingAssignment[]; remove?:(id:number) => void }) {
  if (!items.length) return <p className="muted">No assignments yet.</p>;
  return <ul className="learning-inline-list">{items.map((item) => <li key={item.id}>
    <div><Link className="text-link" href={pathHref(item.pathId)}>{item.path}</Link>
      <p className="learning-meta">{remove ? item.name : item.company} · Due {issueDate(item.dueOn)} · {item.completed}/{item.total} courses</p></div>
    <span className={'status '+(item.status==='Completed' ? 'green' : 'violet')}>{item.status}</span>
    {remove && <button type="button" className="text-link" onClick={() => remove(item.id)}>Remove</button>}
  </li>)}</ul>;
}

function TrainingManager({ company,paths }: { company:number; paths:LearningPath[] }) {
  const path = 'learning/training/'+company;
  const { snapshot,refresh } = useApiResource<CompanyTraining>(path);
  const data = snapshot && 'data' in snapshot ? snapshot.data : undefined;
  const mutation = useApiMutation();
  const [notice,setNotice] = useState('');
  if (!data) return <p className="muted" role="status">{snapshot && 'error' in snapshot ? snapshot.error : 'Loading company assignments…'}</p>;
  return <div className="learning-panel">
    <h3>Company assignments</h3>
    <Assignments items={data.assignments} remove={async (id) => {
      if (await mutation.save(path+'/assignments/'+id,{},'DELETE')) refresh();
    }} />
    <h3>Assign a learning path</h3>
    <form className="field-form" onSubmit={async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const fields = new FormData(form);
      const employeeIds = fields.getAll('employeeIds');
      if (!employeeIds.length) { setNotice('Select at least one employee.'); return; }
      const result = await mutation.save<{ assigned:number }>(path,{ employeeIds,pathId:Number(fields.get('pathId')),dueOn:fields.get('dueOn') });
      if (result) { setNotice(result.assigned ? `Assigned to ${result.assigned} employees.` : 'The selected employees already have this assignment.');
        form.reset();refresh(); }
    }}>
      <label>Learning path<select name="pathId" required defaultValue=""><option value="" disabled>Select a path</option>
        {paths.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
      <label>Deadline<input name="dueOn" type="date" required /></label>
      {data.employees.length ? <fieldset><legend>Employees</legend><div className="learning-employee-list">
        {data.employees.map((item) => <label className="learning-check" key={item.id}><input name="employeeIds" type="checkbox" value={item.id} />{item.name}</label>)}</div></fieldset> :
        <p className="muted">Add employees to this company before assigning a path.</p>}
      <button className="button primary" disabled={mutation.busy || !data.employees.length || !paths.length}>Assign path</button>
      {notice && <p role="status">{notice}</p>}{mutation.error && <p className="form-error" role="alert">{mutation.error}</p>}
    </form>
  </div>;
}

export function LearningTraining({ paths }: { paths:LearningPath[] }) {
  const { snapshot } = useApiResource<Team>('learning/training');
  const [company,setCompany] = useState<number>();
  const data = snapshot && 'data' in snapshot ? snapshot.data : undefined;
  if (!data) return <p className="muted" role="status">{snapshot && 'error' in snapshot ? snapshot.error : 'Loading training…'}</p>;
  const selected = company ?? data.companies[0]?.id;
  return <section className="card content-card learning-section">
    <h2><BriefcaseBusiness size={19} /> Assigned training</h2>
    <Assignments items={data.assignments} />
    {selected && <><label className="learning-company-picker">Manage company training<select value={selected} onChange={(event) => setCompany(Number(event.target.value))}>
      {data.companies.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <TrainingManager key={selected} company={selected} paths={paths} /></>}
  </section>;
}
