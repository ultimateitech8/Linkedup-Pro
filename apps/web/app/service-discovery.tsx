'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { Bookmark, Clock3, Columns3, Globe2, MapPin, Search, SlidersHorizontal, X } from 'lucide-react';
import { Avatar, Dialog, Empty } from './components';
import { useApiMutation, useApiResource } from './api-resource';
import {
  offeringDelivery, offeringPrice, quoteCurrencies, serviceCategories, serviceProviderHref, serviceWorkMode,
  type Category, type DirectoryOffering, type Offering, type ServiceDirectory
} from './service-data';
import { ServiceLoadError, ServiceRating } from './service-request-view';
import { NewServiceRequestForm } from './service-forms';

export function ServiceBookmark({ offering, refresh, compact }: { offering: Offering; refresh: () => void; compact?: boolean }) {
  const { save, busy, error } = useApiMutation();
  return <><button type="button" className={compact ? 'icon-btn service-bookmark' : 'button secondary service-bookmark'}
    aria-pressed={offering.saved} aria-label={`${offering.saved ? 'Unsave' : 'Save'} ${offering.title}`}
    title={offering.saved ? 'Remove from saved services' : 'Save service'} disabled={busy} onClick={async () => {
      if (await save(`services/listings/${offering.id}/saved`, { saved: !offering.saved }, 'PUT')) refresh();
    }}><Bookmark size={17} fill={offering.saved ? 'currentColor' : 'none'} />{!compact && (offering.saved ? 'Saved' : 'Save service')}</button>
    {error && <span className="form-error" role="alert">{error}</span>}</>;
}

function DiscoveryCard({ offering, refresh, compare, selected, limit }: {
  offering: DirectoryOffering; refresh: () => void; compare: (offering: DirectoryOffering) => void; selected: boolean; limit: boolean;
}) {
  const url = serviceProviderHref(offering.providerId, offering.id);
  return <article className="card service-listing-card">
    <div className="section-heading"><div className="service-person"><Avatar person={offering} size={41} />
      <div><strong>{offering.name}</strong><small>{offering.headline}</small></div></div>
      <ServiceBookmark offering={offering} refresh={refresh} compact />
    </div>
    <div><span className="status violet">{offering.category}</span><h2><Link href={url}>{offering.title}</Link></h2></div>
    <p className="service-card-description">{offering.description}</p>
    <div className="service-card-meta"><span><Globe2 size={16} /> {serviceWorkMode(offering.workMode)}</span>
      {offering.location && <span><MapPin size={15} /> {offering.location}</span>}
    </div>
    <div className="service-offer-facts"><strong>{offeringPrice(offering)}</strong>
      {offering.deliveryDays !== null && <span><Clock3 size={15} /> {offeringDelivery(offering.deliveryDays)}</span>}
      {!offering.accepting && <span className="status service-status">Requests paused</span>}
    </div>
    <div className="service-card-footer"><ServiceRating rating={offering.rating} count={offering.reviewCount} />
      <Link className="text-link" href={url}>Learn more</Link>
    </div>
    <button type="button" className="button secondary compact service-compare-toggle" aria-pressed={selected}
      disabled={limit && !selected} onClick={() => compare(offering)}>
      <Columns3 size={16} /> {selected ? 'Added to compare' : 'Add to compare'}
    </button>
  </article>;
}

