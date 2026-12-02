'use client';

import { useId, useState } from 'react';
import type { Project } from './data';

export function applicationData(form: FormData, questions: string[]) {
  const resume = form.get('resume');
  if (resume instanceof File && !resume.name) form.delete('resume');
  const answers = form.getAll('screeningAnswer');
  form.delete('screeningAnswer');
  if (questions.length) form.set('screeningAnswers',JSON.stringify(questions.map((question,index) => ({ question, answer: answers[index] }))));
  return form;
}

export function JobApplicationFields({ questions, projects, setFileError, fileError }: {
  questions: string[]; projects: Project[]; setFileError: (error: string) => void; fileError: string;
}) {
  const [source, setSource] = useState<'file' | 'link'>('file');
  const hint = useId();
  return <>
    {!!questions.length && <fieldset className="hiring-questions"><legend>Screening questions</legend>
      {questions.map((question) => <label key={question}>{question}<textarea name="screeningAnswer" rows={2} maxLength={700} required /></label>)}
    </fieldset>}
    <label>Note to the hiring team <small>Optional</small><textarea name="note" rows={3} maxLength={2000} /></label>
    <fieldset className="resume-field">
      <legend>Résumé <small>Optional</small></legend>
      <div className="filter-tabs resume-switch">
        <button type="button" aria-pressed={source === 'file'} onClick={() => setSource('file')}>Upload PDF</button>
        <button type="button" aria-pressed={source === 'link'} onClick={() => { setSource('link'); setFileError(''); }}>Use a link</button>
      </div>
      {source === 'file' ? <>
        <input className="resume-input" aria-label="Résumé PDF" type="file" name="resume" accept=".pdf,application/pdf" aria-describedby={hint}
          onChange={(event) => {
            const file = event.target.files?.[0];
            setFileError(file && (!file.name.toLowerCase().endsWith('.pdf') || file.size > 5 * 1024 * 1024)
              ? 'Choose a PDF that is 5 MB or smaller.' : '');
          }} />
        <p id={hint} className={fileError ? 'form-error' : 'field-hint'} role={fileError ? 'alert' : undefined}>
          {fileError || 'Up to 5 MB. Only you and the employer can download the file.'}</p>
      </> : <input type="url" aria-label="Résumé link" name="resumeUrl" placeholder="https://…" maxLength={2048} />}
    </fieldset>
    <fieldset className="job-application-project">
      <legend>Share a project <small>Optional</small></legend>
      <p className="field-hint">Include a project that shows your contribution to relevant work.</p>
      <select name="projectId" aria-label="Project to share"><option value="">Select a project</option>
        {projects.map((item) => <option key={item.id} value={item.id}>{item.title}{item.verifiedAt ? ' · Confirmed' : ''}</option>)}
      </select>
    </fieldset>
  </>;
}
