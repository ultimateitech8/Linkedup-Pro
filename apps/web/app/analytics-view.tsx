'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { ChartNoAxesCombined, RefreshCw } from 'lucide-react';
import { useApiResource } from './api-resource';
import { CampaignReport, CompanyReport, HiringReport } from './analytics-business';
import { dateRanges, shortDate, type AnalyticsDays, type CampaignActivity, type CompanyActivity, type HiringActivity, type PersonalAnalytics, type Range } from './analytics-data';
import { PersonalReport } from './analytics-personal';
import { PlanNotice } from './plan-access';
import { FilterTabs } from './views';

const reports = { personal: 'Profile & content', companies: 'Companies', hiring: 'Hiring', campaigns: 'Campaigns' } as const;
type ReportKey = keyof typeof reports;

function Report<T extends { range: Range }>({ name, days, revision, render }: {
  name: ReportKey; days: AnalyticsDays; revision: number; render: (data: T) => ReactNode;
}) {
  const { snapshot, refresh } = useApiResource<T>(`analytics/${name}?days=${days}`, revision);
  if (!snapshot) return <p className="muted" role="status">Loading analytics…</p>;
  if ('error' in snapshot) return <div className="card content-card analytics-section">
    <p className="dialog-error" role="alert">{snapshot.error}</p><button className="button secondary analytics-retry" onClick={refresh}>Try again</button>
  </div>;
  return <>
    <p className="analytics-meta analytics-coverage">{shortDate(snapshot.data.range.from)} to {shortDate(snapshot.data.range.through)} · UTC</p>
    {render(snapshot.data)}
  </>;
}

export function AnalyticsView() {
  const router = useRouter();
  const params = useSearchParams();
  const tab = (Object.keys(reports) as ReportKey[]).find((key) => key === params.get('tab')) ?? 'personal';
  const id = Number(params.get('company'));
  const company = Number.isSafeInteger(id) && id > 0 ? id : undefined;
  const [days, setDays] = useState<AnalyticsDays>(30);
  const [revision, setRevision] = useState(0);
  const { snapshot: access } = useApiResource<Record<ReportKey, 'all' | 'companies' | 'none'>>('analytics/access', revision, true);
  const scope = access && 'data' in access ? access.data[tab] : 'none';
  const selectedDays = days === 90 && scope === 'none' ? 30 : days;
  return <div className="analytics-workspace">
    <header className="analytics-banner"><div><h1>Analytics</h1><p>See how members discover your work and engage with your business.</p></div>
      <ChartNoAxesCombined size={85} strokeWidth={1.2} aria-hidden="true" /></header>
    <div className="analytics-tools">
      <FilterTabs values={Object.values(reports)} current={reports[tab]} change={(label) => {
        const key = (Object.keys(reports) as ReportKey[]).find((item) => reports[item] === label);
        if (key) router.push(key === 'personal' ? '/analytics' : `/analytics?tab=${key}`);
      }} />
      <div className="analytics-range-tools">
        <label><span>Date range</span><select value={selectedDays} onChange={(event) => setDays(Number(event.target.value) as AnalyticsDays)}>
          {dateRanges.map((value) => <option value={value} disabled={value === 90 && scope === 'none'} key={value}>Last {value} days</option>)}
        </select></label>
        <button className="button secondary" onClick={() => setRevision((value) => value + 1)}><RefreshCw size={16} /> Refresh</button>
      </div>
    </div>
    {access && 'data' in access && scope === 'none' && <PlanNotice>This report includes up to 30 days. Select a plan with 90-day reporting for a longer view.</PlanNotice>}
    {access && 'error' in access && <p className="muted" role="status">Extended report access couldn’t be verified. Refresh to try again.</p>}
    {scope === 'companies' && selectedDays === 90 && <p className="muted">This report covers only the Premium Company Pages you manage.</p>}
    {company && (tab==='companies' || tab==='hiring') && <Link className="text-link" href={`/companies/${company}`}>Back to company</Link>}
    {tab === 'personal' && <Report<PersonalAnalytics> name={tab} days={selectedDays} revision={revision} render={(data) => <PersonalReport report={data} />} />}
    {tab === 'companies' && <Report<{ range: Range; trackingSince: string; companies: CompanyActivity[] }> name={tab} days={selectedDays} revision={revision}
      render={(data) => <>
        {data.companies.length > 0 && data.range.from < data.trackingSince && <p className="analytics-meta">
          Dated tracking for company visits, update impressions, and new followers began on {shortDate(data.trackingSince)}.
        </p>}
        <CompanyReport companies={company ? data.companies.filter((entry) => entry.id===company) : data.companies} />
      </>} />}
    {tab === 'hiring' && <Report<{ range: Range; jobs: HiringActivity[] }> name={tab} days={selectedDays} revision={revision}
      render={(data) => <HiringReport jobs={company ? data.jobs.filter((job) => job.companyId===company) : data.jobs} />} />}
    {tab === 'campaigns' && <Report<{ range: Range; campaigns: CampaignActivity[] }> name={tab} days={selectedDays} revision={revision}
      render={(data) => <CampaignReport campaigns={data.campaigns} />} />}
  </div>;
}
