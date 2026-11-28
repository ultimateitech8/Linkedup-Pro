'use client';

import { useEffect, useState } from 'react';
import { ArrowUpRight, Building2, CreditCard, ExternalLink, Gem, ReceiptText, RefreshCw, ShieldCheck } from 'lucide-react';
import { useApiMutation, useApiResource } from './api-resource';
import { FilterTabs } from './views';

type Interval = 'month' | 'year';
type Plan = { id: string; name: string; description: string; offers: { interval: Interval; amount: number; currency: string }[] };
type Comparison = { rows: { id: string; name: string; free: string }[]; values: Record<string, Record<string, string>> };
type Billing = {
  mode: 'unconfigured' | 'test' | 'live';
  plans: Plan[];
  pricesUnavailable: boolean;
  companies: { id: number; name: string }[];
  hasCustomer: boolean;
  accessPlan: { id: string; name: string };
  comparison: Comparison;
  subscription: { plan: string | null; interval: Interval | null; status: string; periodEnd: string | null; cancelAt: string | null; managed: boolean } | null;
  checkout: { id: string; planId: string | null; interval: Interval | null; expiresAt: string } | null;
};
type Invoice = { id: string; number: string | null; date: string; status: string; total: number; currency: string; url: string | null; pdf: string | null };
type Location = { companyId?: number; tab?: 'invoices' | 'compare'; result?: string };

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const checkoutDateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const statuses: Record<string, string> = {
  active: 'Active', trialing: 'In trial', past_due: 'Past due', unpaid: 'Unpaid', incomplete: 'Payment pending',
  incomplete_expired: 'Checkout expired', canceled: 'Canceled', paused: 'Paused', open: 'Open', paid: 'Paid',
  void: 'Void', uncollectible: 'Uncollectible'
};
const zeroDecimalStripeCurrencies = new Set(['bif', 'clp', 'djf', 'gnf', 'jpy', 'kmf', 'krw', 'mga', 'pyg', 'rwf', 'vnd', 'vuv', 'xaf', 'xof', 'xpf']);
const threeDecimalStripeCurrencies = new Set(['bhd', 'jod', 'kwd', 'omr', 'tnd']);

function money(amount: number, currency: string) {
  const exponent = zeroDecimalStripeCurrencies.has(currency) ? 0 : threeDecimalStripeCurrencies.has(currency) ? 3 : 2;
  const digits = currency === 'isk' || currency === 'ugx' ? 0 : exponent;
  return new Intl.NumberFormat(undefined, {
    style: 'currency', currency: currency.toUpperCase(), minimumFractionDigits: digits, maximumFractionDigits: digits
  }).format(amount / 10 ** exponent);
}

function href(companyId?: number, tab?: Location['tab']) {
  const query = new URLSearchParams();
  if (companyId) query.set('company', String(companyId));
  if (tab) query.set('tab', tab);
  return query.size ? `#billing?${query}` : '#billing';
}

