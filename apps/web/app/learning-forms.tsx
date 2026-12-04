'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { api } from './data';
import { AssessmentFields } from './learning-assessment';
import { categories, courseHref, languages, levels, type Course, type CourseDetail, type LessonInput } from './learning-data';

function LessonFields({ number, position, value, remove, up, down, hostedVideoAvailable }: {
  number: number; position: number; value?: LessonInput; remove?: () => void;
  up?: () => void; down?: () => void; hostedVideoAvailable?: boolean;
}) {
  const [hasQuiz, setHasQuiz] = useState(Boolean(value?.quiz));
  return <fieldset className="learning-editor-lesson">
    <legend>Lesson {position}</legend>
    <div className="learning-actions learning-editor-tools">
      {up && <button type="button" className="button secondary compact" onClick={up} aria-label={`Move lesson ${position} up`}><ArrowUp size={16} /></button>}
      {down && <button type="button" className="button secondary compact" onClick={down} aria-label={`Move lesson ${position} down`}><ArrowDown size={16} /></button>}
      {remove && <button type="button" className="text-link" onClick={remove}><Trash2 size={15} /> Remove lesson</button>}
    </div>
    <div className="field-grid">
      <label>Lesson title<input name={`title-${number}`} defaultValue={value?.title} required maxLength={100} /></label>
      <label>Duration in minutes<input type="number" name={`minutes-${number}`} defaultValue={value?.minutes ?? 5} required min={1} max={240} /></label>
    </div>
    <label>YouTube video URL <small>Optional</small><input type="url" name={`video-${number}`} defaultValue={value?.video} maxLength={2048} /></label>
    {value?.sampleVideo && <label className="learning-check"><input type="checkbox" name={`sample-${number}`} defaultChecked /> Keep the bundled lesson video</label>}
    {(hostedVideoAvailable || value?.streamId) && <label>Cloudflare Stream video ID <small>Optional · signed playback required</small>
      <input name={`stream-${number}`} defaultValue={value?.streamId} maxLength={32} /></label>}
    <label className="learning-check"><input name={`preview-${number}`} type="checkbox" defaultChecked={value?.preview} /> Available as a preview</label>
    <label>Transcript <small>Optional</small><textarea name={`transcript-${number}`} defaultValue={value?.transcript} rows={3} maxLength={40000} /></label>
    <label>Lesson notes <small>Required without a video</small><textarea name={`notes-${number}`} defaultValue={value?.notes} rows={3} maxLength={12000} /></label>
    <label>Practice exercise <small>Optional</small><textarea name={`exercise-${number}`} defaultValue={value?.exercise} rows={2} maxLength={1500} /></label>
    <label>Exercise resources <small>One per line, title | HTTPS link</small>
      <textarea name={`resources-${number}`} rows={2} defaultValue={value?.resources?.map((item) => item.title + ' | ' + item.url).join('\n')} /></label>
    <label className="learning-check"><input type="checkbox" checked={hasQuiz} onChange={(event) => setHasQuiz(event.target.checked)} /> Include a quiz</label>
    {hasQuiz && <div className="learning-quiz-fields">
      <label>Quiz question<input name={`prompt-${number}`} defaultValue={value?.quiz?.prompt} required maxLength={240} /></label>
      {[0, 1, 2].map((index) => <label key={index}>Option {index + 1}
        <input name={`choice-${number}-${index}`} defaultValue={value?.quiz?.choices[index]} required maxLength={140} /></label>)}
      <label>Correct option<select name={`answer-${number}`} defaultValue={value?.quiz?.answer ?? ''} required>
        <option value="">Select the correct option</option><option value="0">Option 1</option><option value="1">Option 2</option><option value="2">Option 3</option>
      </select></label>
      <label>Answer explanation<textarea name={`explanation-${number}`} rows={2} defaultValue={value?.quiz?.explanation} maxLength={800} /></label>
    </div>}
  </fieldset>;
}

