'use client';

import { useSearchParams } from 'next/navigation';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Bell, Search, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { useApiMutation, useApiResource } from './api-resource';
import type { Action, Dashboard } from './data';
import { JobResults } from './job-results';
import { employmentTypes, experienceLevels, salaryCurrencies, workModes } from './job-listing-fields';
import { positiveRouteId } from './workspace-routes';

const filterLabels = {
  q: 'Keyword', location: 'Location', postedWithin: 'Date posted', mode: 'Work mode', applyType: 'Application type',
  companyId: 'Company', experience: 'Experience level', type: 'Employment type', salary: 'Annual minimum', currency: 'Currency'
};
type FilterKey = keyof typeof filterLabels;
type Filters = Partial<Record<FilterKey, string>>;
type CompanyOption = { id: number; name: string };
const filterKeys = Object.keys(filterLabels) as FilterKey[];
const alertKeys = ['q', 'location', 'mode', 'type', 'companyId'] as const;
const dateOptions = { '24h': 'Past 24 hours', '7d': 'Past week', '30d': 'Past month' };
const applicationOptions = { internal: 'On Linkedup Pro', external: 'Employer website' };

function paramsFor(filters: Filters) {
  const params = new URLSearchParams();
  for (const key of filterKeys) {
    const value = filters[key]?.trim();
    if (value) params.set(key, value);
  }
  return params;
}

function filtersFromUrl(values: Pick<URLSearchParams,'get'>): Filters {
  const pick = (key: string, options: readonly string[], fallback?: string) => {
    const value = values.get(key) ?? (fallback && values.get(fallback));
    return value && options.includes(value) ? value : undefined;
  };
  const company = values.get('companyId');
  const currency = pick('currency', salaryCurrencies);
  const salary = values.get('salary');
  return {
    q: values.get('q')?.trim().slice(0,120), location: values.get('location')?.trim().slice(0,120),
    postedWithin: pick('postedWithin', Object.keys(dateOptions)), applyType: pick('applyType', Object.keys(applicationOptions)),
    mode: pick('mode', workModes, 'workMode'), type: pick('type', employmentTypes, 'employmentType'),
    experience: pick('experience', experienceLevels), companyId: positiveRouteId(company) ? company : undefined,
    currency, salary: currency && salary && /^\d+$/.test(salary) && Number(salary) <= 100000000 ? salary : undefined
  };
}

