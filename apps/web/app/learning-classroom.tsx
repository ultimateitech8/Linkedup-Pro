'use client';

import { useEffect,useState,type FormEvent,type ReactNode } from 'react';
import { Check, Download, ListChecks, Pencil, Sparkles, Trash2 } from 'lucide-react';
import { useApiMutation,useApiResource } from './api-resource';
import { Dialog } from './components';
import { api } from './data';
import { timestamp,type CourseLesson } from './learning-data';
import { LearningPlayer,SampleLessonVideo } from './learning-player';

type Note = { id:number; lesson:number; seconds:number; body:string };
type Exercise = { id:number; filename:string; size:number };
type Entry = {
  id:number; parentId:number|null; author:string; body:string;
  instructor:boolean; mine:boolean; hidden:boolean; reported:boolean; reports:number|null;
};

export function ExerciseFiles({ id, edit }: { id:number; edit:boolean }) {
  const path = `learning/courses/${id}/exercise-files`;
  const { snapshot,refresh } = useApiResource<Exercise[]>(path);
  const mutation = useApiMutation();
  const files = snapshot && 'data' in snapshot ? snapshot.data : [];
  if (!edit && !files.length) return null;
  return <section className="card content-card learning-section">
    <h2>Exercise files</h2>
    <ul className="learning-inline-list">{files.map((file) => <li key={file.id}>
      <a className="text-link" href={`/api/${path}/${file.id}`}><Download size={15} /> {file.filename}</a>
      {edit && <button type="button" className="icon-btn" disabled={mutation.busy} aria-label={'Remove ' + file.filename}
        onClick={async () => { if (await mutation.save(path+'/'+file.id,{},'DELETE')) refresh(); }}><Trash2 size={16} /></button>}
    </li>)}</ul>
    {edit && <form className="field-form" onSubmit={async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      if (await mutation.save(path,new FormData(form))) { form.reset(); refresh(); }
    }}>
      <label>Attach a PDF <small>Up to 5 MB</small><input name="file" type="file" accept="application/pdf" required /></label>
      <button className="button secondary" disabled={mutation.busy}>Upload file</button>
    </form>}
    {mutation.error && <p className="form-error" role="alert">{mutation.error}</p>}
    {edit && snapshot && 'error' in snapshot && <p className="form-error" role="alert">{snapshot.error}</p>}
  </section>;
}

function Notebook({ course, lesson, seconds, seek }: { course:number;lesson:number;seconds:number;seek?:(value:number) => void }) {
  const path = `learning/courses/${course}/notes`;
  const { snapshot,refresh } = useApiResource<Note[]>(path);
  const notes = snapshot && 'data' in snapshot ? snapshot.data : [];
  const mutation = useApiMutation();
  const [editing,setEditing] = useState<Note>();
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = new FormData(form).get('body');
    const result = await mutation.save(editing ? path+'/'+editing.id : path,{ body,lesson,seconds },editing ? 'PATCH' : 'POST');
    if (result) { setEditing(undefined); form.reset(); refresh(); }
  }
  return <div className="learning-panel">
    <h3>Private notes</h3>
    <form className="field-form" onSubmit={save} key={editing?.id ?? 'new'}>
      <label>{editing ? 'Edit note' : 'Add a note'}<textarea name="body" required maxLength={3000} rows={3} defaultValue={editing?.body} /></label>
      <div className="button-row"><button className="button secondary compact" disabled={mutation.busy}>Save note</button>
        {editing && <button className="text-link" type="button" onClick={() => setEditing(undefined)}>Cancel</button>}</div>
    </form>
    {mutation.error && <p className="form-error" role="alert">{mutation.error}</p>}
    {snapshot && 'error' in snapshot && <p className="form-error" role="alert">{snapshot.error}</p>}
    <ul className="learning-inline-list">{notes.filter((note) => note.lesson===lesson).map((note) => <li key={note.id}>
      <div>{note.seconds>0 && (seek ? <button type="button" className="text-link" onClick={() => seek(note.seconds)}>{timestamp(note.seconds)}</button> :
        <span className="muted">{timestamp(note.seconds)}</span>)}
        <p className="learning-notes">{note.body}</p></div>
      <div className="learning-actions">
        <button type="button" className="icon-btn" aria-label="Edit note" onClick={() => setEditing(note)}><Pencil size={15} /></button>
        <button type="button" className="icon-btn" aria-label="Delete note" disabled={mutation.busy} onClick={async () => {
          if (await mutation.save(path+'/'+note.id,{},'DELETE')) { if (editing?.id===note.id) setEditing(undefined); refresh(); }
        }}><Trash2 size={15} /></button>
      </div>
    </li>)}</ul>
    {notes.length>0 && <button type="button" className="text-link" onClick={() => {
      const output = new Blob([notes.map((note) => `Lesson ${note.lesson} · ${timestamp(note.seconds)}\n${note.body}`).join('\n\n')],{ type:'text/plain;charset=UTF-8' });
      const url = URL.createObjectURL(output);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'learning-notes.txt';
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url),1000);
    }}>Export all course notes</button>}
  </div>;
}