function ComparePlans({ billing, plansHref }: { billing: Billing; plansHref: string }) {
  const [selection, setSelection] = useState(billing.accessPlan.id);
  const plan = billing.plans.find((item) => item.id === selection) ?? billing.plans.find((item) => item.offers.length) ?? billing.plans[0];
  return <section className="card content-card billing-comparison">
    <div className="billing-section-title"><h2>Compare plan access</h2>
      <label>Compare with<select value={plan.id} onChange={(event) => setSelection(event.target.value)}>
        {billing.plans.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
    </div>
    <table aria-label="Free and paid plan comparison"><thead><tr><th scope="col">Feature</th><th scope="col">Free</th><th scope="col">{plan.name}</th></tr></thead>
      <tbody>{billing.comparison.rows.map((row) => <tr key={row.id}>
        <th scope="row">{row.name}</th><td>{row.free}</td><td>{billing.comparison.values[plan.id]?.[row.id]}</td>
      </tr>)}</tbody></table>
    <a className="text-link" href={plansHref}>View plans and prices</a>
  </section>;
}

function InvoiceHistory({ path, hasCustomer }: { path: string; hasCustomer: boolean }) {
  const { snapshot, refresh } = useApiResource<Invoice[]>(hasCustomer ? path : null);
  const invoices = snapshot && 'data' in snapshot ? snapshot.data : [];
  return <section className="card content-card billing-invoices">
    <div className="billing-section-heading"><span className="billing-icon"><ReceiptText size={21} aria-hidden="true" /></span><h2>Recent invoices</h2></div>
    {!hasCustomer && <p className="muted">Invoices will appear here after your first payment.</p>}
    {hasCustomer && !snapshot && <p role="status" className="muted">Loading invoices…</p>}
    {snapshot && 'error' in snapshot && <div><p role="alert" className="dialog-error">{snapshot.error}</p>
      <button className="text-link" onClick={refresh}>Try again</button></div>}
    {snapshot && 'data' in snapshot && !invoices.length && <p className="muted">There are no finalized invoices.</p>}
    {invoices.length > 0 && <ul className="billing-invoice-list">
      {invoices.map((invoice) => <li key={invoice.id}>
        <div><strong>{invoice.number ?? 'Invoice'}</strong><p className="muted">{dateFormat.format(new Date(invoice.date))}</p></div>
        <div><strong>{money(invoice.total, invoice.currency)}</strong><p className="muted">{statuses[invoice.status] ?? 'Processing'}</p></div>
        <div className="billing-invoice-actions">
          {invoice.url && <a className="text-link" href={invoice.url} target="_blank" rel="noopener noreferrer"
            aria-label={`View invoice ${invoice.number ?? invoice.id}`}>View <ExternalLink size={14} /></a>}
          {invoice.pdf && <a className="text-link" href={invoice.pdf} target="_blank" rel="noopener noreferrer"
            aria-label={`Download invoice ${invoice.number ?? invoice.id} as PDF`}>PDF <ArrowUpRight size={14} /></a>}
        </div>
      </li>)}
    </ul>}
  </section>;
}

function BillingAccount({ location }: { location: Location }) {
  const [interval, setInterval] = useState<Interval>('month');
  const query = location.companyId ? `?companyId=${location.companyId}` : '';
  const { snapshot, refresh } = useApiResource<Billing>('billing' + query, undefined, location.result === 'checkout' || location.result === 'portal');
  const { save, busy, error } = useApiMutation();
  const billing = snapshot && 'data' in snapshot ? snapshot.data : null;
  const subscription = billing?.subscription;
  const checkout = billing?.checkout;
  const scope = location.companyId ? { companyId: location.companyId } : {};

  async function redirect(endpoint: string, body: object) {
    const result = await save<{ url: string }>(`billing/${endpoint}`, { ...scope, ...body });
    if (result) window.location.assign(result.url);
    else refresh();
  }

  if (!snapshot) return <p className="card content-card muted" role="status">Loading billing…</p>;
  if (!billing) return <section className="card content-card">
    <p role="alert" className="dialog-error">{'error' in snapshot && snapshot.error}</p>
    <div className="button-row"><button className="button secondary" onClick={refresh}>Try again</button>
      {location.companyId && <a className="button secondary" href="#billing">Personal billing</a>}</div>
  </section>;

  const company = billing.companies.find((item) => item.id === location.companyId);
  const defaultToAnnual = !billing.plans.some((plan) => plan.offers.some((offer) => offer.interval === 'month')) &&
    billing.plans.some((plan) => plan.offers.some((offer) => offer.interval === 'year'));
  const term = defaultToAnnual ? 'year' : interval;
  const pendingPlan = billing.plans.find((plan) => plan.id === checkout?.planId);
  const canResume = pendingPlan?.offers.some((offer) => offer.interval === checkout?.interval);
  const waiting = location.result === 'checkout' && !subscription?.managed && Boolean(checkout);

  return <>
    <div className="billing-toolbar">
      {billing.companies.length > 0 && <label className="billing-scope"><Building2 size={17} aria-hidden="true" />
        <span>Billing account</span><select value={location.companyId ?? ''} disabled={busy}
          onChange={(event) => { window.location.hash = href(Number(event.target.value) || undefined, location.tab); }}>
          <option value="">Personal billing</option>
          {billing.companies.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>}
      <FilterTabs values={['Plans', 'Compare', 'Invoices']} current={location.tab === 'invoices' ? 'Invoices' : location.tab === 'compare' ? 'Compare' : 'Plans'} change={(tab) => {
        if (!busy) window.location.hash = href(location.companyId, tab === 'Invoices' ? 'invoices' : tab === 'Compare' ? 'compare' : undefined);
      }} />
    </div>
    {billing.mode === 'test' && <p className="billing-notice" role="status">Stripe test mode is active. Test checkouts use simulated payments.</p>}
    {waiting && <p className="billing-notice" role="status">Waiting for Stripe to confirm your subscription. This page updates automatically.</p>}
    {location.result === 'back' && checkout && <p className="billing-notice" role="status">Your checkout is saved. Resume it or cancel it to pick a different plan.</p>}
    {error && <p role="alert" className="dialog-error">{error}</p>}
    <section className="card content-card billing-summary">
      <div className="billing-account-heading">
        <span className="billing-icon"><CreditCard size={21} aria-hidden="true" /></span>
        <div><h2>{company ? `${company.name} billing` : 'Your subscription'}</h2>
          <p className="muted">{subscription?.plan ?? (subscription ? 'Stripe subscription' : 'No subscription yet')}
            {subscription?.interval && ` · ${subscription.interval === 'month' ? 'Monthly' : 'Annual'}`}</p>
          <p className="billing-access-label">Current access · {billing.accessPlan.name}</p>
        </div>
      </div>
      {subscription && <div className="billing-subscription-details">
        <span className={`status ${subscription.status === 'active' || subscription.status === 'trialing' ? 'green' : 'violet'}`}>
          {statuses[subscription.status] ?? 'Processing'}
        </span>
        {subscription.managed && subscription.cancelAt
          ? <span className="muted">Ends {dateFormat.format(new Date(subscription.cancelAt))}</span>
          : subscription.managed && subscription.periodEnd && ['active', 'trialing'].includes(subscription.status) &&
            <span className="muted">{subscription.status === 'trialing' ? 'Trial ends' : 'Current period ends'} {dateFormat.format(new Date(subscription.periodEnd))}</span>}
      </div>}
      <div className="billing-actions">
        {billing.hasCustomer && <button className="button secondary" disabled={busy} onClick={() => void redirect('portal', {})}>
          Manage billing <ExternalLink size={15} /></button>}
        <button className="icon-btn" aria-label="Refresh billing status" title="Refresh billing status" onClick={refresh}>
          <RefreshCw size={17} />
        </button>
      </div>
      {checkout && <div className="billing-pending">
        <div><h3>{pendingPlan ? `${pendingPlan.name} checkout` : 'Checkout in progress'}</h3>
          <p className="muted">Checkout deadline {checkoutDateFormat.format(new Date(checkout.expiresAt))}</p></div>
        <div className="billing-actions">
          {pendingPlan && checkout.interval && canResume && <button className="button primary" disabled={busy}
            onClick={() => void redirect('checkout', { plan: pendingPlan.id, interval: checkout.interval })}>Resume checkout</button>}
          <button className="button secondary" disabled={busy} onClick={async () => {
            const result = await save('billing/checkout/cancel', { ...scope, checkoutId: checkout.id });
            if (result) window.location.hash = href(location.companyId, location.tab);
            refresh();
          }}>Cancel checkout</button>
        </div>
      </div>}
    </section>
    {location.tab === 'invoices' ? <InvoiceHistory path={'billing/invoices' + query} hasCustomer={billing.hasCustomer} /> :
      location.tab === 'compare' ? <ComparePlans key={billing.accessPlan.id} billing={billing} plansHref={href(location.companyId)} /> : <>
      <div className="billing-section-title">
        <h2>{company ? 'Company Page plan' : 'Premium plans'}</h2>
        {billing.plans.some((plan) => plan.offers.length > 0) && !defaultToAnnual &&
          billing.plans.some((plan) => plan.offers.some((offer) => offer.interval === 'year')) &&
          <FilterTabs values={['Monthly', 'Annual']} current={term === 'month' ? 'Monthly' : 'Annual'}
            change={(label) => setInterval(label === 'Monthly' ? 'month' : 'year')} />}
      </div>
      {billing.mode === 'unconfigured' && <p className="card billing-notice">Checkout is currently unavailable.</p>}
      {billing.pricesUnavailable && <div className="card billing-notice"><p>Some prices are temporarily unavailable.</p>
        <button className="text-link" onClick={refresh}>Refresh prices</button></div>}
      <div className="billing-plan-grid">
        {billing.plans.map((plan) => {
          const offer = plan.offers.find((option) => option.interval === term);
          const current = billing.accessPlan.id === plan.id;
          return <article className={`card billing-plan${current ? ' billing-current-plan' : ''}`} key={plan.id}>
            <div className="billing-plan-heading"><h3>{plan.name}</h3>
              {current && <span className="status violet">Current plan</span>}</div>
            <p className="muted">{plan.description}</p>
            {offer
              ? <p className="billing-price"><strong>{money(offer.amount, offer.currency)}</strong><span> / {term}</span></p>
              : <p className="muted billing-price">Unavailable for {term === 'month' ? 'monthly' : 'annual'} billing</p>}
            {offer && !subscription?.managed && !checkout && <button className="button primary" disabled={busy}
              onClick={() => void redirect('checkout', { plan: plan.id, interval: term })}
              aria-label={`Choose ${plan.name}`}>Choose plan <ArrowUpRight size={15} /></button>}
          </article>;
        })}
      </div>
      {billing.plans.some((plan) => plan.offers.length > 0) &&
        <p className="billing-hosted-note muted"><ShieldCheck size={16} aria-hidden="true" /> Stripe handles checkout and payment details.</p>}
    </>}
  </>;
}

export function BillingView() {
  const [location, setLocation] = useState<Location | null>(null);
  useEffect(() => {
    const update = () => {
      const hash = window.location.hash;
      if (hash.split('?')[0] !== '#billing') return;
      const params = new URLSearchParams(hash.split('?')[1]);
      const id = Number(params.get('company'));
      const tab = params.get('tab');
      setLocation({
        companyId: Number.isInteger(id) && id > 0 && id <= 2147483647 ? id : undefined,
        tab: tab === 'invoices' || tab === 'compare' ? tab : undefined,
        result: params.get('result') ?? undefined
      });
    };
    update();
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);

  return <div className="billing-workspace">
    <header className="billing-banner">
      <div><h1>Premium</h1><p>Explore plans, manage your subscription and view your invoices.</p></div>
      <Gem aria-hidden="true" strokeWidth={1.3} />
    </header>
    {location && <BillingAccount key={location.companyId ?? 'personal'} location={location} />}
  </div>;
}
