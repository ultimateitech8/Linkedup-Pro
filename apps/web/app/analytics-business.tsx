'use client';

import Link from 'next/link';
import { useState } from 'react';
import { BarChart3, Building2 } from 'lucide-react';
import { Empty } from './components';
import { useApiResource } from './api-resource';
import { MetricGrid, ReportTable } from './analytics-personal';
import { numberText, type CampaignActivity, type CompanyActivity, type HiringActivity } from './analytics-data';

export function CompanyReport({ companies }: { companies: CompanyActivity[] }) {
  const [companyId, setCompanyId] = useState<number>();
  const company = companies.find((item) => item.id === companyId) ?? companies[0];
  if (!company) return <Empty title="No managed company pages">
    Company analytics are available to page owners and admins.
  </Empty>;

  return <>
    <section className="card content-card analytics-company-heading">
      <div><h2><Building2 size={20} /> {company.name}</h2><p className="analytics-meta">{company.industry} · {company.headquarters}</p>
        <Link className="text-link" href={`/companies/${company.id}`}>Open company page</Link>
      </div>
      {companies.length > 1 && <select aria-label="Choose company" value={company.id} onChange={(event) => setCompanyId(Number(event.target.value))}>
        {companies.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
      </select>}
    </section>
    <MetricGrid values={[
      { label: 'Company page views', count: company.views }, { label: 'Unique visitors', count: company.visitors },
      { label: 'Current followers', count: company.followers }, { label: 'Current team members', count: company.teamSize }
    ]} />
    <CompanyHiringTraffic company={company} />
    <div className="analytics-columns">
      <section className="card content-card analytics-section">
        <h2>Company activity</h2>
        <dl className="analytics-count-list">
          <div><dt>New active followers</dt><dd>{numberText(company.newFollowers)}</dd></div>
          <div><dt>Public updates published</dt><dd>{numberText(company.updates)}</dd></div>
          <div><dt>Update impressions</dt><dd>{numberText(company.updateImpressions)}</dd></div>
          <div><dt>Jobs posted</dt><dd>{numberText(company.newJobs)}</dd></div>
          <div><dt>Currently open jobs</dt><dd>{numberText(company.openJobs)}</dd></div>
        </dl>
      </section>
      <section className="card content-card analytics-section">
        <h2>Follower locations</h2>
        {company.locations.length > 0 ? <dl className="analytics-count-list">
          {company.locations.map(({ location, followers }) => <div key={location}><dt>{location}</dt><dd>{numberText(followers)}</dd></div>)}
        </dl> : <p className="muted">A location appears after at least three current followers list it on their profiles.</p>}
      </section>
    </div>
  </>;
}

const trafficLabels = { overview: 'Company overview', jobs: 'Company jobs', update: 'Company updates', project: 'Verified projects' };

function CompanyHiringTraffic({ company }: { company: CompanyActivity }) {
  const { hiringTraffic } = company;
  if (!hiringTraffic) return null;
  return <section className="card content-card analytics-section company-hiring-traffic" aria-labelledby="company-hiring-traffic">
    <h2 id="company-hiring-traffic">Company-to-hiring activity</h2>
    <p className="muted">Tracks signed-in visits and Linkedup Pro applications. Each application is credited to the last company link used in the previous seven days.</p>
    <dl className="company-traffic-totals">
      <div><dt>Company page visitors</dt><dd>{numberText(company.visitors)}</dd></div>
      <div><dt>Job detail visitors from company links</dt><dd>{numberText(hiringTraffic.jobVisitors)}</dd></div>
      <div><dt>Applications from company links</dt><dd>{numberText(hiringTraffic.applications)}</dd></div>
    </dl>
    <ReportTable label="Company hiring sources" headers={['Source','Job detail visitors','Applications']}>
      {hiringTraffic.channels.map((row) => <tr key={row.source}>
        <th scope="row">{trafficLabels[row.source]}</th><td>{numberText(row.viewers)}</td><td>{numberText(row.applications)}</td>
      </tr>)}
    </ReportTable>
    {hiringTraffic.items.length > 0 && <>
      <h3>Updates and projects driving applications</h3>
      <ReportTable label="Company update and project performance" headers={['Update or project','Job detail visitors','Applications']}>
        {hiringTraffic.items.map((item) => <tr key={`${item.source}:${item.itemId}`}>
          <th scope="row">{item.label}</th><td>{numberText(item.viewers)}</td><td>{numberText(item.applications)}</td>
        </tr>)}
      </ReportTable>
    </>}
  </section>;
}

export function CompanyHiringTrafficPreview({ id }: { id: number }) {
  const { snapshot, refresh } = useApiResource<{ companies: CompanyActivity[] }>(`analytics/companies?company=${id}&days=30`);
  if (!snapshot) return <p className="muted" role="status">Loading company-to-hiring activity…</p>;
  if ('error' in snapshot) return <p className="form-error" role="alert">{snapshot.error} <button type="button" className="text-link" onClick={refresh}>Try again</button></p>;
  const company = snapshot.data.companies.find((entry) => entry.id===id);
  return company ? <><p className="muted">Last 30 days</p><CompanyHiringTraffic company={company} /></> : null;
}

function responseTime(hours: number | null) {
  if (hours === null) return '—';
  if (hours < 1 / 60) return 'Under 1 min';
  if (hours < 1) return `${numberText(Math.round(hours * 60))} min`;
  if (hours < 24) return `${numberText(Math.round(hours * 10) / 10)} hr`;
  return `${numberText(Math.round(hours / 24 * 10) / 10)} days`;
}

export function HiringReport({ jobs }: { jobs: HiringActivity[] }) {
  if (!jobs.length) return <Empty title="No managed jobs in this date range">
    Applications and hiring stages appear here for jobs you manage.
  </Empty>;
  const sum = (key: 'received' | 'responded' | 'interviews' | 'offers') => jobs.reduce((total, job) => total + job[key], 0);
  return <>
    <MetricGrid values={[
      { label: 'Applications received', count: sum('received') }, { label: 'Applications with a response', count: sum('responded') },
      { label: 'At interview stage', count: sum('interviews') }, { label: 'At offer stage', count: sum('offers') }
    ]} />
    <div className="analytics-columns">
      {jobs.map((job) => <section className="card content-card analytics-section" key={job.id}>
        <div className="section-heading analytics-job-heading"><h2>{job.title}</h2><span className={`status ${job.closed ? '' : 'green'}`}>{job.closed ? 'Closed' : 'Open'}</span></div>
        <p className="analytics-meta">{job.company} · {numberText(job.received)} {job.received === 1 ? 'application' : 'applications'} received</p>
        <dl className="analytics-count-list">
          <div><dt>Submitted</dt><dd>{numberText(job.submitted)}</dd></div>
          <div><dt>In review</dt><dd>{numberText(job.reviewing)}</dd></div>
          <div><dt>Shortlisted</dt><dd>{numberText(job.shortlisted)}</dd></div>
          <div><dt>Interview</dt><dd>{numberText(job.interviews)}</dd></div>
          <div><dt>Offer</dt><dd>{numberText(job.offers)}</dd></div>
          <div><dt>Hired</dt><dd>{numberText(job.hired)}</dd></div>
          <div><dt>Not selected</dt><dd>{numberText(job.rejected)}</dd></div>
          <div><dt>Median time to first response</dt><dd>{responseTime(job.medianResponseHours)}</dd></div>
        </dl>
      </section>)}
    </div>
  </>;
}

export function CampaignReport({ campaigns }: { campaigns: CampaignActivity[] }) {
  if (!campaigns.length) return <Empty title="No published campaigns to report">
    <Link className="text-link" href="/advertising">Open Campaigns</Link>
  </Empty>;
  const sum = (key: 'impressions' | 'clicks' | 'leads') => campaigns.reduce((total, campaign) => total + campaign[key], 0);
  return <>
    <MetricGrid values={[
      { label: 'Campaign impressions', count: sum('impressions') },
      { label: 'CTA clicks', count: sum('clicks') },
      { label: 'Consented leads', count: sum('leads') }
    ]} />
    <section className="card content-card analytics-section">
      <h2><BarChart3 size={20} /> Campaign performance</h2>
      <ReportTable label="Campaign performance" headers={['Campaign', 'Impressions', 'Unique reach', 'Clicks', 'Leads']}>
        {campaigns.map((campaign) => <tr key={campaign.id}><th scope="row">
          <Link className="text-link" href={`/advertising?campaign=${campaign.id}`}>{campaign.name}</Link>
          <small>{campaign.company} · {campaign.format}</small>
        </th><td>{numberText(campaign.impressions)}</td><td>{numberText(campaign.reach)}</td>
          <td>{numberText(campaign.clicks)}</td><td>{numberText(campaign.leads)}</td></tr>)}
      </ReportTable>
    </section>
  </>;
}