function Discussions({ path }: { path:string }) {
  const { snapshot,refresh } = useApiResource<{ items:Entry[]; canModerate:boolean }>(path);
  const data = snapshot && 'data' in snapshot ? snapshot.data : undefined;
  const [reply,setReply] = useState<number>();
  const [reporting,setReporting] = useState<number>();
  const mutation = useApiMutation();
  const report = useApiMutation();

  function entry(item:Entry) {
    return <div className={item.parentId ? 'learning-reply' : 'learning-question'} key={item.id}>
      <p className="learning-meta"><strong>{item.author}</strong> {item.instructor && <span className="status violet">Instructor</span>}
        {item.hidden && <span className="status">Hidden</span>} {Boolean(item.reports) && <span>{item.reports} reports</span>}</p>
      <p className="learning-notes">{item.body}</p>
      <div className="learning-actions">
        {!item.parentId && !item.hidden && <button type="button" className="text-link" onClick={() => setReply(item.id)}>Reply</button>}
        {!item.mine && !item.hidden && !item.reported && <button type="button" className="text-link"
          onClick={() => setReporting(item.id)}>Report</button>}
        {item.reported && <span className="muted">Reported</span>}
        {data?.canModerate && <button type="button" className="text-link" disabled={mutation.busy} onClick={async () => {
          if (await mutation.save(path+'/'+item.id,{ active:!item.hidden },'PATCH')) refresh();
        }}>{item.hidden ? 'Restore' : 'Hide'}</button>}
      </div>
    </div>;
  }

  return <div className="learning-panel">
    <h3>Lesson Q&A</h3>
    {snapshot && 'error' in snapshot && <p role="alert" className="form-error">{snapshot.error}</p>}
    {data && <><form className="field-form" onSubmit={async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const body = new FormData(form).get('body');
      if (await mutation.save(path,{ body,parentId:reply })) { form.reset();setReply(undefined);refresh(); }
    }}>
      <label>{reply ? 'Reply to question' : 'Ask a question'}<textarea name="body" rows={2} maxLength={1500} required /></label>
      <div className="button-row"><button className="button secondary compact" disabled={mutation.busy}>Post {reply ? 'reply' : 'question'}</button>
        {reply && <button type="button" className="text-link" onClick={() => setReply(undefined)}>Cancel reply</button>}</div>
    </form>
      <div className="learning-discussions">{data.items.filter((item) => !item.parentId).map((question) => <article key={question.id}>
        {entry(question)}{data.items.filter((item) => item.parentId===question.id).map(entry)}</article>)}</div></>}
    {mutation.error && <p role="alert" className="form-error">{mutation.error}</p>}
    {reporting && <Dialog title="Report discussion entry" close={() => setReporting(undefined)} error={report.error}>
      <form className="field-form" onSubmit={async (event) => {
        event.preventDefault();
        const reason = new FormData(event.currentTarget).get('reason');
        if (await report.save(path+'/'+reporting+'/report',{ reason })) { setReporting(undefined); refresh(); }
      }}>
        <label>Reason<select name="reason" required defaultValue=""><option value="" disabled>Select a reason</option>
          {['Spam','Harassment','Off topic','Other'].map((reason) => <option key={reason}>{reason}</option>)}</select></label>
        <button className="button primary compact" disabled={report.busy}>Submit report</button>
      </form>
    </Dialog>}
  </div>;
}

function Coach({ path }: { path:string }) {
  const mutation = useApiMutation();
  const [answer,setAnswer] = useState('');
  return <div className="learning-panel">
    <h3><Sparkles size={17} /> Lesson coach</h3>
    <form className="field-form" onSubmit={async (event) => {
      event.preventDefault();
      const fields = Object.fromEntries(new FormData(event.currentTarget));
      const response = await mutation.save<{ output:{ response:string } }>(path,fields);
      if (response) setAnswer(response.output.response);
    }}>
      <label>Mode<select name="mode"><option value="explain">Explain the lesson</option><option value="practice">Practice questions</option>
        <option value="interview">Mock interview</option></select></label>
      <label>What would you like help with?<textarea name="question" rows={2} maxLength={500} /></label>
      <button className="button secondary compact" disabled={mutation.busy}>Ask coach</button>
    </form>
    {answer && <p className="learning-notes" role="status">{answer}</p>}
    {mutation.error && <p className="form-error" role="alert">{mutation.error}</p>}
  </div>;
}

