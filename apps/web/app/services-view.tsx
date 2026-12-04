'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useState } from 'react';
import { BriefcaseBusiness, Building2, Pencil, Plus } from 'lucide-react';
import { Avatar, Empty } from './components';
import { ListingCard, ProviderPage } from './service-provider-view';
import { CompareQuotes, ServiceLoadError, ServiceRequests, ViewServiceRequest } from './service-request-view';
import { OfferingForm, ProviderForm } from './service-forms';
import { serviceProviderHref, type DirectoryOffering, type Offering, type Provider, type ServiceSummary } from './service-data';
import { useApiResource } from './api-resource';
import { FilterTabs } from './views';
import { CompareServices, ServiceDiscovery } from './service-discovery';
import { ManageServicePortfolio } from './service-portfolio';
import { ProjectBriefBoard, ViewProjectBrief } from './service-briefs';

const sectionLinks = { Discover: '/services', Saved: '/services?tab=saved', 'Project briefs': '/services?tab=briefs',
  'My requests': '/services?tab=requests', 'Provider dashboard': '/services?tab=manage' } as const;
type Section = keyof typeof sectionLinks;
type Route =
  | { kind: 'directory'; section: Section; received: boolean }
  | { kind: 'provider'; id: number; listing?: number }
  | { kind: 'brief'; id: number }
  | { kind: 'quoteGroup'; id: number }
  | { kind: 'request'; id: number };
const sections = Object.keys(sectionLinks);
const sectionByTab = new Map<string,Section>([['saved','Saved'],['briefs','Project briefs'],['requests','My requests'],['manage','Provider dashboard']]);

function readServiceRoute(params: Pick<URLSearchParams,'get'>): Route {
  const id = (field: string) => {
    const value = Number(params.get(field));
    return Number.isInteger(value) && value > 0 && value <= 2147483647 ? value : undefined;
  };
  const request = id('request');
  if (request) return { kind: 'request', id: request };
  const quoteGroup = id('quoteGroup');
  if (quoteGroup) return { kind: 'quoteGroup', id: quoteGroup };
  const brief = id('brief');
  if (brief) return { kind: 'brief', id: brief };
  const provider = id('provider');
  if (provider) return { kind: 'provider', id: provider, listing: id('listing') };
  const tab = params.get('tab');
  return { kind: 'directory', section: sectionByTab.get(tab ?? '') ?? 'Discover',
    received: params.get('side') === 'received' };
}

function ManageServices({ revision }: { revision?: number }) {
  const [panel, setPanel] = useState<{ type: 'page' } | { type: 'listing'; offering?: Offering } | null>(null);
  const { snapshot, refresh } = useApiResource<{ provider: Provider | null }>('services/manage', revision);
  const provider = snapshot && 'data' in snapshot ? snapshot.data.provider : undefined;
  const saved = () => { setPanel(null); refresh(); };
  return <>
    {!snapshot && <p className="muted" role="status">Loading your service page…</p>}
    {snapshot && 'error' in snapshot && <ServiceLoadError message={snapshot.error} refresh={refresh} />}
    {provider === null && <section className="card content-card service-first-page">
      <div className="tile-icon"><Building2 size={23} /></div>
      <h2>Offer your services</h2>
      <p>Set up a service page and add the work clients can hire you for.</p>
      <button className="button primary" onClick={() => setPanel({ type: 'page' })}><Plus size={17} /> Create service page</button>
    </section>}
    {provider && <>
      <section className="card content-card service-manage-summary">
        <div className="service-person"><Avatar person={provider} size={48} /><div><h2>{provider.name}</h2><p className="muted">{provider.headline}</p></div></div>
        <div className="service-actions"><span className={`status ${provider.accepting ? 'green' : ''}`}>{provider.accepting ? 'Accepting new requests' : 'New requests paused'}</span>
          <Link className="button secondary" href={serviceProviderHref(provider.id)}>View service page</Link>
          <button className="button secondary" onClick={() => setPanel({ type: 'page' })}><Pencil size={16} /> Edit service page</button>
        </div>
      </section>
      <ServiceRequests initial="Received" revision={revision} providerQueue />
      <div className="section-heading service-listing-heading"><h2>Your listings</h2>
        <button className="button primary" onClick={() => setPanel({ type: 'listing' })}><Plus size={17} /> Add listing</button></div>
      {provider.offerings.length ? <div className="service-listing-grid">{provider.offerings.map((offering) =>
        <ListingCard key={offering.id} offering={offering} location={offering.location || provider.location}
          action={<button className="button secondary" onClick={() => setPanel({ type: 'listing', offering })}>Edit listing</button>} />)}</div> :
        <Empty title="Your page has no listings yet" />}
      <ManageServicePortfolio provider={provider} refresh={refresh} />
    </>}
    {panel?.type === 'page' && <ProviderForm provider={provider ?? undefined} close={() => setPanel(null)} saved={saved} />}
    {panel?.type === 'listing' && <OfferingForm offering={panel.offering} providerLocation={provider?.location} close={() => setPanel(null)} saved={saved} />}
  </>;
}

