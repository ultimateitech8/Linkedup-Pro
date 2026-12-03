'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Check, ChevronRight, Circle } from 'lucide-react';
import { BrandAvatar, Dialog } from './components';
import { api, companyImagePath, type Job } from './data';
import { CoverPicker } from './publication-cover';
import { appendCover, type CoverSelection } from './publications-data';
import { companySizes, type CompanyPage, type Showcase } from './company-data';

export type CompanySetupField = 'logo' | 'banner' | 'tagline' | 'website';

export function CompanySetupChecklist({ company, hasUpdate, edit, verify, publish }: {
  company: CompanyPage; hasUpdate: boolean; edit: (field: CompanySetupField) => void; verify: () => void; publish: () => void;
}) {
  const tasks = [
    { label: 'Add a company logo', done: company.hasLogo, action: () => edit('logo') },
    { label: 'Add a cover image', done: company.hasBanner, action: () => edit('banner') },
    { label: 'Write a tagline', done: Boolean(company.tagline), action: () => edit('tagline') },
    { label: 'Add your website', done: Boolean(company.website), action: () => edit('website') },
    { label: 'Verify your company domain', done: company.verified, action: company.website ? verify : () => edit('website') },
    { label: 'Publish your first update', done: hasUpdate, action: publish }
  ];
  const complete = tasks.filter((task) => task.done).length;
  return <section className="card content-card company-setup-card" aria-labelledby="company-setup-heading">
    <div className="section-heading"><h2 id="company-setup-heading">Company setup</h2><span className="muted">{complete} of {tasks.length} complete</span></div>
    <progress value={complete} max={tasks.length} aria-label="Company setup progress" />
    <ul>{tasks.map((task) => <li key={task.label}>
      {task.done ? <span><Check size={17} aria-hidden="true" /><span className="sr-only">Complete </span>{task.label}</span> :
        <button type="button" onClick={task.action}><Circle size={16} aria-hidden="true" />{task.label}<ChevronRight size={16} aria-hidden="true" /></button>}
    </li>)}</ul>
  </section>;
}

function useMediaPreview(selection: CoverSelection, saved?: string) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!selection.file) { setUrl(''); return; }
    const localUrl = URL.createObjectURL(selection.file);
    setUrl(localUrl);
    return () => URL.revokeObjectURL(localUrl);
  }, [selection.file]);
  return selection.remove ? undefined : url || saved;
}