export function CourseForm({ draft, close, saved, hostedVideoAvailable }: {
  draft?: CourseDetail; close: () => void; saved: () => void; hostedVideoAvailable?: boolean;
}) {
  const router = useRouter();
  const [keys, setKeys] = useState(() => draft?.draftLessons?.map((_, index) => index) ?? [0]);
  const nextKey = useRef(keys.length);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [hasProject,setHasProject] = useState(Boolean(draft?.project));
  const [hasAssessment,setHasAssessment] = useState(Boolean(draft?.draftAssessment));

  function move(index: number,direction: number) {
    setKeys((current) => {
      const reordered = [...current];
      [reordered[index],reordered[index+direction]] = [reordered[index+direction],reordered[index]];
      return reordered;
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    const fields = new FormData(event.currentTarget);
    const get = (key: string) => String(fields.get(key) ?? '').trim();
    const lessons = keys.map((key): LessonInput => ({
      title: get(`title-${key}`), minutes: Number(get(`minutes-${key}`)), video: get(`video-${key}`),
      notes: get(`notes-${key}`), exercise: get(`exercise-${key}`), streamId:get(`stream-${key}`),
      sampleVideo:fields.has(`sample-${key}`) ? draft?.draftLessons?.[key]?.sampleVideo : undefined,
      preview:fields.has(`preview-${key}`), transcript:get(`transcript-${key}`),
      resources:get(`resources-${key}`).split('\n').filter(Boolean).map((line) => {
        const [title = '',url = ''] = line.split('|');
        return { title:title.trim(),url:url.trim() };
      }),
      quiz: fields.has(`prompt-${key}`) ? {
        prompt: get(`prompt-${key}`), choices: [0, 1, 2].map((index) => get(`choice-${key}-${index}`)),
        answer: Number(get(`answer-${key}`)), explanation:get(`explanation-${key}`)
      } : null
    }));
    const rubric = get('criteria').split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
      const [criterion,skill=''] = line.split('|');
      return { criterion:criterion.trim(),skill:skill.trim() };
    });
    const body = { title: get('title'), description: get('description'), category: get('category'),
      level: get('level'), skills: get('skills').split(',').map((skill) => skill.trim()).filter(Boolean),
      premiumOnly: get('courseAccess') === 'premium', language:get('language'), coverUrl:get('coverUrl'),
      prerequisites:get('prerequisites'), outcomes:get('outcomes').split('\n').map((line) => line.trim()).filter(Boolean),
      project:hasProject ? { title:get('projectTitle'),brief:get('brief'),
        criteria:rubric.map((row) => row.criterion),criterionSkills:rubric.map((row) => row.skill),
        starter:get('starterUrl') ? { title:get('starterTitle') || 'Starter file',url:get('starterUrl') } : undefined,
        example:get('projectExample'),exampleUrl:get('projectExampleUrl'),samplePack:draft?.project?.samplePack } : null,
      assessment:hasAssessment ? {
        passingScore:Number(get('passingScore')),questionCount:Number(get('questionCount')),
        questions:fields.getAll('assessmentQuestion').map((key) => ({
          prompt:get('questionPrompt-'+key),choices:[0,1,2].map((index) => get('questionChoice-'+key+'-'+index)),
          answer:Number(get('questionAnswer-'+key)),skill:get('questionSkill-'+key),
          lesson:keys.indexOf(Number(get('questionLesson-'+key)))+1,explanation:get('questionExplanation-'+key)
        }))
      } : null, lessons };
    try {
      const result = await api<{ id: number }>(draft ? `learning/courses/${draft.id}` : 'learning/courses', {
        method: draft ? 'PATCH' : 'POST', body: JSON.stringify(body)
      });
      saved();
      router.push(courseHref(result.id));
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <section className="card content-card learning-form-card">
    <h2>{draft ? 'Edit course draft' : 'Create a course'}</h2>
    <form className="field-form" onSubmit={submit}>
      <label>Course title<input name="title" defaultValue={draft?.title} required maxLength={120} /></label>
      <label>Course description<textarea name="description" defaultValue={draft?.description} required rows={3} maxLength={1000} /></label>
      <div className="field-grid">
        <label>Category<select name="category" defaultValue={draft?.category ?? categories[0]}>{categories.map((category) => <option key={category}>{category}</option>)}</select></label>
        <label>Difficulty<select name="level" defaultValue={draft?.level ?? levels[0]}>{levels.map((level) => <option key={level}>{level}</option>)}</select></label>
      </div>
      <div className="field-grid">
        <label>Language<select name="language" defaultValue={draft?.language ?? 'English'}>{languages.map((item) => <option key={item}>{item}</option>)}</select></label>
        <label>Cover URL <small>Optional HTTPS image</small><input name="coverUrl" type="url" defaultValue={draft?.coverUrl} /></label>
      </div>
      <label>Learning outcomes <small>One per line</small><textarea name="outcomes" rows={3} defaultValue={draft?.outcomes.join('\n')} /></label>
      <label>Prerequisites<textarea name="prerequisites" rows={2} maxLength={1000} defaultValue={draft?.prerequisites} /></label>
      <label>Skills <small>Up to 8, separated with commas</small><input name="skills" defaultValue={draft?.skills.join(', ')} maxLength={336} /></label>
      <label>Course access<select name="courseAccess" defaultValue={draft?.premiumOnly ? 'premium' : 'free'}>
        <option value="free">All members</option><option value="premium">Plans with Premium learning</option>
      </select></label>
      {keys.map((key, index) => <LessonFields key={key} number={key} position={index + 1} value={draft?.draftLessons?.[key]}
        remove={keys.length > 1 ? () => setKeys(keys.filter((item) => item !== key)) : undefined}
        up={index ? () => move(index,-1) : undefined} down={index < keys.length-1 ? () => move(index,1) : undefined}
        hostedVideoAvailable={hostedVideoAvailable ?? draft?.hostedVideoAvailable} />)}
      {keys.length < 16 && <button type="button" className="button secondary learning-add" onClick={() => {
        setKeys([...keys, nextKey.current++]);
      }}><Plus size={17} /> Add lesson</button>}
      <label className="learning-check"><input type="checkbox" checked={hasAssessment}
        onChange={(event) => setHasAssessment(event.target.checked)} /> Require an assessment for the certificate</label>
      {hasAssessment && <AssessmentFields draft={draft?.draftAssessment} lessonKeys={keys} />}
      <label className="learning-check"><input type="checkbox" checked={hasProject} onChange={(event) => setHasProject(event.target.checked)} /> Include an instructor-reviewed project</label>
      {hasProject && <fieldset className="learning-editor-lesson"><legend>Portfolio project</legend>
        <label>Project title<input name="projectTitle" required maxLength={120} defaultValue={draft?.project?.title} /></label>
        <label>Project brief<textarea name="brief" required rows={4} maxLength={2400} defaultValue={draft?.project?.brief} /></label>
        <label>Rubric criteria <small>One per line, up to six. Add a course skill with Criterion | Skill.</small>
          <textarea name="criteria" required rows={4} defaultValue={draft?.project?.criteria.map((criterion,index) => {
            const skill = draft.project?.criterionSkills?.[index];
            return skill ? criterion+' | '+skill : criterion;
          }).join('\n')} /></label>
        <div className="field-grid"><label>Starter file label<input name="starterTitle" maxLength={100} defaultValue={draft?.project?.starter?.title} /></label>
          <label>Starter file URL<input name="starterUrl" type="url" maxLength={2048} defaultValue={draft?.project?.starter?.url} /></label></div>
        <label>Example submission<textarea name="projectExample" rows={3} maxLength={2400} defaultValue={draft?.project?.example} /></label>
        <label>Example link<input type="url" name="projectExampleUrl" maxLength={2048} defaultValue={draft?.project?.exampleUrl} /></label>
      </fieldset>}
      {error && <p className="dialog-error" role="alert">{error}</p>}
      <div className="button-row"><button type="button" className="button secondary" disabled={busy} onClick={close}>Cancel</button>
        <button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save draft'}</button></div>
    </form>
  </section>;
}

export function PathForm({ courses, close, published }: { courses: Pick<Course,'id' | 'title'>[]; close: () => void; published: () => void }) {
  const [selection, setSelection] = useState<number[]>([0, 0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    const data = new FormData(event.currentTarget);
    try {
      await api('learning/paths', { method: 'POST', body: JSON.stringify({
        title: data.get('title'), description: data.get('description'), targetRole:data.get('targetRole'),
        prerequisites:data.get('prerequisites'), courses: selection
      }) });
      published();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <section className="card content-card learning-form-card">
    <h2>Create a learning path</h2>
    <form className="field-form" onSubmit={submit}>
      <label>Path title<input name="title" required maxLength={120} /></label>
      <label>Path description<textarea name="description" required rows={3} maxLength={600} /></label>
      <label>Target role <small>Optional</small><input name="targetRole" maxLength={100} /></label>
      <label>Prerequisites <small>Optional</small><textarea name="prerequisites" rows={2} maxLength={800} /></label>
      {selection.map((id, index) => <label key={index}>Course {index + 1}
        <select value={id || ''} required onChange={(event) => setSelection(selection.map((value, position) => position === index ? Number(event.target.value) : value))}>
          <option value="">Select a published course</option>{courses.filter((course) => course.id === id || !selection.includes(course.id)).map((course) =>
            <option value={course.id} key={course.id}>{course.title}</option>)}
        </select>
      </label>)}
      <div className="button-row">
        {selection.length < Math.min(8, courses.length) && <button type="button" className="button secondary" onClick={() => setSelection([...selection, 0])}><Plus size={17} /> Add course</button>}
        {selection.length > 2 && <button type="button" className="text-link" onClick={() => setSelection(selection.slice(0, -1))}>Remove last course</button>}
      </div>
      {error && <p className="dialog-error" role="alert">{error}</p>}
      <div className="button-row"><button type="button" className="button secondary" disabled={busy} onClick={close}>Cancel</button>
        <button className="button primary" disabled={busy}>{busy ? 'Publishing…' : 'Publish learning path'}</button></div>
    </form>
  </section>;
}
