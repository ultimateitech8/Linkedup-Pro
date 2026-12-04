'use client';

import { ReportAction } from './platform-report';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { Clock3, Globe2, Info, MapPin, MessageCircle } from 'lucide-react';
import { Avatar, Empty } from './components';
import { offeringDelivery, offeringPrice, serviceDate, serviceProviderHref, serviceWorkMode, type Offering, type Provider } from './service-data';
import { ServiceBookmark } from './service-discovery';
import { CaseStudyCards } from './service-portfolio';
import { NewServiceRequestForm } from './service-forms';
import { ServiceLoadError, ServiceRating } from './service-request-view';
import { useApiResource } from './api-resource';

export function ListingCard({ offering, location, action, showTitle = true }: {
  offering: Offering; location?: string; action?: ReactNode; showTitle?: boolean;
}) {
  return <article className="card service-listing-card">
    <div className="service-actions"><span className="status violet">{offering.category}</span>
      {!offering.active && <span className="status service-status">Hidden</span>}</div>
    {showTitle && <h2>{offering.title}</h2>}
    <p className="service-copy">{offering.description}</p>
    {location && <div className="service-card-meta"><span><MapPin size={15} /> {location}</span></div>}
    <div className="service-offer-facts"><strong>{offeringPrice(offering)}</strong>
      {offering.deliveryDays !== null && <span><Clock3 size={15} /> {offeringDelivery(offering.deliveryDays)}</span>}</div>
    {offering.pricingNote && <p className="service-meta">{offering.pricingNote}</p>}
    {action && <div className="service-actions">{action}</div>}
  </article>;
}

const detailSections = ['Overview', 'Portfolio', 'Reviews'] as const;

