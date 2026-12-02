'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Target } from 'lucide-react';
import { useApiResource } from './api-resource';
import { AccountSearch, LeadSearch, SalesLoadError } from './sales-search-view';
import { SalesLists, SalesPipeline } from './sales-workspace';
import type { SalesWorkspace } from './sales-data';
import { PlanNotice } from './plan-access';
import { FilterTabs } from './views';

const tabs = ['Leads', 'Accounts', 'Pipeline', 'Lists'] as const;
type Tab = typeof tabs[number];
type SalesRoute = { tab: Tab; listId?: number; pipeline?: 'accounts' | 'due' };

function readSalesRoute(params: Pick<URLSearchParams,'get'>): SalesRoute {
  const tab = tabs.find((item) => item.toLowerCase() === params.get('tab')) ?? 'Leads';
  const list = Number(params.get('list'));
  const view = params.get('view');
  return { tab, listId: Number.isInteger(list) && list > 0 ? list : undefined,
    pipeline: view === 'accounts' || view === 'due' ? view : undefined };
}

export function SalesView({ showPerson, message, revision }: {
  showPerson: (id: string) => void; message: (id: string) => void; revision?: number;
}) {
  const router = useRouter();
  const route = readSalesRoute(useSearchParams());
  const workspaceTab = route?.tab === 'Pipeline' || route?.tab === 'Lists';
  const { snapshot, refresh } = useApiResource<SalesWorkspace>(workspaceTab ? 'sales/workspace' : null, revision);
  const searchTab = route?.tab === 'Leads' || route?.tab === 'Accounts';
  const { snapshot: access, refresh: refreshAccess } = useApiResource<{ advancedSearch: boolean }>(searchTab ? 'billing/access' : null, undefined, searchTab);
  const advanced = access && 'data' in access ? access.data.advancedSearch : false;

  return <div className="sales">
    <header className="sales-banner"><div><h1>Sales</h1><p>Find leads, research companies, and manage your follow-ups.</p></div>
      <Target size={89} strokeWidth={1.15} aria-hidden="true" /></header>
    <FilterTabs values={[...tabs]} current={route?.tab ?? 'Leads'} change={(value) => {
      router.push(value === 'Leads' ? '/sales' : `/sales?tab=${value.toLowerCase()}`);
    }} />
    {searchTab && access && 'data' in access && !advanced && <PlanNotice>Keyword and location search are available on Free. Choose a plan with advanced filters to narrow your results further.</PlanNotice>}
    {searchTab && access && 'error' in access && <SalesLoadError message={access.error} retry={refreshAccess} />}
    {route?.tab === 'Leads' && <LeadSearch key={String(advanced)} advanced={advanced} showPerson={showPerson} changed={refresh} />}
    {route?.tab === 'Accounts' && <AccountSearch key={String(advanced)} advanced={advanced} changed={refresh} />}
    {workspaceTab && <>
      {!snapshot && <p className="muted" role="status">Loading your sales workspace…</p>}
      {snapshot && 'error' in snapshot && <SalesLoadError message={snapshot.error} retry={refresh} />}
      {snapshot && 'data' in snapshot && (route.tab === 'Pipeline'
        ? <SalesPipeline key={route.pipeline ?? 'leads'} workspace={snapshot.data} refresh={refresh}
          initial={route.pipeline} showPerson={showPerson} message={message} />
        : <SalesLists workspace={snapshot.data} selectedId={route.listId} showPerson={showPerson} refresh={refresh} />)}
    </>}
  </div>;
}
