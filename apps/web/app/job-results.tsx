'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Empty, JobListItem } from './components';
import { api, type Action, type Application, type Job } from './data';

type SearchPage = { jobs: Job[]; more: boolean };
type SavedPage = { jobs: Job[]; next: number | null };
type JobPages = { jobs: Job[]; next: number | null; loading: boolean; error: string };

function useJobPages(query?: string) {
  const savedOnly = query === undefined;
  const [result, setResult] = useState<JobPages>({ jobs: [], next: savedOnly ? 0 : 1, loading: true, error: '' });
  const { loading, next } = result;

  useEffect(() => {
    if (!loading || next === null) return;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    const request = savedOnly ? api<SavedPage>(next ? `saved-jobs?after=${next}` : 'saved-jobs', options)
      : api<SearchPage>(`job-search?${query}&page=${next}`, options)
        .then((page) => ({ jobs: page.jobs, next: page.more ? next + 1 : null }));
    void request.then((page) => {
      if (controller.signal.aborted) return;
      setResult((current) => {
        const jobs = new Map(current.jobs.map((job) => [job.id, job]));
        for (const job of page.jobs) if (!jobs.has(job.id)) jobs.set(job.id, job);
        return { jobs: [...jobs.values()], next: page.next, loading: false, error: '' };
      });
    }).catch((error: Error) => {
      if (!controller.signal.aborted) setResult((current) => ({ ...current, loading: false, error: error.message }));
    });
    return () => controller.abort();
  }, [loading, next, query, savedOnly]);

  const load = useCallback(() => {
    setResult((current) => current.loading || current.next === null ? current : { ...current, loading: true, error: '' });
  }, []);

  function update(id: number, changes: Partial<Job>) {
    setResult((current) => ({ ...current, jobs: savedOnly && changes.saved === false
      ? current.jobs.filter((job) => job.id !== id)
      : current.jobs.map((job) => job.id === id ? { ...job, ...changes } : job) }));
  }

  return { ...result, load, update };
}

function MoreJobs({ loading, error, load }: { loading: boolean; error: string; load: () => void }) {
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = sentinel.current;
    if (!element || loading || error || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      load();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [loading, error, load]);

  return <div className="job-list-more" ref={sentinel}>
    {loading && <div role="status"><div className="loading-indicator" aria-hidden="true" /><span className="sr-only">Loading jobs…</span></div>}
    {error && <div role="alert"><p className="form-error">{error}</p><button type="button" className="text-link" onClick={load}>Try again</button></div>}
    {!loading && !error && <button type="button" className={`text-link${typeof IntersectionObserver === 'undefined' ? '' : ' job-load-fallback'}`}
      onClick={load}>Load more jobs</button>}
  </div>;
}

export function JobResults({ query, entries, action }: {
  query?: string; entries: Application[]; action: Action;
}) {
  const { jobs, next, loading, error, load, update } = useJobPages(query);
  const [savingId, setSavingId] = useState<number | null>(null);
  const submitted = new Map(entries.map((application) => [application.jobId, application]));

  async function save(job: Job) {
    if (savingId !== null) return;
    setSavingId(job.id);
    try {
      const saved = !job.saved;
      if (await action(`jobs/${job.id}/save`, { active: saved }, saved ? 'Job saved' : 'Job removed from saved')) update(job.id, { saved });
    } finally { setSavingId(null); }
  }

  if (!jobs.length && next === null) return query === undefined ? <Empty title="No saved jobs yet">Bookmark a role in Explore to find it here.</Empty>
    : <Empty title="No matching jobs">Try adjusting your search filters.</Empty>;

  return <section className="job-results-list" aria-label={query === undefined ? 'Saved jobs' : 'Job results'}>
    {jobs.map((job) => <JobListItem key={job.id} job={job} from={query === undefined ? 'saved' : undefined} application={submitted.get(job.id)}
      save={() => void save(job)} saving={savingId !== null} />)}
    {next !== null && <MoreJobs loading={loading} error={error} load={load} />}
  </section>;
}