export function CompanyProfileForm({ company, focus, close, done }: {
  company?: CompanyPage; focus?: CompanySetupField; close: () => void; done: (id: number, slug?: string) => void;
}) {
  const [logo, setLogo] = useState({ file: null as File | null, alt: company?.logoAlt ?? '', remove: false });
  const [banner, setBanner] = useState({ file: null as File | null, alt: company?.bannerAlt ?? '', remove: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [name, setName] = useState(company?.name ?? '');
  const [tagline, setTagline] = useState(company?.tagline ?? '');
  const formRef = useRef<HTMLFormElement>(null);
  const savedLogo = company?.hasLogo ? companyImagePath(company,'logo') : undefined;
  const savedBanner = company?.hasBanner ? companyImagePath(company,'banner') : undefined;
  const logoPreview = useMediaPreview(logo,savedLogo);
  const bannerPreview = useMediaPreview(banner,savedBanner);
  useEffect(() => {
    if (focus) formRef.current?.querySelector<HTMLElement>(`[data-company-field="${focus}"] input`)?.focus();
  }, [focus]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      const form = new FormData(event.currentTarget);
      form.set('publiclyListed', String(form.has('publiclyListed')));
      appendCover(form, logo, 'logo');
      appendCover(form, banner, 'banner');
      const saved = await api<{ id: number; slug?: string }>(company ? `companies/${company.id}` : 'companies',
        { method: company ? 'PATCH' : 'POST', body: form });
      done(saved.id,saved.slug);
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }
  return <Dialog title={company ? 'Edit company' : 'Create a company page'} close={close} error={error}>
    <form ref={formRef} className="field-form company-form" onSubmit={submit}>
      <label>Company name<input autoFocus={!focus} name="name" value={name} onChange={(event) => setName(event.target.value)} maxLength={100} required /></label>
      <label data-company-field="tagline">Tagline <small>Optional</small><input name="tagline" value={tagline} onChange={(event) => setTagline(event.target.value)} maxLength={120} /></label>
      <label>Description<textarea name="description" defaultValue={company?.description} rows={3} maxLength={2400} required /></label>
      <div className="event-form-grid">
        <label>Industry<input name="industry" defaultValue={company?.industry} maxLength={80} required /></label>
        <label>Company size<select name="size" defaultValue={company?.size ?? companySizes[0]}>{companySizes.map((size) => <option key={size}>{size}</option>)}</select></label>
      </div>
      <div className="event-form-grid">
        <label>Headquarters<input name="headquarters" defaultValue={company?.headquarters} maxLength={120} required /></label>
        <label>Workplace<select name="workplace" defaultValue={company?.workplace ?? 'Varies by role'}>
          {['On-site','Hybrid','Remote','Varies by role'].map((item) => <option key={item}>{item}</option>)}
        </select></label>
      </div>
      <label>Other locations <small>Optional · One per line</small><textarea name="locations" defaultValue={company?.locations.join('\n')} rows={2} maxLength={900} /></label>
      <label data-company-field="website">Website <small>Optional</small><input name="website" type="url" defaultValue={company?.website ?? ''} maxLength={2048} placeholder="https://…" /></label>
      <label>Life at the company <small>Optional</small><textarea name="culture" defaultValue={company?.culture} rows={3} maxLength={3000} /></label>
      <label className="guest-check"><input name="publiclyListed" type="checkbox" defaultChecked={company?.publiclyListed} /> Publish this page to logged-out visitors</label>
      <div className="event-form-grid">
        <label>Action button label <small>Optional</small><input name="ctaLabel" defaultValue={company?.ctaLabel ?? ''} maxLength={40} placeholder="Contact us" /></label>
        <label>Action button link <small>Optional</small><input name="ctaUrl" type="url" defaultValue={company?.ctaUrl ?? ''} maxLength={2048} placeholder="https://…" /></label>
      </div>
      <div data-company-field="logo"><CoverPicker value={logo} update={setLogo} existing={savedLogo}
        label="Company logo" altLabel="Logo description" removeLabel="Remove logo" previewClass="company-logo-preview" maxMb={2} /></div>
      <div data-company-field="banner"><CoverPicker value={banner} update={setBanner} existing={savedBanner}
        label="Company banner" altLabel="Banner description" removeLabel="Remove banner" /></div>
      <section className="company-brand-previews" aria-label="Company branding preview">
        {(['Desktop','Mobile'] as const).map((size) => <figure className={`company-brand-sample ${size.toLowerCase()}`} key={size}>
          <figcaption>{size} preview</figcaption>
          <div className="company-brand-sample-page">
            <div className="company-brand-cover">{bannerPreview && <img src={bannerPreview} alt={banner.alt} />}</div>
            <div className="company-brand-identity"><span className="company-brand-sample-logo">
              {logoPreview ? <img src={logoPreview} alt={logo.alt} /> : name.trim().charAt(0).toUpperCase() || 'C'}
            </span><strong>{name.trim() || 'Company name'}</strong>{tagline.trim() && <p>{tagline}</p>}</div>
          </div>
        </figure>)}
      </section>
      <div className="dialog-footer"><button type="button" className="button secondary" onClick={close}>Cancel</button>
        <button className="button primary" disabled={busy}>{company ? 'Save changes' : 'Create company page'}</button></div>
    </form>
  </Dialog>;
}

export function CompanyUpdateForm({ company, jobs, close, done }: { company: CompanyPage; jobs: Job[]; close: () => void; done: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const form = new FormData(event.currentTarget);
      await api(`companies/${company.id}/updates`, {
        method: 'POST', body: JSON.stringify({ body: form.get('body'), notifyEmployees: form.has('notifyEmployees'), jobId: Number(form.get('jobId')) || undefined })
      });
      done();
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }
  return <Dialog title="Post a company update" close={close} error={error}><form className="field-form" onSubmit={submit}>
    <div className="company-post-identity"><BrandAvatar brand={company} /><strong>{company.name}</strong></div>
    <label>Update<textarea name="body" autoFocus rows={5} required maxLength={3000} /></label>
    {jobs.length>0 && <label>Link an open job <small>Optional</small><select name="jobId"><option value="">No job linked</option>
      {jobs.map((job) => <option key={job.id} value={job.id}>{job.title}</option>)}</select></label>}
    <label className="company-notify"><input type="checkbox" name="notifyEmployees" /> Notify employees</label>
    <div className="dialog-footer"><button type="button" className="button secondary" onClick={close}>Cancel</button>
      <button className="button primary" disabled={busy}>Publish update</button></div>
  </form></Dialog>;
}

export function ShowcaseForm({ company, page, close, done }: { company: CompanyPage; page?: Showcase; close: () => void; done: (id: number) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const form = Object.fromEntries(new FormData(event.currentTarget));
      const base = `companies/${company.id}/pages`;
      const saved = await api<{ id: number }>(page ? `${base}/${page.id}` : base,
        { method: page ? 'PATCH' : 'POST', body: JSON.stringify(form) });
      done(saved.id);
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }
  return <Dialog title={page ? 'Edit page' : 'Create a product or showcase page'} close={close} error={error}>
    <form className="field-form" onSubmit={submit}>
      <label>Page type<select name="kind" defaultValue={page?.kind ?? 'Product'}><option>Product</option><option>Showcase</option></select></label>
      <label>Page title<input name="title" autoFocus defaultValue={page?.title} maxLength={100} required /></label>
      <label>Description<textarea name="description" defaultValue={page?.description} rows={5} maxLength={2000} required /></label>
      <label>Website <small>Optional</small><input name="url" type="url" defaultValue={page?.url ?? ''} maxLength={2048} placeholder="https://…" /></label>
      <div className="dialog-footer"><button type="button" className="button secondary" onClick={close}>Cancel</button>
        <button className="button primary" disabled={busy}>{page ? 'Save changes' : 'Create page'}</button></div>
    </form>
  </Dialog>;
}
