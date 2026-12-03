import Link from 'next/link';
import type { ReactNode } from 'react';
import { BadgeCheck, BriefcaseBusiness, Building2, CalendarDays, ChevronDown, MapPin, Search } from 'lucide-react';
import { Brand } from './components';
import { day } from './data';
import { loadPublic } from './public-api';
import { companyJobHref, companyPath, employmentTypes, publicBrandPath, publicQuery, signInHref, workModes,
  type PublicAccess, type PublicCompany, type PublicFilters, type PublicJob, type PublicResults } from './public-data';

type Section = 'Home' | 'Jobs' | 'Companies' | 'Profile';
const directories = [{ name: 'Jobs', href: '/jobs' }, { name: 'Companies', href: '/companies' }] as const;

export function PublicFrame({ access, section, returnTo = '/', children }: {
  access: PublicAccess; section?: Section; returnTo?: string; children: ReactNode;
}) {
  if (access.memberId) return <div className="workspace-route-content">{children}</div>;

  return <div className="guest-shell">
    <a href="#main-content" className="skip">Skip to content</a>
    <header className="guest-header"><div className="guest-width guest-nav">
      <Link href="/" className="brand-home-link" aria-label="Linkedup Pro home"><Brand /></Link>
      <nav aria-label="Explore Linkedup Pro">
        {directories.map(({ name, href }) => <Link key={name} href={href} aria-current={section === name ? 'page' : undefined}>{name}</Link>)}
      </nav>
      <div className="guest-account">
        <Link className="guest-sign-in" href={signInHref(returnTo)}>Sign in</Link>
        <Link className="button primary" href={signInHref(returnTo, true)}>{access.inviteOnly ? 'Join the beta' : 'Join now'}</Link>
      </div>
    </div></header>
    <main id="main-content" tabIndex={-1}>{children}</main>
    <footer className="guest-footer"><div className="guest-width">
      <Link href="/" className="brand-home-link" aria-label="Linkedup Pro home"><Brand /></Link>
      <nav aria-label="Footer">{directories.map(({ name, href }) => <Link key={name} href={href}>{name}</Link>)}
        {access.demoMode && <Link href="/sign-in">Demo workspace</Link>}
      </nav>
    </div></footer>
  </div>;
}

export function PublicCompanyMark({ id, name, hasLogo, member = false }: { id: number | null; name: string; hasLogo: boolean; member?: boolean }) {
  return <span aria-hidden="true" className="guest-company-mark">
    {id && hasLogo ? <img src={member ? `/api/companies/${id}/media/logo` : publicBrandPath(id, 'logo')} alt="" loading="lazy" /> :
      Array.from(name.trim())[0]?.toUpperCase() || <Building2 size={21} />}
  </span>;
}

export function PublicJobCard({ job, companySource = false }: { job: PublicJob; companySource?: boolean }) {
  return <article className="guest-card guest-listing-card">
    <div className="guest-listing-top">
      <PublicCompanyMark id={job.companyId} name={job.company} hasLogo={job.hasLogo} />
      <div><h3><Link prefetch={companySource ? false : undefined} href={companySource ? companyJobHref(job.id,{ source: 'jobs' }) : `/jobs/${job.id}`}>{job.title}</Link></h3><p>{job.company}</p></div>
    </div>
    <p className="guest-card-location"><MapPin aria-hidden="true" size={16} />{job.location}</p>
    <div className="guest-tags"><span>{job.workMode}</span><span>{job.employmentType}</span>
      {job.applicationDeadline && <span>Apply by {day(job.applicationDeadline)}</span>}</div>
  </article>;
}

export function PublicCompanyCard({ company }: { company: PublicCompany }) {
  return <article className="guest-card guest-listing-card">
    <div className="guest-listing-top">
      <PublicCompanyMark id={company.id} name={company.name} hasLogo={company.hasLogo} />
      <div><h3><Link href={companyPath(company.id,company.slug)}>{company.name}</Link></h3><p>{company.industry}</p></div>
    </div>
    <p className="guest-card-location"><MapPin aria-hidden="true" size={16} />{company.headquarters}</p>
    <p className="guest-role-count">{company.openRoles === 1 ? '1 open role' : `${company.openRoles} open roles`}</p>
  </article>;
}

export function PublicEmpty({ title, children }: { title: string; children: ReactNode }) {
  return <div className="guest-card guest-empty"><h2>{title}</h2><p>{children}</p></div>;
}

function FilterSelect({ title, name, options, selected }: { title: string; name: string; options: string[]; selected: string }) {
  return <label className="guest-filter-select"><span>{title}</span>
    <select name={name} defaultValue={selected}><option value="">Any</option>{options.map((value) => <option key={value}>{value}</option>)}</select>
    <ChevronDown aria-hidden="true" size={16} />
  </label>;
}

function DirectorySearch({ jobs, values, hero = false }: { jobs: boolean; values?: PublicFilters; hero?: boolean }) {
  return <form action={jobs ? '/jobs' : '/companies'} className={`guest-search${hero ? ' guest-search-hero' : ' guest-search-directory'}`}>
    <div className="guest-search-fields">
      <label className="guest-search-field"><span>{jobs ? 'Job title, skill or company' : 'Company or industry'}</span>
        <Search aria-hidden="true" size={18} /><input name="q" maxLength={120} defaultValue={values?.q} placeholder={jobs ? 'Product designer' : 'Software'} />
      </label>
      <label className="guest-search-field"><span>Location</span>
        <MapPin aria-hidden="true" size={18} /><input name="location" maxLength={120} defaultValue={values?.location} placeholder="City or region" />
      </label>
      <button className="button primary">{jobs ? 'Search jobs' : 'Search companies'}</button>
    </div>
    {jobs && !hero && <div className="guest-filters">
      <FilterSelect title="Work arrangement" name="workMode" options={workModes} selected={values?.workMode ?? ''} />
      <FilterSelect title="Employment type" name="employmentType" options={employmentTypes} selected={values?.employmentType ?? ''} />
      {values && (values.q || values.location || values.workMode || values.employmentType) &&
        <Link className="text-link" href="/jobs">Clear filters</Link>}
    </div>}
  </form>;
}