function CompanyFilter({ selected, selectedId, choose }: { selected?: CompanyOption; selectedId?: string; choose: (company?: CompanyOption) => void }) {
  const [search, setSearch] = useState('');
  const { snapshot, refresh } = useApiResource<CompanyOption[]>(`job-search/companies?q=${encodeURIComponent(search.trim())}`);
  const matches = snapshot && 'data' in snapshot ? snapshot.data : [];
  const options = selected && !matches.some(({ id }) => id === selected.id) ? [selected, ...matches] : matches;
  return <div className="job-company-filter">
    <label>Find a company<input type="search" value={search} maxLength={120} placeholder="Search company names"
      onChange={(event) => setSearch(event.target.value)} /></label>
    <select aria-label="Company" value={selectedId ?? ''} onChange={(event) => choose(options.find(({ id }) => String(id) === event.target.value))}>
      <option value="">Any company</option>
      {selectedId && !options.some(({ id }) => String(id) === selectedId) && <option value={selectedId}>Selected company</option>}
      {options.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
    </select>
    {snapshot && 'error' in snapshot && <button type="button" className="text-link" onClick={refresh}>Retry company search</button>}
  </div>;
}

function SearchAlert({ filters }: { filters: URLSearchParams }) {
  const [created, setCreated] = useState(false);
  const mutation = useApiMutation();
  if (!filters.size) return null;
  const values: Record<string, string> = Object.fromEntries(filters);
  if (!Object.keys(values).every((key) => alertKeys.some((allowed) => key === allowed))) return <p className="field-hint job-alert-limit">
    An exact alert isn’t available with these filters. Alerts support keyword, location, work mode, employment type and company.
  </p>;
  return <div className="job-search-alert">
    {created ? <p className="form-status" role="status">Job alert created.</p> : <button type="button" className="button secondary compact" disabled={mutation.busy}
      onClick={async () => { if (await mutation.save('job-alerts', values)) setCreated(true); }}><Bell size={16} /> Create alert</button>}
    {mutation.error && <p className="form-error" role="alert">{mutation.error}</p>}
  </div>;
}

export function JobFinder({ dashboard, action }: { dashboard: Dashboard; action: Action }) {
  const location = useSearchParams();
  const applied = filtersFromUrl(location);
  const recommend = location.get('tab') === 'recommended';
  const [draft, setDraft] = useState<Filters>(applied);
  const [company, setCompany] = useState<CompanyOption>();
  const [advanced, setAdvanced] = useState(false);
  const [filterError, setFilterError] = useState('');
  const advancedId = useId();
  const params = paramsFor(applied);
  const filterQuery = params.toString();
  const lastApplied = useRef(filterQuery);
  const query = new URLSearchParams(params);
  query.set('recommend', recommend ? 'yes' : 'no');
  const search = query.toString();

  useEffect(() => {
    if (filterQuery === lastApplied.current) return;
    lastApplied.current = filterQuery;
    setDraft(Object.fromEntries(new URLSearchParams(filterQuery)));
    setFilterError('');
  }, [filterQuery]);

  function apply(filters: Filters, recommended = recommend) {
    const next = paramsFor(filters);
    lastApplied.current = next.toString();
    if (recommended) next.set('tab','recommended');
    const href = next.size ? '/jobs?' + next.toString() : '/jobs';
    if (window.location.pathname + window.location.search !== href) window.history.pushState(null,'',href);
  }

  function updateDraft(key: FilterKey, value: string) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function clear(key: FilterKey) {
    const values = key === 'currency' || key === 'salary' ? { currency: '', salary: '' } : { [key]: '' };
    apply({ ...applied, ...values });
    setDraft((current) => ({ ...current, ...values }));
    if (key === 'companyId') setCompany(undefined);
    setFilterError('');
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const salary = Number(draft.salary);
    if (draft.salary && (!Number.isInteger(salary) || salary < 0 || salary > 100000000)) {
      setAdvanced(true);
      setFilterError('Enter an annual minimum between 0 and 100,000,000.');
      return;
    }
    if (draft.salary && !draft.currency) {
      setAdvanced(true);
      setFilterError('Choose a currency for the annual minimum.');
      return;
    }
    setFilterError('');
    apply(draft);
    setAdvanced(false);
  }

  function quickFilter(key: 'postedWithin' | 'mode' | 'applyType', options: Record<string, string>) {
    return <label><span className="sr-only">{filterLabels[key]}</span><select aria-label={filterLabels[key]} value={draft[key] ?? ''} onChange={(event) => {
      const value = event.target.value;
      updateDraft(key, value);
      apply({ ...applied, [key]: value });
    }}><option value="">{filterLabels[key]}</option>{Object.entries(options).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>;
  }

  function chip(key: FilterKey, value: string) {
    if (key === 'postedWithin') return dateOptions[value as keyof typeof dateOptions];
    if (key === 'applyType') return applicationOptions[value as keyof typeof applicationOptions];
    if (key === 'companyId') return company && String(company.id) === value ? company.name : 'Company';
    if (key === 'salary') return `Annual minimum ${Number(value).toLocaleString('en')} ${applied.currency}`;
    return value;
  }

  return <div className="job-explore">
    <form className="card job-search-form" onSubmit={submit}>
      <div className="job-search-bar">
        <label><span>Keyword</span><input aria-label="Search jobs" name="q" type="search" maxLength={120} placeholder="Job title, company or skill"
          value={draft.q ?? ''} onChange={(event) => updateDraft('q', event.target.value)} /></label>
        <label><span>Location</span><input name="location" maxLength={120} placeholder="City or region"
          value={draft.location ?? ''} onChange={(event) => updateDraft('location', event.target.value)} /></label>
        <button className="button primary" type="submit"><Search size={17} /> Search jobs</button>
      </div>
      <div className="job-quick-filters">
        {quickFilter('postedWithin', dateOptions)}
        {quickFilter('mode', Object.fromEntries(workModes.map((mode) => [mode, mode])))}
        {quickFilter('applyType', applicationOptions)}
        <button className="button secondary compact" type="button" aria-expanded={advanced} aria-controls={advancedId}
          onClick={() => setAdvanced(!advanced)}><SlidersHorizontal size={16} /> More filters</button>
      </div>
      <div id={advancedId} hidden={!advanced}>
        {advanced && <div className="job-advanced-filters">
          <CompanyFilter selected={company} selectedId={draft.companyId} choose={(value) => { setCompany(value); updateDraft('companyId', value ? String(value.id) : ''); }} />
          {([['experience', experienceLevels], ['type', employmentTypes], ['currency', salaryCurrencies]] as const).map(([key, options]) =>
            <label key={key}>{filterLabels[key]}<select name={key} aria-label={filterLabels[key]} value={draft[key] ?? ''} onChange={(event) => updateDraft(key, event.target.value)}>
              <option value="">Any</option>{options.map((option) => <option key={option}>{option}</option>)}
            </select></label>)}
          <label>Annual minimum<input name="salary" type="number" min={0} max={100000000} placeholder="e.g. 80000"
            value={draft.salary ?? ''} onChange={(event) => updateDraft('salary', event.target.value)} /></label>
          <button className="button secondary compact" type="submit">Apply filters</button>
        </div>}
      </div>
      {filterError && <p className="form-error" role="alert">{filterError}</p>}
      {!!params.size && <div className="job-applied-filters" aria-label="Applied filters">
        {filterKeys.flatMap((key) => {
          const value = params.get(key);
          return value && (key !== 'currency' || !params.has('salary')) ? [<button type="button" key={key} onClick={() => clear(key)}
            aria-label={`Remove ${filterLabels[key]} filter: ${chip(key, value)}`}>{chip(key, value)} <X size={14} aria-hidden="true" /></button>] : [];
        })}
        <button type="button" className="text-link" onClick={() => {
          setDraft({}); apply({}); setCompany(undefined); setFilterError('');
        }}>Clear all</button>
      </div>}
    </form>
    <div className="job-results-toolbar">
      <div className="filter-tabs" role="group" aria-label="Order job results">
        <button type="button" aria-pressed={recommend} onClick={() => apply(applied,true)}>Recommended</button>
        <button type="button" aria-pressed={!recommend} onClick={() => apply(applied,false)}>Newest</button>
      </div>
      <SearchAlert key={params.toString()} filters={params} />
    </div>
    <JobResults key={search} query={search} entries={dashboard.applications} action={action} />
  </div>;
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
