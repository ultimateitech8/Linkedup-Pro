'use client';

import { useState } from 'react';
import type { Job } from './data';

export const workModes = ['Remote','Hybrid','On-site'];
export const employmentTypes = ['Full-time','Part-time','Internship','Contract'];
export const experienceLevels = ['Entry level','Mid-level','Senior','Lead','Executive'];
export const salaryCurrencies = ['INR','USD','EUR','GBP','CAD','AUD'];

export function JobListingFields({ listing, company }: { listing?: Job | null; company?: string }) {
  const [external, setExternal] = useState(Boolean(listing?.applyUrl));
  const [questions, setQuestions] = useState(listing?.screeningQuestions.length || 0);
  return <>
    <label>Job title<input name="title" autoFocus required maxLength={120} defaultValue={listing?.title} /></label>
    <div className="field-grid">
      <label>Company<input name="company" required maxLength={100} defaultValue={company || listing?.company}
        readOnly={Boolean(company || listing?.companyId)} /></label>
      <label>Location<input name="location" required maxLength={120} defaultValue={listing?.location} /></label>
    </div>
    <div className="field-grid">
      <label>Location type<select name="workMode" defaultValue={listing?.workMode}>{workModes.map((option) => <option key={option}>{option}</option>)}</select></label>
      <label>Employment type<select name="employmentType" defaultValue={listing?.employmentType}>{employmentTypes.map((option) => <option key={option}>{option}</option>)}</select></label>
    </div>
    <div className="field-grid">
      <label>Experience level<select name="experienceLevel" defaultValue={listing?.experienceLevel ?? ''}>
        <option value="">Any level</option>{experienceLevels.map((option) => <option key={option}>{option}</option>)}</select></label>
      <label>Expected response date<input type="date" name="responseDate" required defaultValue={listing?.responseDate} /></label>
      <label>Application deadline <small>Optional · End of day UTC</small><input type="date" name="applicationDeadline" defaultValue={listing?.applicationDeadline ?? ''} /></label>
    </div>
    <label>Pay range<input name="salary" placeholder="e.g. ₹12L–₹18L per year" required maxLength={80} defaultValue={listing?.salary} /></label>
    <div className="field-grid">
      <label>Annual minimum <small>Optional, for search filters</small><input name="salaryMin" type="number" min="0" max="100000000"
        defaultValue={listing?.salaryMin ?? ''} /></label>
      <label>Currency<select name="salaryCurrency" defaultValue={listing?.salaryCurrency ?? ''}>
        <option value="">Choose currency</option>{salaryCurrencies.map((option) => <option key={option}>{option}</option>)}</select></label>
    </div>
    <label>Required skills <small>Optional · up to 16, comma separated</small><input name="requiredSkills" maxLength={830}
      defaultValue={listing?.requiredSkills.join(', ')} placeholder="e.g. User research, Design systems" /></label>
    <label>Job description<textarea name="description" rows={4} required maxLength={4000} defaultValue={listing?.description} /></label>
    <label>How candidates apply<select value={external ? 'external' : 'internal'} onChange={(event) => setExternal(event.target.value==='external')}>
      <option value="internal">Apply on Linkedup Pro</option><option value="external">Employer website</option></select></label>
    {external ? <label>Application URL<input name="applyUrl" type="url" required maxLength={2048} defaultValue={listing?.applyUrl ?? ''} /></label> :
      <fieldset className="hiring-questions">
        <legend>Screening questions <small>Optional · up to 6</small></legend>
        {Array.from({ length: questions },(_,index) => <label key={index}>Question {index+1}<input name="screeningQuestion" maxLength={160}
          required defaultValue={listing?.screeningQuestions[index]} /></label>)}
        <div className="button-row">
          {questions<6 && <button type="button" className="button secondary compact" onClick={() => setQuestions(questions+1)}>Add question</button>}
          {questions>0 && <button type="button" className="text-link" onClick={() => setQuestions(questions-1)}>Remove last question</button>}
        </div>
      </fieldset>}
    <label>Interview stages <small>Optional · One per line, up to eight</small>
      <textarea name="interviewStages" rows={3} maxLength={808} defaultValue={listing?.interviewStages?.join('\n') ?? ''}
        placeholder="Intro call&#10;Work sample&#10;Team interview" /></label>
    <label className="guest-check"><input name="publiclyListed" type="checkbox" defaultChecked={listing?.publiclyListed} /> List this job on the public Jobs page</label>
  </>;
}