export function LessonView({ course,lesson,done,enrolled,preview,canDiscuss,coach,initialTime,refresh,previewNotice,nextStep }: {
  course:number;lesson:CourseLesson;done:boolean;enrolled:boolean;preview:boolean;canDiscuss:boolean;coach:boolean;
  initialTime:number;refresh:()=>void;previewNotice?:ReactNode;nextStep?:ReactNode;
}) {
  const [choice,setChoice] = useState('');
  const [notice,setNotice] = useState<{ passed:boolean; explanation?:string }>();
  const [position,setPosition] = useState(initialTime);
  const [seek,setSeek] = useState<{ seconds:number }>();
  const [tab,setTab] = useState('Lesson');
  const mutation = useApiMutation();
  const path = `learning/courses/${course}/lessons/${lesson.number}`;
  useEffect(() => {
    if (enrolled && !preview) void api(path+'/position',{ method:'PUT',body:JSON.stringify({ opened:true }) }).catch(() => {});
  },[enrolled,path,preview]);

  return <article className="card content-card learning-lesson" id="learning-lesson" tabIndex={-1}>
    <p className="learning-meta">{preview ? 'Preview · ' : ''}Lesson {lesson.number} · {lesson.minutes} min</p>
    <h2>{lesson.title}</h2>
    {previewNotice}
    {(lesson.video || lesson.protectedVideo) && <LearningPlayer course={course} lesson={lesson.number} title={lesson.title}
      video={lesson.video} protectedVideo={lesson.protectedVideo} seconds={initialTime} track={enrolled && !preview}
      onTime={setPosition} seek={seek} />}
    {lesson.sampleVideo && <SampleLessonVideo asset={lesson.sampleVideo} seconds={initialTime} track={enrolled && !preview}
      endpoint={'/api/'+path+'/position'} onTime={setPosition} seek={seek} />}
    <div className="learning-panel-tabs" role="group" aria-label="Lesson sections">
      {['Lesson',...(lesson.transcript ? ['Transcript'] : []),...(enrolled && !preview ? ['Notes'] : []),
        ...(canDiscuss && !preview ? ['Q&A'] : []),...(coach && enrolled && !preview ? ['Coach'] : [])].map((item) =>
        <button key={item} type="button" className="button secondary compact" aria-pressed={tab===item}
          onClick={() => setTab(item)}>{item}</button>)}
    </div>
    {tab==='Lesson' && <>
      {lesson.notes && <p className="learning-notes">{lesson.notes}</p>}
      {lesson.exercise && <div className="learning-exercise"><h3><ListChecks size={18} /> Practice exercise</h3><p>{lesson.exercise}</p></div>}
      {!!lesson.resources?.length && <ul className="learning-inline-list">{lesson.resources.map(({title,url}) =>
        <li key={title+url}><a className="text-link" href={url} target="_blank" rel="noreferrer">{title}</a></li>)}</ul>}
      {enrolled && !preview && <div className="learning-lesson-completion">
        {done ? <div className="learning-actions"><span className="status green" role="status"><Check size={16} aria-hidden="true" /> Lesson complete</span>
          {nextStep}</div> : <>
          <h3>{lesson.quiz ? 'Lesson check' : 'Complete this lesson'}</h3>
          <p className="learning-meta">{lesson.quiz ? 'Answer correctly to mark this lesson complete.' : 'Mark this lesson complete when you’re done.'}</p>
          <form className="learning-quiz" onSubmit={async (event) => {
            event.preventDefault();
            const result = await mutation.save<{ passed:boolean; explanation?:string }>(path+'/complete',choice==='' ? {} : { answer:Number(choice) });
            if (result) { setNotice(result); if (result.passed) refresh(); }
          }}>
            {lesson.quiz && <fieldset><legend>{lesson.quiz.prompt}</legend>{lesson.quiz.choices.map((answer,index) =>
              <label className="learning-check" key={answer}><input type="radio" name="answer" required value={index} checked={choice===String(index)}
                onChange={(event) => { setChoice(event.target.value); setNotice(undefined); }} />{answer}</label>)}</fieldset>}
            <button className="button primary" disabled={mutation.busy || notice?.passed}>{lesson.quiz ? 'Check answer' : 'Mark complete'}</button>
          </form>
          {notice && !notice.passed && <p className="form-error" role="alert">Review the lesson and try another answer.</p>}
          {mutation.error && <p className="form-error" role="alert">{mutation.error}</p>}
        </>}
        {notice?.passed && notice.explanation && <p className="learning-meta">{notice.explanation}</p>}
      </div>}
    </>}
    {tab==='Transcript' && <p className="learning-notes">{lesson.transcript}</p>}
    {tab==='Notes' && <Notebook course={course} lesson={lesson.number} seconds={position}
      seek={lesson.video || lesson.protectedVideo || lesson.sampleVideo ? (seconds) => setSeek({ seconds }) : undefined} />}
    {tab==='Q&A' && <Discussions path={path+'/discussion'} />}
    {tab==='Coach' && <Coach path={path+'/coach'} />}
  </article>;
}
