'use client';

import { useState, type FormEvent } from 'react';
import { Bell, Search, Trash2 } from 'lucide-react';
import { useApiMutation, useApiResource } from './api-resource';
import { Empty, JobListItem } from './components';
import type { Action, Dashboard, Job } from './data';
import { employmentTypes, experienceLevels, salaryCurrencies, workModes } from './job-listing-fields';

const filterLabel = { mode: 'Location type', type: 'Employment type', experience: 'Experience level', currency: 'Currency' };
const filterOptions = { mode: workModes, type: employmentTypes, experience: experienceLevels, currency: salaryCurrencies };

export function JobFinder({ dashboard, action, open, initiallyRecommended }: {
  dashboard: Dashboard; action: Action; open: (id: number) => void; initiallyRecommended: boolean;
}) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [recommend, setRecommend] = useState(initiallyRecommended);
  const [created, setCreated] = useState(false);
  const mutation = useApiMutation();
  const filters = new URLSearchParams(query);
  const alert = Object.fromEntries(['q','location','mode','type'].flatMap((key) => filters.has(key) ? [[key,filters.get(key)]] : []));
  const { snapshot, refresh } = useApiResource<{ jobs: Job[]; more: boolean }>(
    `job-search?page=${page}&recommend=${recommend ? 'yes' : 'no'}${query ? '&'+query : ''}`);
  const result = snapshot && 'data' in snapshot ? snapshot.data : undefined;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const params = new URLSearchParams();
    for (const [key,value] of new FormData(event.currentTarget)) if (typeof value==='string' && value.trim()) params.set(key,value.trim());
    setPage(1); setQuery(params.toString()); setCreated(false);
  }

  return <>
    <form className="card content-card job-search-form" onSubmit={submit}>
      <div className="job-search-grid">
        <label>Keyword<input aria-label="Search jobs" name="q" maxLength={120} placeholder="Job title, company or skill" /></label>
        <label>Location<input name="location" maxLength={120} placeholder="City or region" /></label>
        {(['mode','type','experience'] as const).map((key) => <label key={key}>{filterLabel[key]}<select name={key}>
          <option value="">Any</option>{filterOptions[key].map((option) => <option key={option}>{option}</option>)}
        </select></label>)}
        <label>Annual minimum<input name="salary" type="number" min={0} max={100000000} placeholder="e.g. 80000" /></label>
        <label>Currency<select name="currency"><option value="">Any</option>{salaryCurrencies.map((item) => <option key={item}>{item}</option>)}</select></label>
      </div>
      <div className="button-row">
        <button className="button primary"><Search size={17} /> Search jobs</button>
        <button className="button secondary" type="button" aria-pressed={recommend}
          onClick={() => { setRecommend(!recommend); setPage(1); }}>Recommended for me</button>
        {!!Object.keys(alert).length && !filters.has('experience') && !filters.has('salary') &&
          <button type="button" className="button secondary" disabled={mutation.busy || created} onClick={async () => {
            if (await mutation.save('job-alerts',alert)) setCreated(true);
          }}><Bell size={17} /> Create alert for this search</button>}
      </div>
      {created && <p className="form-status" role="status">Job alert created.</p>}
      {mutation.error && <p className="form-error" role="alert">{mutation.error}</p>}
    </form>
    {!snapshot ? <p className="muted" role="status">Loading jobs…</p> : 'error' in snapshot ? <p className="form-error" role="alert">{snapshot.error}</p> :
      !result?.jobs.length ? <Empty title="No matching jobs">Try adjusting your search filters.</Empty> :
      <div className="jobs-grid">{result.jobs.map((job) => <JobListItem key={job.id} job={job} showJob={() => open(job.id)}
        application={dashboard.applications.find((item) => item.jobId===job.id)} save={async () => {
          if (await action(`jobs/${job.id}/save`,{ active: !job.saved },job.saved ? 'Job removed from saved' : 'Job saved')) refresh();
        }} />)}</div>}
    {(page>1 || result?.more) && <div className="button-row"><button className="button secondary" disabled={page===1} onClick={() => setPage(page-1)}>Previous</button>
      <button className="button secondary" disabled={!result?.more} onClick={() => setPage(page+1)}>Next</button></div>}
  </>;
}

type Alert = { id: number; q: string; company: string | null; location: string; mode: string; type: string };
export function JobAlerts() {
  const mutation = useApiMutation();
  const { snapshot, refresh } = useApiResource<Alert[]>('job-alerts');
  const alerts = snapshot && 'data' in snapshot ? snapshot.data : [];
  return <section className="card content-card">
    <div className="section-heading"><div><h2>Job alerts</h2><p className="muted">Get an in-app notification when a new listing matches an alert.</p></div>
      <span className="tile-icon"><Bell size={18} /></span></div>
    {(mutation.error || (snapshot && 'error' in snapshot && snapshot.error)) && <p className="form-error" role="alert">{mutation.error ||
      (snapshot && 'error' in snapshot && snapshot.error)}</p>}
    {snapshot && 'data' in snapshot && !alerts.length && <p className="muted">Create an alert from a search in Explore or from a company’s listing.</p>}
    {alerts.map((alert) => <article key={alert.id} className="job-alert-item">
      <p>{[alert.company,alert.q,alert.location,alert.mode,alert.type].filter(Boolean).join(' · ')}</p>
      <button className="button secondary compact" disabled={mutation.busy} onClick={async () => {
        if (await mutation.save(`job-alerts/${alert.id}`,{},'DELETE')) refresh();
      }}><Trash2 size={15} /> Remove alert</button>
    </article>)}
  </section>;
}
