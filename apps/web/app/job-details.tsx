'use client';

import { useApiResource } from './api-resource';
import type { JobSkillReport } from './ai-data';

export function SkillMatch({ jobId }: { jobId: number }) {
  const { snapshot, refresh } = useApiResource<JobSkillReport>(`ai/jobs/${jobId}/fit`);
  return <section className="job-match" aria-label="Why this job">
    <h2>Why this job</h2>
    {!snapshot ? <p className="muted" role="status">Comparing your profile skills…</p> : 'error' in snapshot ? <div role="alert">
      <p className="form-error">{snapshot.error}</p><button type="button" className="text-link" onClick={refresh}>Try again</button>
    </div> : <>
      <p><strong>{snapshot.data.matched.length} of {snapshot.data.requiredSkills.length}</strong> required skills listed on your profile</p>
      {!!snapshot.data.matched.length && <div className="job-match-group"><strong>On your profile</strong>
        <div className="skill-list">{snapshot.data.matched.map((skill) => <span className="status green" key={skill}>{skill}</span>)}</div></div>}
      {!!snapshot.data.missingFromProfile.length && <div className="job-match-group"><strong>Not listed on your profile</strong>
        <div className="skill-list">{snapshot.data.missingFromProfile.map((skill) => <span className="status" key={skill}>{skill}</span>)}</div></div>}
    </>}
  </section>;
}
