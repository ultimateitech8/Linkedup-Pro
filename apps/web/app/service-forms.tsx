'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { ArrowRight, Paperclip, Plus, Send, X } from 'lucide-react';
import { Avatar, Dialog } from './components';
import { quoteCurrencies, quoteGroupHref, requestPreferenceLabel, serviceCategories, serviceModes, serviceRequestHref, serviceWorkMode,
  type DirectoryOffering, type Offering, type Proposal, type Provider, type RequestBudget, type RequestDetails, type ServiceCurrency,
  type ServiceDirectory } from './service-data';
import { useApiMutation, useApiResource } from './api-resource';
import { ServiceBriefSummary, ServiceRequestContext } from './service-request-summary';

function FormButtons({ close, busy, label }: { close: () => void; busy: boolean; label: string }) {
  return <div className="dialog-footer">
    <button className="button secondary" type="button" disabled={busy} onClick={close}>Cancel</button>
    <button className="button primary" disabled={busy}>{busy ? 'Saving…' : label}</button>
  </div>;
}

export function ProviderForm({ provider, close, saved }: { provider?: Provider; close: () => void; saved: () => void }) {
  const [mode, setMode] = useState<Provider['workMode']>(provider?.workMode ?? 'Remote');
  const { busy, error, save } = useApiMutation();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (await save('services/manage', { ...Object.fromEntries(data), accepting: data.has('accepting'), workMode: mode }, 'PUT')) saved();
  }
  return <Dialog title={provider ? 'Edit service page' : 'Create your service page'} close={close} error={error}>
    <form className="field-form" onSubmit={submit}>
      <label>Service headline<input name="headline" defaultValue={provider?.headline} maxLength={120} required autoFocus /></label>
      <label>About your services<textarea name="about" rows={5} defaultValue={provider?.about} maxLength={1800} required /></label>
      <div className="field-grid">
        <label>Availability<select value={mode} onChange={(event) => setMode(event.target.value as Provider['workMode'])}>
          {serviceModes.map((value) => <option key={value} value={value}>{serviceWorkMode(value)}</option>)}
        </select></label>
        <label>Location{mode === 'Remote' && <> <small>Optional</small></>}
          <input name="location" defaultValue={provider?.location} maxLength={120} placeholder="e.g. Delhi, India" required={mode !== 'Remote'} />
        </label>
      </div>
      <label className="service-check"><input type="checkbox" name="accepting" defaultChecked={provider?.accepting ?? true} /> Accept new requests</label>
      <FormButtons label="Save service page" close={close} busy={busy} />
    </form>
  </Dialog>;
}

export function OfferingForm({ offering, providerLocation, close, saved }: {
  offering?: Offering; providerLocation?: string; close: () => void; saved: () => void;
}) {
  const { busy, error, save } = useApiMutation();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const price = Number(data.get('startingPrice'));
    const deliveryDays = Number(data.get('deliveryDays'));
    if (await save(offering ? `services/listings/${offering.id}` : 'services/listings', {
      ...Object.fromEntries(data), active: data.has('active'),
      startingPrice: price ? Math.round(price * 100) : null,
      priceCurrency: price ? data.get('priceCurrency') : null, deliveryDays: deliveryDays || null
    }, offering ? 'PATCH' : 'POST')) saved();
  }
  return <Dialog title={offering ? 'Edit service listing' : 'Add a service listing'} close={close} error={error}>
    <form className="field-form" onSubmit={submit}>
      <label>Listing title<input name="title" defaultValue={offering?.title} maxLength={100} required autoFocus /></label>
      <label>Category<select name="category" defaultValue={offering?.category ?? serviceCategories[0]}>
        {serviceCategories.map((category) => <option key={category}>{category}</option>)}
      </select></label>
      <label>What’s included?<textarea name="description" rows={4} defaultValue={offering?.description} maxLength={1200} required /></label>
      <label>Service location <small>Optional</small>
        <input name="location" defaultValue={offering?.location} maxLength={120} placeholder="e.g. Delhi, India" />
        {providerLocation && <small>Leave blank to use your service page location ({providerLocation}).</small>}
      </label>
      {offering && <>
        <label>Pricing note <small>Optional</small><input name="pricingNote" defaultValue={offering.pricingNote} maxLength={100} placeholder="e.g. Fixed quote after scoping" /></label>
        <div className="field-grid"><label>Starting price <small>Optional</small><input name="startingPrice" type="number" min="0.01" max={1000000} step="0.01"
          defaultValue={offering.startingPrice ? offering.startingPrice / 100 : undefined} /></label>
          <label>Currency<select name="priceCurrency" defaultValue={offering.priceCurrency ?? 'INR'}>
            {quoteCurrencies.map((currency) => <option key={currency}>{currency}</option>)}
          </select></label></div>
      </>}
      <label>Typical delivery in days <small>Optional</small><input type="number" name="deliveryDays" min={1} max={365} step={1} defaultValue={offering?.deliveryDays ?? undefined} /></label>
      <label className="service-check"><input type="checkbox" name="active" defaultChecked={offering?.active ?? true} /> Show this listing on your page</label>
      <FormButtons label="Save listing" close={close} busy={busy} />
    </form>
  </Dialog>;
}