export function ProfileService({ memberId, mine, close }: { memberId: string; mine?: boolean; close?: () => void }) {
  const { snapshot } = useApiResource<{ provider: ServiceSummary | null }>('services/member/' + encodeURIComponent(memberId));
  if (!snapshot || 'error' in snapshot) return null;
  const summary = snapshot.data.provider;
  if (!summary && !mine) return null;
  return <section className={mine ? 'card content-card service-profile' : 'member-projects service-profile'}>
    {mine ? <h2>Services</h2> : <h3>Services</h3>}
    {summary && <p>{summary.headline}</p>}
    <Link className="text-link" href={summary ? serviceProviderHref(summary.id) : '/services?tab=manage'} onClick={close}>
      <BriefcaseBusiness size={16} /> {summary ? 'View service page' : 'Offer your services'}
    </Link>
  </section>;
}

export function ServicesView({ requesterId, requesterName, revision }: { requesterId: string; requesterName: string; revision?: number }) {
  const router = useRouter();
  const route = readServiceRoute(useSearchParams());
  const [comparison,setComparison] = useState<{ id: number; title: string }[]>([]);
  const toggle = ({ id,title }: DirectoryOffering) => setComparison((list) => list.some((item) => item.id === id)
    ? list.filter((item) => item.id !== id) : list.length < 3 ? [...list,{ id,title }] : list);

  if (route.kind === 'provider') return <ProviderPage key={`${route.id}:${route.listing ?? ''}`} id={route.id} listing={route.listing}
    requesterId={requesterId} requesterName={requesterName} />;
  if (route.kind === 'brief') return <ViewProjectBrief key={route.id} id={route.id} revision={revision} />;
  if (route.kind === 'quoteGroup') return <CompareQuotes key={route.id} id={route.id} revision={revision} />;
  if (route.kind === 'request') return <ViewServiceRequest key={route.id} id={route.id} revision={revision} />;
  return <div className="services">
    <header className="services-banner"><div><h1>Services</h1>
      <p>Find freelancers and consultants for your next project.</p></div><BriefcaseBusiness size={88} strokeWidth={1.12} aria-hidden="true" /></header>
    <FilterTabs values={sections} current={route.section} change={(value) => router.push(sectionLinks[value as Section])} />
    {(route.section === 'Discover' || route.section === 'Saved') && <>
      <CompareServices selection={comparison} remove={(id) => setComparison((list) => list.filter((item) => item.id !== id))} clear={() => setComparison([])}
        requesterId={requesterId} requesterName={requesterName} />
      <ServiceDiscovery key={route.section} comparison={comparison} toggle={toggle} savedOnly={route.section === 'Saved'} />
    </>}
    {route.section === 'Project briefs' && <ProjectBriefBoard revision={revision} />}
    {route.section === 'My requests' && <ServiceRequests key={String(route.received)} initial={route.received ? 'Received' : 'Sent'} revision={revision} />}
    {route.section === 'Provider dashboard' && <ManageServices revision={revision} />}
  </div>;
}
