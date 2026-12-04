'use client';

import Link from 'next/link';
import { useRef,useState } from 'react';
import { Award,BarChart3,Plus,Trash2 } from 'lucide-react';
import { useApiMutation,useApiResource } from './api-resource';
import { certificateHref,lessonHref,type AssessmentInput,type CourseDetail } from './learning-data';

type Attempt = { id:number; questions:{ prompt:string; choices:string[] }[] };
type Result = { id:number; score:number; passed:boolean; skills:{ skill:string; correct:number; total:number }[];
  practice:{ lesson:number; skills:string[] }[];review:{ prompt:string; answer:string; explanation:string }[] };
type AssessmentStatus = { ready:boolean; active:Attempt | null; latest:Result | null };

export function CourseAssessment({ course,refresh }: { course:CourseDetail;refresh:()=>void }) {
  const path = 'learning/courses/'+course.id+'/assessment';
  const status = useApiResource<AssessmentStatus>(course.assessment && course.enrolled && !course.locked ? path : null,
    course.completedLessons?.length);
  const mutation = useApiMutation();
  const state = status.snapshot && 'data' in status.snapshot ? status.snapshot.data : undefined;
  if (!course.assessment || !course.publishedAt) return null;
  return <section className="card content-card learning-section learning-anchor" id="course-assessment" tabIndex={-1}>
    <h2><Award size={18} /> Course assessment</h2>
    <p className="learning-meta">{course.assessment.questionCount} questions · {course.assessment.passingScore}% to pass</p>
    {!status.snapshot && <p className="muted" role="status">Loading assessment…</p>}
    {state?.ready && !state.latest?.passed && <p>All lessons complete. Pass the assessment to earn your certificate.</p>}
    {state?.latest && <div className="learning-exercise">
      <h3>{state.latest.passed ? 'Assessment passed' : 'Latest attempt'} · {state.latest.score}%</h3>
      <ul className="learning-inline-list">{state.latest.skills.map((item) => <li key={item.skill}>
        <span>{item.skill}</span><strong>{item.correct} / {item.total} correct</strong>
      </li>)}</ul>
      {state.latest.review.length>0 && <details><summary>Review answers</summary>
        <ol className="learning-criteria">{state.latest.review.map((item) => <li key={item.prompt}>
          <strong>{item.prompt}</strong><p>{item.answer}</p>{item.explanation && <p className="muted">{item.explanation}</p>}
        </li>)}</ol></details>}
      {!state.latest.passed && state.latest.practice.length>0 && <><h4>Practice before your next attempt</h4>
        <ul className="learning-inline-list">{state.latest.practice.map((item) => <li key={item.lesson}>
          <Link className="text-link" href={lessonHref(course.id,item.lesson)}>
            {course.lessons.find((lesson) => lesson.number===item.lesson)?.title ?? 'Lesson '+item.lesson}</Link>
          <small>{item.skills.join(', ')}</small>
        </li>)}</ul></>}
      {state.latest.passed && course.certificateId && <Link className="text-link" href={certificateHref(course.certificateId)}>View certificate</Link>}
    </div>}
    {state?.active && <form key={state.active.id} className="field-form learning-assessment-questions" onSubmit={async (event) => {
      event.preventDefault();
      if (!state.active) return;
      const form = new FormData(event.currentTarget);
      const answers = state.active.questions.map((_,index) => Number(form.get('question-'+index)));
      if (await mutation.save(path+'/'+state.active.id,{ answers })) { status.refresh();refresh(); }
    }}>
      {state.active.questions.map((item,index) => <fieldset key={index} className="learning-editor-lesson">
        <legend>{index+1}. {item.prompt}</legend>
        {item.choices.map((choice,number) => <label key={choice} className="learning-check">
          <input type="radio" name={'question-'+index} value={number} required />{choice}</label>)}
      </fieldset>)}
      <button className="button primary" disabled={mutation.busy}>Submit assessment</button>
    </form>}
    {state?.ready && !state.active && !state.latest?.passed && <button className="button primary" type="button" disabled={mutation.busy}
      onClick={async () => { if (await mutation.save(path,{})) status.refresh(); }}>
      {state.latest ? 'Try again' : 'Start assessment'}</button>}
    {state && !state.ready && <p className="muted">Complete all lessons to unlock the assessment.</p>}
    {status.snapshot && 'error' in status.snapshot && <p className="form-error" role="alert">{status.snapshot.error}</p>}
    {mutation.error && <p className="form-error" role="alert">{mutation.error}</p>}
  </section>;
}

type CourseStats = { enrolled:number; completed:number; pending:number; attempts:number; passed:number;
  lessons:{ number:number; title:string; started:number; finished:number; inactive:number; commonWrong:{ choice:string; count:number } | null }[];
  assessmentQuestions:{ prompt:string; count:number }[] };