type RequestDraft = { title: string; brief: string; details: RequestDetails; message: string };
type QuoteRecipient = Pick<DirectoryOffering, 'id' | 'providerId' | 'name' | 'title' | 'category'>;
type NewRequestProps = { requesterName: string; close: () => void } & (
  { provider: Provider; offering?: Offering; kind: 'inquiry' | 'proposal'; requesterId: string; recipients?: never }
  | { recipients: QuoteRecipient[]; kind: 'proposal'; provider?: never; offering?: never; requesterId?: never }
);
const requestFileTypes = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
const requestFileLimit = 5 * 1024 * 1024;

export function NewServiceRequestForm({ provider, offering, recipients: shortlist, requesterId, requesterName, kind, close }: NewRequestProps) {
  const router = useRouter();
  const activeOfferings = provider?.offerings.filter((item) => item.active) ?? [];
  const [offeringId, setOfferingId] = useState(offering?.id ?? (activeOfferings.length === 1 ? activeOfferings[0].id : 0));
  const selected = activeOfferings.find((item) => item.id === offeringId);
  const [values, setValues] = useState<Record<string, string>>({ title: offering?.title ?? '' });
  const [timelineType, setTimelineType] = useState<RequestDetails['timeline']['type']>('flexible');
  const [budgetType, setBudgetType] = useState<RequestBudget['type']>('quote');
  const [files, setFiles] = useState<File[]>([]);
  const [uploadError, setUploadError] = useState('');
  const [formError, setFormError] = useState('');
  const [attempted, setAttempted] = useState(false);
  const [draft, setDraft] = useState<RequestDraft | null>(null);
  const [additional, setAdditional] = useState<QuoteRecipient[]>([]);
  const [showProviders, setShowProviders] = useState(false);
  const [providerSearch, setProviderSearch] = useState('');
  const [providerQuery, setProviderQuery] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const requestKey = useRef<string | undefined>(undefined);
  const { busy, error, save } = useApiMutation();
  const recipients = shortlist ?? (provider && selected && additional.length > 0
    ? [{ id: selected.id, providerId: provider.id, name: provider.name, title: selected.title, category: selected.category }, ...additional] : undefined);
  const results = useApiResource<ServiceDirectory>(showProviders && selected && !draft
    ? `services/directory?availability=available&category=${encodeURIComponent(selected.category)}&q=${encodeURIComponent(providerQuery)}` : null);
  const matches = results.snapshot && 'data' in results.snapshot ? results.snapshot.data.offerings.filter((item) =>
    item.providerId !== provider?.id && item.memberId !== requesterId && !additional.some((recipient) => recipient.providerId === item.providerId)) : [];
  const firstRecipient = recipients?.[0];
  const category = recipients?.every((item) => item.category === firstRecipient?.category)
    ? firstRecipient?.category ?? null : selected?.category ?? null;
  const parties = { serviceName: selected?.title ?? 'Choose a service', serviceCategory: category, providerName: provider?.name ?? '', requesterName };
  const context = recipients ? <section className="service-request-recipients" aria-label="Selected providers">
    <h3>Send privately to {recipients.length} providers</h3>
    <ul>{recipients.map((item) => <li key={item.id}><strong>{item.name}</strong><span>{item.title}</span></li>)}</ul>
  </section> : <ServiceRequestContext {...parties} />;
  const activeStep = draft !== null;
  const today = new Date();
  const localDate = new Date(today.getTime() - today.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

  useEffect(() => {
    const heading = stepHeading.current;
    heading?.closest('dialog')?.scrollTo(0, 0);
    if (activeStep) heading?.focus();
  }, [activeStep]);

  useEffect(() => {
    const timer = window.setTimeout(() => setProviderQuery(providerSearch.trim()), 180);
    return () => window.clearTimeout(timer);
  }, [providerSearch]);

  function addFiles(event: ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    if (!picked.length) return;
    const additions = picked.filter((file) => !files.some((existing) =>
      existing.name === file.name && existing.size === file.size && existing.lastModified === file.lastModified));
    if (files.length + additions.length > 3) return setUploadError('Attach up to 3 files.');
    if (additions.some((file) => !requestFileTypes.includes(file.type) || !file.size || file.size > requestFileLimit)) {
      return setUploadError('Choose PDF, JPEG, PNG or WebP files up to 5 MB each.');
    }
    setUploadError('');
    setFiles([...files, ...additions]);
  }

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const fields = Object.fromEntries(Array.from(data, ([key, value]) => [key, String(value).trim()]));
    const { title, goal, brief, message, currentSituation, language, categoryPreference, mustHave } = fields;
    if ((!recipients && !selected) || !title || !goal || !brief) return setFormError('Choose a service and enter a project title, goal and deliverables.');

    const references = [...new Set(fields.references.split(/\r?\n/).map((url) => url.trim()).filter(Boolean))];
    if (references.length > 3 || references.some((url) => url.length > 2000 || !URL.canParse(url) || !/^https?:$/i.test(new URL(url).protocol))) {
      return setFormError('Enter up to 3 valid HTTP or HTTPS links, one per line.');
    }
    const currency = fields.currency as ServiceCurrency;
    const amount = Math.round(Number(fields.amount) * 100);
    const budget: RequestBudget = budgetType === 'quote' ? { type: 'quote' } : budgetType === 'fixed'
      ? { type: 'fixed', currency, amount } : { type: 'range', currency, min: amount, max: Math.round(Number(fields.maximum) * 100) };
    if (budget.type === 'range' && budget.max < budget.min) return setFormError('The maximum budget must be at least the minimum.');
    const timeline: RequestDetails['timeline'] = timelineType === 'date' ? { type: 'date', date: fields.targetDate } : { type: 'flexible' };
    const workMode = (fields.workMode || undefined) as RequestDetails['preferences']['workMode'];
    setValues({ ...fields, hasAttachments: files.length ? 'yes' : '' });
    setDraft({ title, brief, details: { goal, timeline, budget, currentSituation, references,
      preferences: { language, workMode, categoryPreference, mustHave } }, message });
    setAttempted(false);
    setFormError('');
    setUploadError('');
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || busy) return;
    requestKey.current ??= crypto.randomUUID();
    setAttempted(true);
    const input = { ...draft, key: requestKey.current, ...(recipients ? { offeringIds: recipients.map(({ id }) => id) } : { offeringId, kind }) };
    const multipart = new FormData();
    multipart.set('request', JSON.stringify(input));
    for (const file of files) multipart.append('attachments', file);
    const path = recipients ? 'services/quote-groups' : `services/providers/${provider?.id}/requests`;
    const request = await save<{ id: number }>(path, files.length ? multipart : input);
    if (request) {
      close();
      router.push(recipients ? quoteGroupHref(request.id) : serviceRequestHref(request.id));
    }
  }

  function introduction(providerName: string, serviceTitle: string, projectTitle: string) {
    const subject = serviceTitle === projectTitle ? `“${projectTitle}”` : `${serviceTitle} for “${projectTitle}”`;
    const opening = kind === 'proposal' ? `I’d like to request a proposal for ${subject}.` : `I have a question about ${subject}.`;
    return `Hi ${providerName}, I’m ${requesterName}. ${opening} I’ve shared the details in the project card.`;
  }

  return <Dialog className="service-request-dialog" title={draft ? 'Review request' : shortlist ? 'Request quotes' : kind === 'inquiry' ? 'Send a service inquiry' : 'Request a proposal'}
    close={() => { if (!busy) close(); }}>
    {draft ? <form key="review" className="field-form service-request-form" onSubmit={send}>
      {context}
      <section className="service-request-section">
        <h3 ref={stepHeading} tabIndex={-1}>{draft.title}</h3>
        <ServiceBriefSummary details={draft.details} brief={draft.brief} category={category} attachments={files}
          message={draft.message || (provider && selected ? introduction(provider.name, selected.title, draft.title) : undefined)} />
        {recipients && <p className="muted">Each provider receives this brief and the listed attachments in a separate conversation.</p>}
        {recipients && !draft.message && <details className="service-request-extra">
          <summary>Preview personalized messages</summary>
          <ul className="service-request-messages">{recipients.map((item) => <li key={item.id}>{introduction(item.name, item.title, draft.title)}</li>)}</ul>
        </details>}
      </section>
      {attempted && error && <p className="dialog-error" role="alert">{error}</p>}
      <div className="dialog-footer service-request-footer">
        <button className="button secondary" type="button" onClick={() => setDraft(null)} disabled={busy}>Edit details</button>
        <button className="button primary" type="submit" disabled={busy}><Send size={16} /> {busy ? 'Sending…' : recipients
          ? `Send to ${recipients.length} providers` : kind === 'inquiry' ? 'Send inquiry' : 'Send request'}</button>
      </div>
    </form> : <form key="details" className="field-form service-request-form" onSubmit={review}>
      {!offering && activeOfferings.length > 1 && <label>Service<select required value={offeringId || ''} onChange={(event) => {
        setOfferingId(Number(event.target.value)); setAdditional([]);
      }}>
        <option value="">Choose a service</option>
        {activeOfferings.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
      </select></label>}
      {context}
      {provider && selected && kind === 'proposal' && <section className="service-provider-picker" aria-label="Additional providers">
        <button type="button" className="button compact secondary" aria-expanded={showProviders} onClick={() => setShowProviders(!showProviders)}>
          <Plus size={16} /> {showProviders ? 'Hide provider search' : 'Add other providers'}</button>
        {additional.length > 0 && <ul className="service-provider-chips">
          {additional.map((item) => <li className="status violet" key={item.id}>{item.name}<button type="button" aria-label={`Remove ${item.name}`}
            onClick={() => setAdditional(additional.filter(({ id }) => id !== item.id))}><X size={14} /></button></li>)}
        </ul>}
        {showProviders && (additional.length === 2 ? <p className="muted">You’ve selected the maximum of 3 providers.</p> : <>
          <label>Search providers<input value={providerSearch} onChange={(event) => setProviderSearch(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }} placeholder="Search names or services" maxLength={120} /></label>
          {!results.snapshot ? <p className="muted" role="status">Loading providers…</p> : 'error' in results.snapshot
            ? <div className="service-actions"><p className="form-error" role="alert">{results.snapshot.error}</p>
              <button type="button" className="text-link" onClick={results.refresh}>Try again</button></div>
            : matches.length ? <ul className="service-provider-picker-results">{matches.map((item) => <li key={item.id}>
              <Avatar person={item} size={34} /><div><strong>{item.name}</strong><small>{item.title}</small></div>
              <button type="button" className="button compact secondary" aria-label={`Add ${item.title} by ${item.name}`}
                onClick={() => setAdditional([...additional, item])}>Add</button>
            </li>)}</ul> : <p className="muted">No matching providers accepting requests.</p>}
        </>)}
      </section>}
      <section className="service-request-section" aria-labelledby="request-brief-heading">
        <h3 id="request-brief-heading" ref={stepHeading}>Project brief</h3>
        <label>Project title<input name="title" maxLength={110} defaultValue={values.title} required placeholder="e.g. Practice for a product design interview" /></label>
        <label>Project goal<textarea name="goal" rows={2} maxLength={1000} defaultValue={values.goal} required placeholder="What would a successful outcome look like?" /></label>
        <label>Requirements &amp; deliverables<textarea name="brief" rows={4} maxLength={2500} defaultValue={values.brief} required placeholder="Describe the work you need and what you expect to receive." /></label>
      </section>
      <section className="service-request-section" aria-labelledby="request-timing-heading">
        <h3 id="request-timing-heading">Timeline and budget</h3>
        <div className="field-grid">
          <label>Timeline<select value={timelineType} onChange={(event) => setTimelineType(event.target.value as RequestDetails['timeline']['type'])}>
            <option value="flexible">Flexible</option><option value="date">Target date</option>
          </select></label>
          <label>Budget<select value={budgetType} onChange={(event) => setBudgetType(event.target.value as RequestBudget['type'])}>
            <option value="quote">Need a quote</option><option value="fixed">Fixed amount</option><option value="range">Budget range</option>
          </select></label>
        </div>
        {timelineType === 'date' && <label>Target date<input name="targetDate" type="date" min={localDate} defaultValue={values.targetDate} required /></label>}
        {budgetType !== 'quote' && <div className="field-grid service-request-budget">
          <label>{budgetType === 'range' ? 'Minimum amount' : 'Amount'}<input name="amount" type="number" min="0.01" max={1000000} step="0.01" defaultValue={values.amount} required /></label>
          {budgetType === 'range' && <label>Maximum amount<input name="maximum" type="number" min="0.01" max={1000000} step="0.01" defaultValue={values.maximum} required /></label>}
          <label>Currency<select name="currency" defaultValue={values.currency ?? offering?.priceCurrency ?? 'INR'}>
            {quoteCurrencies.map((currency) => <option key={currency}>{currency}</option>)}
          </select></label>
        </div>}
      </section>
      <details className="service-request-extra" open={Boolean(values.currentSituation || values.references || values.hasAttachments)}>
        <summary>Context, links and attachments <small>Optional</small></summary>
        <div className="service-request-section">
          <label>Current situation<textarea name="currentSituation" rows={3} maxLength={1500} defaultValue={values.currentSituation} placeholder="Share what’s already done or where you’re stuck." /></label>
          <label>Reference links <small>Up to 3 links, one per line</small><textarea name="references" rows={2} maxLength={6002} defaultValue={values.references} placeholder="https://…" /></label>
          <div className="service-request-attachments">
            <input ref={fileInput} type="file" accept={requestFileTypes.join(',')} multiple hidden onChange={addFiles} />
            <button className="button compact secondary" type="button" onClick={() => fileInput.current?.click()} disabled={files.length >= 3}>
              <Paperclip size={16} /> Attach files</button>
            <small className="muted">Up to 3 PDF, JPEG, PNG or WebP files, 5 MB each.</small>
            {files.length > 0 && <ul>{files.map((file, index) => <li key={`${file.name}-${index}`}>
              <span title={file.name}>{file.name}</span>
              <button type="button" className="icon-btn" aria-label={`Remove ${file.name}`} onClick={() => {
                setUploadError(''); setFiles(files.filter((_, i) => i !== index));
              }}><X size={16} /></button>
            </li>)}</ul>}
            {uploadError && <p className="dialog-error" role="alert">{uploadError}</p>}
          </div>
        </div>
      </details>
      <details className="service-request-extra" open={Boolean(values.language || values.workMode || values.categoryPreference || values.mustHave || values.message)}>
        <summary>Preferences and message <small>Optional</small></summary>
        <div className="service-request-section">
          <div className="field-grid">
            <label>Preferred language<input name="language" maxLength={100} defaultValue={values.language} placeholder="e.g. Hindi or English" /></label>
            <label>Work mode<select name="workMode" defaultValue={values.workMode ?? ''}>
              <option value="">No preference</option><option>Remote</option><option>On-site</option><option>Either</option>
            </select></label>
          </div>
          <label>{requestPreferenceLabel(category)}<input name="categoryPreference" maxLength={240} defaultValue={values.categoryPreference} /></label>
          <label>Must-have requirements<textarea name="mustHave" rows={2} maxLength={800} defaultValue={values.mustHave} /></label>
          <label>{recipients ? 'Message for all selected providers' : `Message to ${provider?.name}`}<textarea name="message" rows={3} maxLength={2000} defaultValue={values.message}
            placeholder="Leave blank to send an introduction with your project card." /></label>
        </div>
      </details>
      {formError && <p className="dialog-error" role="alert">{formError}</p>}
      <div className="dialog-footer service-request-footer">
        <button className="button secondary" type="button" onClick={close}>Cancel</button>
        <button className="button primary" type="submit">Review request <ArrowRight size={16} /></button>
      </div>
    </form>}
  </Dialog>;
}