function ServiceLearnMore({ provider, selected, requestProposal }: {
  provider: Provider; selected?: Offering; requestProposal: (offering: Offering) => void;
}) {
  const [tab, setTab] = useState<typeof detailSections[number]>('Overview');
  const [offeringId, setOfferingId] = useState('');
  const activeOfferings = provider.offerings.filter((offering) => offering.active);
  const chosen = selected ?? (activeOfferings.length === 1 ? activeOfferings[0] : activeOfferings.find(({ id }) => String(id) === offeringId));
  const cases = selected ? provider.portfolio.filter((item) => item.offeringId === null || item.offeringId === selected.id) : provider.portfolio;
  const reviews = selected ? provider.reviews.filter((item) => item.offeringId === selected.id) : provider.reviews;
  return <section className="card content-card service-detail-card service-learn-panel" id="service-learn-more" aria-label="Learn more about this service">
    <div className="service-learn-toolbar">
      <div className="filter-tabs" role="group" aria-label="Service details">{detailSections.map((section) => <button type="button" key={section}
        aria-pressed={tab === section} onClick={() => setTab(section)}>{section}</button>)}</div>
      {!provider.mine && activeOfferings.length > 0 && <div className="service-proposal-actions">
        {provider.accepting && !selected && activeOfferings.length > 1 && <select aria-label="Choose a service for your proposal"
          value={offeringId} onChange={(event) => setOfferingId(event.target.value)}>
          <option value="">Choose a service</option>{activeOfferings.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
        </select>}
        <button type="button" className="button primary compact" disabled={!provider.accepting || !chosen}
          onClick={() => { if (chosen) requestProposal(chosen); }}>Request proposal</button>
        {!provider.accepting && <small className="muted">This provider has paused new requests.</small>}
      </div>}
    </div>
    {tab === 'Overview' && <div className="service-stack">
      <h2>{selected ? 'Service overview' : 'About this provider'}</h2>
      <p className="service-copy">{selected?.description ?? provider.about}</p>
      {selected && <><p className="service-card-meta">{offeringPrice(selected)} · {offeringDelivery(selected.deliveryDays)}</p>
        <h3>About {provider.name}</h3><p className="service-copy">{provider.about}</p></>}
    </div>}
    {tab === 'Portfolio' && <div className="service-stack"><h2>Portfolio and case studies</h2><CaseStudyCards items={cases} memberId={provider.memberId} /></div>}
    {tab === 'Reviews' && <div className="service-review-list"><div className="section-heading"><h2>Client reviews</h2>
      {!selected && <ServiceRating rating={provider.rating} count={provider.reviewCount} />}</div>
      {reviews.length ? <ul>{reviews.map((review) => <li key={review.id}>
        <div className="service-person"><Avatar person={review} size={39} /><div><strong>{review.name}</strong>
          <small>{serviceDate(review.createdAt)}{review.offeringTitle && ` · ${review.offeringTitle}`}</small></div></div>
        <div className="service-review-rating"><ServiceRating rating={review.rating} count={1} /><span className="status green">Completed work</span></div>
        <p className="service-copy">{review.body}</p>
      </li>)}</ul> : <p className="muted">{selected ? 'No completed-work reviews for this listing yet.' : 'Reviews appear after a client confirms completed work.'}</p>}
    </div>}
  </section>;
}

export function ProviderPage({ id, listing, requesterId, requesterName }: { id: number; listing?: number; requesterId: string; requesterName: string }) {
  const [request, setRequest] = useState<{ kind: 'inquiry' | 'proposal'; offering?: Offering } | null>(null);
  const [learn, setLearn] = useState(Boolean(listing));
  const { snapshot, refresh } = useApiResource<Provider>(`services/providers/${id}`);
  const provider = snapshot && 'data' in snapshot ? snapshot.data : null;
  const selected = provider?.offerings.find((offering) => offering.id === listing);
  const location = selected?.location || provider?.location;
  const canRequest = provider?.accepting && !provider.mine && provider.offerings.length > 0;
  return <div className="services">
    <Link className="text-link" href={listing ? serviceProviderHref(id) : '/services'}>{listing ? 'Back to service page' : 'Back to Services'}</Link>
    {!snapshot && <p className="muted" role="status">Loading service page…</p>}
    {snapshot && 'error' in snapshot && <ServiceLoadError message={snapshot.error} refresh={refresh} />}
    {provider && <>
      <section className="card content-card service-provider">
        <div className="service-person"><Avatar person={provider} size={66} />
          <div>{selected ? <><h1>{selected.title}</h1><p>{provider.name} · {provider.headline}</p></> :
            <><h1>{provider.name}</h1><p>{provider.headline}</p></>}</div>
        </div>
        <div className="service-card-meta"><span><Globe2 size={16} /> {serviceWorkMode(provider.workMode)}</span>
          {location && <span><MapPin size={15} /> {location}</span>}
          <ServiceRating rating={provider.rating} count={provider.reviewCount} />
        </div>
        <div className="service-actions">
          <button type="button" className="button secondary" aria-controls="service-learn-more" aria-expanded={learn} onClick={() => setLearn(!learn)}>
            <Info size={17} /> {learn ? 'Hide service details' : 'Learn more'}</button>
          {provider.mine ? <Link className="button secondary" href="/services?tab=manage">Manage service page</Link> :
            canRequest ? <button className="button secondary" onClick={() => setRequest({ kind: 'inquiry', offering: selected })}><MessageCircle size={17} /> Send inquiry</button> :
              !provider.accepting && <span className="status service-status">New requests paused</span>}
        </div>
      </section>
      {learn && <ServiceLearnMore provider={provider} selected={selected} requestProposal={(offering) => setRequest({ kind: 'proposal', offering })} />}
      {!!listing && !selected && <p className="muted">This listing is unavailable. Other services appear below.</p>}
      {provider.offerings.length ? <div className={selected ? 'service-selected-listing' : 'service-listing-grid'}>
        {(selected ? [selected] : provider.offerings).map((offering) =>
          <ListingCard key={offering.id} offering={offering} location={selected ? undefined : offering.location || provider.location} showTitle={!selected} action={<>
            {canRequest && (!selected || !learn) && <button className="button primary"
            aria-label={selected ? undefined : `Request proposal for ${offering.title}`}
            onClick={() => setRequest({ kind: 'proposal', offering })}>Request proposal</button>}
            {offering.active && <ServiceBookmark offering={offering} refresh={refresh} />}
            {!provider.mine && offering.active && <ReportAction label="Report service" path={`reports/service/${offering.id}`} />}
          </>} />)}
      </div> : <Empty title="No service listings yet" />}
      {request && <NewServiceRequestForm provider={provider} offering={request.offering} kind={request.kind} requesterId={requesterId}
        requesterName={requesterName} close={() => setRequest(null)} />}
    </>}
  </div>;
}