export function ServiceDiscovery({ savedOnly, comparison, toggle }: {
  savedOnly: boolean; comparison: { id: number; title: string }[]; toggle: (offering: DirectoryOffering) => void;
}) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<Category | ''>('');
  const [mode, setMode] = useState('');
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [positions, setPositions] = useState<number[]>([]);
  const params = new URLSearchParams({ q: query, ...filters });
  if (savedOnly) params.set('view','saved');
  if (category) params.set('category', category);
  if (mode) params.set('mode', mode);
  const after = positions.at(-1);
  if (after) params.set('after', String(after));
  const { snapshot, refresh } = useApiResource<ServiceDirectory>('services/directory?' + params);
  const result = snapshot && 'data' in snapshot ? snapshot.data : undefined;
  const next = result?.next;

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const nextFilters: Record<string,string> = {};
    for (const name of ['location','availability','rating','maxDays']) {
      const value = String(fields.get(name) ?? '').trim();
      if (value) nextFilters[name] = value;
    }
    const budget = Number(fields.get('budget'));
    if (budget > 0) {
      nextFilters.maxPrice = String(Math.round(budget * 100));
      nextFilters.currency = String(fields.get('currency'));
    }
    setFilters(nextFilters);
    setPositions([]);
  }

  return <>
    <section className="card service-category-filter" aria-labelledby="service-category-heading">
      <h2 id="service-category-heading">What service are you looking for?</h2>
      <div className="service-category-options" role="group" aria-label="Filter by service type">
        {(['', ...serviceCategories] as const).map((value) => <button type="button" key={value} aria-pressed={category === value}
          onClick={() => { setCategory(value); setPositions([]); }}>{value || 'All services'}</button>)}
      </div>
    </section>
    <div className="service-filters service-discovery-search">
      <label><Search size={18} aria-hidden="true" /><input type="search" aria-label="Search services" placeholder="Search services or providers"
        value={query} maxLength={120} onChange={(event) => { setQuery(event.target.value); setPositions([]); }} /></label>
      <select aria-label="Work arrangement" value={mode} onChange={(event) => { setMode(event.target.value); setPositions([]); }}>
        <option value="">Any arrangement</option><option>Remote</option><option>On-site</option>
      </select>
    </div>
    <details className="card service-advanced-filters">
      <summary><SlidersHorizontal size={17} /> More filters {Object.keys(filters).length > 0 && <span className="status violet">Applied</span>}</summary>
      <form className="field-form" onSubmit={applyFilters}>
        <div className="service-filter-grid">
          <label>Location<input name="location" placeholder="City or region" maxLength={120} /></label>
          <label>Availability<select name="availability"><option value="">Any availability</option><option value="available">Accepting requests</option><option value="paused">Requests paused</option></select></label>
          <label>Maximum budget<input name="budget" type="number" min="0.01" max={1000000} step="0.01" placeholder="Enter amount" /></label>
          <label>Budget currency<select name="currency" defaultValue="INR">{quoteCurrencies.map((currency) => <option key={currency}>{currency}</option>)}</select></label>
          <label>Minimum rating<select name="rating"><option value="">Any rating</option><option value="3">3 stars and up</option>
            <option value="4">4 stars and up</option><option value="4.5">4.5 stars and up</option><option value="5">5 stars</option></select></label>
          <label>Delivery within<select name="maxDays"><option value="">Any delivery time</option><option value="3">3 days</option>
            <option value="7">7 days</option><option value="14">14 days</option><option value="30">30 days</option></select></label>
        </div>
        <div className="service-actions"><button type="submit" className="button primary compact">Apply filters</button>
          <button type="reset" className="button secondary compact" onClick={() => { setFilters({}); setPositions([]); }}>Clear filters</button></div>
      </form>
    </details>
    {!snapshot && <p className="muted" role="status">Loading services…</p>}
    {snapshot && 'error' in snapshot && <ServiceLoadError message={snapshot.error} refresh={refresh} />}
    {result && (result.offerings.length ? <div className="service-listing-grid">{result.offerings.map((offering) => <DiscoveryCard key={offering.id} offering={offering}
      refresh={refresh} compare={toggle} selected={comparison.some(({ id }) => id === offering.id)} limit={comparison.length >= 3} />)}</div> :
      <Empty title={savedOnly && !query && !category && !mode && Object.keys(filters).length === 0 && !after ? 'No saved services on this page' : 'No matching services'}>
        {savedOnly ? 'Save listings from Discover to shortlist them here.' : 'Try a different search or clear a filter.'}</Empty>)}
    {(positions.length > 0 || next) && <div className="service-actions">
      {positions.length > 0 && <button type="button" className="button secondary" onClick={() => setPositions(positions.slice(0, -1))}>Previous page</button>}
      {next && <button type="button" className="button secondary" onClick={() => { setPositions([...positions, next]); window.scrollTo({ top: 0 }); }}>Next page</button>}
    </div>}
  </>;
}

