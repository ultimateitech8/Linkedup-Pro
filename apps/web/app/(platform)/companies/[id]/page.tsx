import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { Globe2, MapPin } from 'lucide-react';
import { loadPublic, publicAccess } from '../../../public-api';
import { CompanyPageActions } from '../../../company-page-actions';
import { CompanyHiringHistory, TeamProjectCard } from '../../../company-workspace';
import { companyPath, positivePublicId, publicBrandPath, signInHref, validCompanyKey, type PublicCompanyDetail, type SearchParams } from '../../../public-data';
import { PublicCompanyMark, PublicEmpty, PublicFrame, PublicJobCard } from '../../../public-directory';
import { WorkspaceSection } from '../../../dashboard-page';
import { requireWorkspace, workspaceDestination } from '../../../workspace-access';

type Props = { params: Promise<{ id: string }>; searchParams: Promise<SearchParams> };

const publicCompany = cache(async (id: string) => {
  if (!validCompanyKey(id)) return null;
  try { return await loadPublic<PublicCompanyDetail>(`companies/${id}`, true); }
  catch { return undefined; }
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const detail = await publicCompany((await params).id);
  return detail ? { title: `${detail.company.name} | Linkedup Pro`, description: detail.company.description.slice(0, 160),
    alternates: { canonical: companyPath(detail.company.id,detail.company.slug) } } : { title: 'Company | Linkedup Pro', robots: { index: false } };
}

export default async function PublicCompanyPage({ params, searchParams }: Props) {
  const [{ id }, query, access] = await Promise.all([params, searchParams, publicAccess()]);
  if (!validCompanyKey(id)) notFound();
  if (access.memberId) {
    await requireWorkspace(workspaceDestination(`/companies/${id}`, query));
    const identity = positivePublicId(id) ? { id: Number(id) } : await loadPublic<{ id:number }>(`companies/${id}/route`,true).catch(() => undefined);
    if (identity === null) notFound();
    if (identity) return <WorkspaceSection view="companies" id={identity.id} />;
  }
  const detail = access.memberId ? undefined : await publicCompany(id);
  if (detail === null) notFound();
  if (!detail) return <PublicFrame access={access} section="Companies"><div className="guest-width guest-results">
    <PublicEmpty title="Company details are temporarily unavailable">Try reloading this page in a moment.</PublicEmpty>
  </div></PublicFrame>;

  const { company, jobs, teamProjects, companyResponse } = detail;
  const path = companyPath(company.id,company.slug);
  return <PublicFrame access={access} section="Companies" returnTo={workspaceDestination(path, query)}>
    <div className="guest-width guest-detail">
      <Link className="text-link" href="/companies">All companies</Link>
      <section className="guest-card guest-company-hero">
        {company.hasBanner && <img className="guest-company-banner" src={publicBrandPath(company.id, 'banner')} alt={company.bannerAlt} />}
        <div className="guest-detail-hero">
          <div className="guest-listing-top">
            <PublicCompanyMark id={company.id} name={company.name} hasLogo={company.hasLogo} />
            <div><h1>{company.name}</h1>{company.tagline && <p className="company-tagline">{company.tagline}</p>}
              {company.verified && <span className="status green">Verified company domain</span>}</div>
          </div>
          <div className="guest-facts"><span>{company.industry}</span><span><MapPin aria-hidden="true" size={17} />{company.headquarters}</span>
            <span>{company.size} employees</span><span>{company.workplace}</span></div>
          <div className="guest-actions">
            <Link className="button primary" href={signInHref(`${path}?intent=follow`)}>Follow company</Link>
            <Link className="button secondary" href="#company-open-roles">View jobs</Link>
            <CompanyPageActions id={company.id} slug={company.slug} member={false} />
          </div>
        </div>
      </section>
      <div className="guest-detail-columns">
        <section className="guest-card guest-detail-body"><h2>About {company.name}</h2><p className="body-copy">{company.description}</p>
          {company.culture && <div><h2>Life at {company.name}</h2><p className="body-copy">{company.culture}</p></div>}
        </section>
        <aside className="guest-card guest-detail-body guest-details-aside">
          <MapPin aria-hidden="true" size={22} /><h2>Locations</h2>
          <ul>{[...new Set([company.headquarters, ...company.locations])].map((location) => <li key={location}>{location}</li>)}</ul>
          {company.website && <a className="text-link" href={company.website} target="_blank" rel="noopener noreferrer"><Globe2 size={16} aria-hidden="true" /> Visit website</a>}
        </aside>
      </div>
      {!!teamProjects?.length && <section aria-labelledby="public-company-projects">
        <div className="guest-section-heading"><h2 id="public-company-projects">Verified team projects</h2></div>
        <div className="company-life-grid">{teamProjects.map((project) => <TeamProjectCard key={project.id} project={project} />)}</div>
      </section>}
      <section aria-labelledby="company-open-roles">
        <div className="guest-section-heading"><h2 id="company-open-roles">Open roles</h2></div>
        {companyResponse && <CompanyHiringHistory history={companyResponse} />}
        {jobs.length > 0 ? <div className="guest-card-grid">{jobs.map((job) => <PublicJobCard job={job} key={job.id} companySource />)}</div> :
          <div className="guest-content-note"><p>This company has no public job openings right now.</p>
            <Link className="text-link" href={signInHref(`${path}?tab=jobs`)}>Get job alerts</Link></div>}
      </section>
    </div>
  </PublicFrame>;
}