export function ProposalFields({ quote, currency, deadline }: { quote?: Proposal | null; currency?: ServiceCurrency | null; deadline?: string | null }) {
  return <>
    <div className="field-grid">
      <label>Quote amount<input name="amount" type="number" min="0.01" max={1000000} step="0.01" defaultValue={quote ? quote.amount / 100 : undefined} required /></label>
      <label>Currency<select name="currency" defaultValue={quote?.currency ?? currency ?? 'USD'}>
        {quoteCurrencies.map((value) => <option key={value}>{value}</option>)}
      </select></label>
    </div>
    <label>Delivery date<input name="delivery" type="date" defaultValue={quote?.delivery} max={deadline ?? undefined} required /></label>
    <label>Scope and deliverables<textarea name="scope" rows={5} maxLength={2200} defaultValue={quote?.scope} required /></label>
  </>;
}

export function ProposalForm({ requestId, quote, deadline, close, saved }: {
  requestId: number; quote: Proposal | null; deadline?: string | null; close: () => void; saved: () => void;
}) {
  const { busy, error, save } = useApiMutation();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const amount = Math.round(Number(data.get('amount')) * 100);
    if (await save(`services/requests/${requestId}/proposal`, { ...Object.fromEntries(data), amount })) saved();
  }
  return <Dialog title={quote ? 'Revise proposal' : 'Write a proposal'} close={close} error={error}>
    <form className="field-form" onSubmit={submit}>
      <ProposalFields quote={quote} deadline={deadline} />
      <FormButtons label={quote ? 'Send revised proposal' : 'Send proposal'} close={close} busy={busy} />
    </form>
  </Dialog>;
}