export function InstructorAnalytics({ course }: { course:number }) {
  const { snapshot,refresh } = useApiResource<CourseStats>('learning/courses/'+course+'/analytics');
  const data = snapshot && 'data' in snapshot ? snapshot.data : undefined;
  return <section className="card content-card learning-section">
    <h2><BarChart3 size={18} /> Course analytics</h2>
    {!snapshot && <p role="status">Loading activity…</p>}
    {snapshot && 'error' in snapshot && <div><p role="alert">{snapshot.error}</p><button className="text-link" onClick={refresh}>Try again</button></div>}
    {data && <>
      <dl className="learning-stat-grid">
        {([['Enrollments',data.enrolled],['Course completions',data.completed],['Pending reviews',data.pending],
          ['Passing attempts',data.passed+' / '+data.attempts]]).map(([label,value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      <h3>Lesson progress</h3>
      <ul className="learning-inline-list">{data.lessons.map((lesson) => <li key={lesson.number}>
        <div><strong>{lesson.title}</strong>
          <p className="learning-meta">{lesson.finished} / {lesson.started} finished · {lesson.started-lesson.finished} still in progress</p>
          {lesson.inactive>0 && <p className="learning-meta">{lesson.inactive} started 7+ days ago and haven’t finished</p>}
          {lesson.commonWrong && <p className="learning-meta">Most frequent incorrect answer · {lesson.commonWrong.choice} ({lesson.commonWrong.count})</p>}
        </div>
        <progress value={lesson.finished} max={lesson.started || 1} aria-label={lesson.title+' completion'} />
      </li>)}</ul>
      {data.assessmentQuestions.length>0 && <><h3>Most missed assessment questions</h3>
        <ul className="learning-inline-list">{data.assessmentQuestions.map((item) => <li key={item.prompt}><span>{item.prompt}</span>
          <strong>{item.count} incorrect</strong></li>)}</ul></>}
    </>}
  </section>;
}

export function AssessmentFields({ draft,lessonKeys }: { draft?:AssessmentInput | null;lessonKeys:number[] }) {
  const [keys,setKeys] = useState(() => Array.from({ length:draft?.questions.length ?? 3 },(_,index) => index));
  const next = useRef(keys.length);
  return <fieldset className="learning-editor-lesson">
    <legend>Course assessment</legend>
    <div className="field-grid">
      <label>Passing score (%)<input name="passingScore" type="number" min={50} max={100} required defaultValue={draft?.passingScore ?? 67} /></label>
      <label>Questions per attempt<input name="questionCount" type="number" min={3} max={Math.min(keys.length,12)}
        required defaultValue={draft?.questionCount ?? 3} /></label>
    </div>
    <p className="muted">Each attempt draws questions from this bank. Skill and lesson tags guide practice after each submission.</p>
    {keys.map((key,index) => {
      const item = draft?.questions[key];
      return <fieldset key={key} className="learning-quiz-fields">
        <legend>Question {index+1}</legend>
        <input type="hidden" name="assessmentQuestion" value={key} />
        <label>Prompt<input name={'questionPrompt-'+key} required maxLength={240} defaultValue={item?.prompt} /></label>
        {[0,1,2].map((choice) => <label key={choice}>Option {choice+1}
          <input name={'questionChoice-'+key+'-'+choice} required maxLength={140} defaultValue={item?.choices[choice]} /></label>)}
        <div className="field-grid">
          <label>Correct option<select name={'questionAnswer-'+key} defaultValue={item?.answer ?? ''} required>
            <option value="" disabled>Choose an option</option>{[0,1,2].map((choice) => <option key={choice} value={choice}>Option {choice+1}</option>)}
          </select></label>
          <label>Skill<input name={'questionSkill-'+key} required maxLength={40} defaultValue={item?.skill} placeholder="Use a course skill" /></label>
          <label>Practice lesson<select name={'questionLesson-'+key} required defaultValue={item ? item.lesson-1 : ''}>
            <option value="" disabled>Choose a lesson</option>{lessonKeys.map((lesson,index) => <option key={lesson} value={lesson}>Lesson {index+1}</option>)}
          </select></label>
        </div>
        <label>Answer explanation<textarea name={'questionExplanation-'+key} rows={2} maxLength={800} defaultValue={item?.explanation} /></label>
        {keys.length>3 && <button type="button" className="text-link" onClick={() => setKeys(keys.filter((item) => item!==key))}>
          <Trash2 size={15} /> Remove question {index+1}</button>}
      </fieldset>;
    })}
    {keys.length<24 && <button type="button" className="button secondary compact" onClick={() => setKeys([...keys,next.current++])}>
      <Plus size={16} /> Add question</button>}
  </fieldset>;
}