export async function PublicHome({ access }: { access: PublicAccess }) {
  const [jobs, companies] = await Promise.all([
    loadPublic<PublicResults<PublicJob>>('jobs?limit=3').catch(() => null),
    loadPublic<PublicResults<PublicCompany>>('companies?limit=3').catch(() => null)
  ]);
  return <PublicFrame access={access} section="Home">
    <section className="guest-hero">
      <div className="guest-width guest-hero-inner">
        <div className="guest-hero-copy">
          <h1>Find your next role. <span>Show the work behind it.</span></h1>
          <p>Discover jobs, explore hiring teams, and build a professional profile that shows what you’ve contributed.</p>
          <DirectorySearch jobs hero />
        </div>
        <div className="guest-hero-art"><img src="/images/workspace.jpg" alt="" fetchPriority="high" width={1000} height={667} /></div>
      </div>
    </section>
    <div className="guest-width guest-home-content">
      <section aria-labelledby="recent-jobs">
        <div className="guest-section-heading"><h2 id="recent-jobs">Recent jobs</h2><Link className="button secondary" href="/jobs">Browse all jobs</Link></div>
        {jobs?.items.length ? <div className="guest-card-grid">{jobs.items.map((job) => <PublicJobCard key={job.id} job={job} />)}</div> :
          <p className="guest-content-note">{jobs ? 'New public listings will appear here.' : 'Recent listings are temporarily unavailable.'}</p>}
      </section>
      <section aria-labelledby="hiring-companies">
        <div className="guest-section-heading"><h2 id="hiring-companies">Explore companies</h2><Link className="button secondary" href="/companies">Browse companies</Link></div>
        {companies?.items.length ? <div className="guest-card-grid">{companies.items.map((company) => <PublicCompanyCard key={company.id} company={company} />)}</div> :
          <p className="guest-content-note">{companies ? 'Public company pages will appear here.' : 'Company pages are temporarily unavailable.'}</p>}
      </section>
      <section className="guest-feature-grid" aria-label="What you can do on Linkedup Pro">
        <article><BadgeCheck aria-hidden="true" size={25} /><h2>Show what you contributed</h2>
          <p>Add a project to your profile and ask a teammate to confirm the work you did.</p></article>
        <article><CalendarDays aria-hidden="true" size={25} /><h2>Follow each application</h2>
          <p>See status updates from the hiring team in one timeline, from application to decision.</p></article>
      </section>
    </div>
  </PublicFrame>;
}

export async function Directory({ access, filters, jobs }: { access: PublicAccess; filters: PublicFilters; jobs: boolean }) {
  const path = jobs ? '/jobs' : '/companies';
  const returnTo = path + publicQuery(filters);
  const results = jobs
    ? await loadPublic<PublicResults<PublicJob>>(returnTo.slice(1)).catch(() => null)
    : await loadPublic<PublicResults<PublicCompany>>(returnTo.slice(1)).catch(() => null);
  const filtering = Boolean(filters.q || filters.location || filters.workMode || filters.employmentType);
  return <PublicFrame access={access} section={jobs ? 'Jobs' : 'Companies'} returnTo={returnTo}>
    <section className="guest-directory-intro"><div className="guest-width">
      <h1>{jobs ? 'Find jobs' : 'Explore companies'}</h1>
      <p>{jobs ? 'Search roles by location, work arrangement, and employment type.' : 'Discover teams and see where they’re hiring.'}</p>
      <DirectorySearch jobs={jobs} values={filters} />
    </div></section>
    <section className="guest-width guest-results" aria-label={jobs ? 'Job search results' : 'Company search results'}>
      {!results ? <PublicEmpty title="Search is temporarily unavailable">Try reloading this page in a moment.</PublicEmpty> :
        !results.items.length ? <PublicEmpty title={filtering ? 'No matches found' : jobs ? 'No public jobs yet' : 'No public companies yet'}>
          {filtering ? 'Try a different keyword or location.' : 'Check back as new pages are published.'}
        </PublicEmpty> :
        <div className="guest-card-grid">
          {results.items.map((item) => 'title' in item ? <PublicJobCard key={item.id} job={item} /> : <PublicCompanyCard key={item.id} company={item} />)}
        </div>}
      {results && (filters.page > 1 || results.hasMore) && <nav className="guest-pagination" aria-label="Search result pages">
        {filters.page > 1 && <Link className="button secondary" href={path + publicQuery({ ...filters, page: filters.page - 1 })}>Previous</Link>}
        <span>Page {filters.page}</span>
        {results.hasMore && filters.page < 10000 && <Link className="button secondary" href={path + publicQuery({ ...filters, page: filters.page + 1 })}>Next</Link>}
      </nav>}
    </section>
  </PublicFrame>;
}

export function ListingFacts({ job }: { job: Pick<PublicJob, 'location' | 'workMode' | 'employmentType'> }) {
  return <div className="guest-facts"><span><MapPin aria-hidden="true" size={17} />{job.location}</span>
    <span><BriefcaseBusiness aria-hidden="true" size={17} />{job.workMode} · {job.employmentType}</span></div>;
}