export function ProposalChangesForm({ requestId, version, close, saved }: {
  requestId: number; version: number; close: () => void; saved: () => void;
}) {
  const [reviewedVersion] = useState(version);
  const { busy, error, save } = useApiMutation();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (await save(`services/requests/${requestId}/proposal-changes`, { version: reviewedVersion, body: data.get('body') })) saved();
  }
  return <Dialog title="Request changes" close={() => { if (!busy) close(); }} error={error}>
    <form className="field-form" onSubmit={submit}>
      <label>What should the provider revise?
        <textarea name="body" rows={4} maxLength={2000} placeholder="Describe changes to the scope, price or delivery date." required />
      </label>
      <FormButtons label="Send change request" close={close} busy={busy} />
    </form>
  </Dialog>;
}

export function ReviewForm({ requestId, close, saved }: { requestId: number; close: () => void; saved: () => void }) {
  const { busy, error, save } = useApiMutation();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (await save(`services/requests/${requestId}/review`, { rating: Number(data.get('rating')), body: data.get('body') })) saved();
  }
  return <Dialog title="Review completed work" close={close} error={error}>
    <form className="field-form" onSubmit={submit}>
      <p className="muted">Your name, rating and review will appear on the provider’s service page.</p>
      <label>Rating<select name="rating" defaultValue="" required>
        <option value="">Choose a rating</option>{[5, 4, 3, 2, 1].map((rating) => <option value={rating} key={rating}>{rating} {rating === 1 ? 'star' : 'stars'}</option>)}
      </select></label>
      <label>Your review<textarea name="body" rows={4} maxLength={800} required /></label>
      <FormButtons label="Publish review" close={close} busy={busy} />
    </form>
  </Dialog>;
}