export function CompareServices({ selection, remove, clear, requesterId, requesterName }: {
  selection: { id: number; title: string }[]; remove: (id: number) => void; clear: () => void; requesterId: string; requesterName: string;
}) {
  const [open, setOpen] = useState(false);
  const [recipients, setRecipients] = useState<DirectoryOffering[] | null>(null);
  const path = open && selection.length ? `services/compare?ids=${selection.map(({ id }) => id).join(',')}` : null;
  const { snapshot, refresh } = useApiResource<{ offerings: DirectoryOffering[] }>(path);
  const offerings = snapshot && 'data' in snapshot ? snapshot.data.offerings : undefined;
  const canRequest = offerings && offerings.length === selection.length && offerings.length >= 2
    && offerings.every((item) => item.accepting && item.memberId !== requesterId)
    && new Set(offerings.map((item) => item.providerId)).size === offerings.length;
  if (!selection.length) return null;

  return <>
    <section className="card service-compare-tray" aria-label="Selected services" aria-live="polite">
      <div><strong>Compare services</strong><small className="muted">{selection.length} of 3 selected</small></div>
      <div className="service-compare-selection">{selection.map(({ id,title }) => <span className="status violet" key={id}>
        {title}<button type="button" aria-label={`Remove ${title} from comparison`} onClick={() => remove(id)}><X size={14} /></button>
      </span>)}</div>
      <div className="service-actions"><button type="button" className="button primary compact" disabled={selection.length < 2} onClick={() => setOpen(true)}>Compare</button>
        <button type="button" className="text-link" onClick={() => { clear(); setOpen(false); }}>Clear</button></div>
    </section>
    {open && <Dialog title="Compare services" close={() => setOpen(false)} className="service-compare-dialog">
      {!snapshot && <p className="muted" role="status">Loading comparison…</p>}
      {snapshot && 'error' in snapshot && <ServiceLoadError message={snapshot.error} refresh={refresh} />}
      {offerings && offerings.length < selection.length && <p className="muted">Some selected listings are no longer available.</p>}
      {offerings && offerings.length > 0 && <div className="service-compare-scroll"><table className="service-compare-table">
        <caption className="sr-only">Selected service offerings</caption>
        <thead><tr><th scope="col">Service</th>{offerings.map((item) => <th key={item.id} scope="col">
          <Link href={serviceProviderHref(item.providerId,item.id)} onClick={() => setOpen(false)}>{item.title}</Link><small>{item.name}</small>
        </th>)}</tr></thead>
        <tbody>
          <tr><th scope="row">Price</th>{offerings.map((item) => <td key={item.id}>{offeringPrice(item)}</td>)}</tr>
          <tr><th scope="row">Delivery</th>{offerings.map((item) => <td key={item.id}>{offeringDelivery(item.deliveryDays)}</td>)}</tr>
          <tr><th scope="row">Provider rating</th>{offerings.map((item) => <td key={item.id}><ServiceRating rating={item.rating} count={item.reviewCount} /></td>)}</tr>
          <tr><th scope="row">Availability</th>{offerings.map((item) => <td key={item.id}>{item.accepting ? 'Accepting requests' : 'Requests paused'}</td>)}</tr>
          <tr><th scope="row">Work arrangement</th>{offerings.map((item) => <td key={item.id}>{serviceWorkMode(item.workMode)}{item.location && <small>{item.location}</small>}</td>)}</tr>
        </tbody>
      </table></div>}
      {offerings && <div className="dialog-footer service-compare-footer">
        {canRequest ? <button type="button" className="button primary" onClick={() => { setRecipients(offerings); setOpen(false); }}>
          Request quotes from {offerings.length} providers</button> : <p className="muted">For quote requests, select a listing from each of at least two different providers accepting requests.</p>}
      </div>}
    </Dialog>}
    {recipients && <NewServiceRequestForm kind="proposal" requesterName={requesterName} recipients={recipients} close={() => setRecipients(null)} />}
  </>;
}
