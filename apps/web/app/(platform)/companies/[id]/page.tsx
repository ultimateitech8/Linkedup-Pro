import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { Globe2, MapPin } from 'lucide-react';
import { loadPublic, publicAccess } from '../../../public-api';
import { CopyPublicLink } from '../../../public-actions';
import { positivePublicId, publicBrandPath, signInHref, type PublicCompanyDetail, type SearchParams } from '../../../public-data';
import { PublicCompanyMark, PublicEmpty, PublicFrame, PublicJobCard } from '../../../public-directory';
import { WorkspaceSection } from '../../../dashboard-page';
import { requireWorkspace, workspaceDestination } from '../../../workspace-access';

type Props = { params: Promise<{ id: string }>; searchParams: Promise<SearchParams> };

const publicCompany = cache(async (id: string) => {
  if (!positivePublicId(id)) return null;
  try { return await loadPublic<PublicCompanyDetail>(`companies/${id}`, true); }
  catch { return undefined; }
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const detail = await publicCompany((await params).id);
  return detail ? { title: `${detail.company.name} | Linkedup Pro`, description: detail.company.description.slice(0, 160),
    alternates: { canonical: `/companies/${detail.company.id}` } } : { title: 'Company | Linkedup Pro', robots: { index: false } };
}

export default async function PublicCompanyPage({ params, searchParams }: Props) {
  const [{ id }, query, access] = await Promise.all([params, searchParams, publicAccess()]);
  if (!positivePublicId(id)) notFound();
  if (access.memberId) {
    await requireWorkspace(workspaceDestination(`/companies/${id}`, query));
    return <WorkspaceSection view="companies" id={Number(id)} />;
  }
  const detail = await publicCompany(id);
  if (detail === null) notFound();
  if (!detail) return <PublicFrame access={access} section="Companies"><div className="guest-width guest-results">
    <PublicEmpty title="Company details are temporarily unavailable">Try reloading this page in a moment.</PublicEmpty>
  </div></PublicFrame>;

  const { company, jobs } = detail;
  const path = `/companies/${company.id}`;
  return <PublicFrame access={access} section="Companies" returnTo={workspaceDestination(path, query)}>
    <div className="guest-width guest-detail">
      <Link className="text-link" href="/companies">All companies</Link>
      <section className="guest-card guest-company-hero">
        {company.hasBanner && <img className="guest-company-banner" src={publicBrandPath(company.id, 'banner')} alt={company.bannerAlt} />}
        <div className="guest-detail-hero">
          <div className="guest-listing-top">
            <PublicCompanyMark id={company.id} name={company.name} hasLogo={company.hasLogo} />
            <div><h1>{company.name}</h1><p className="guest-detail-company">{company.industry}</p>
              {company.verified && <span className="status green">Verified company domain</span>}</div>
          </div>
          <div className="guest-facts"><span><MapPin aria-hidden="true" size={17} />{company.headquarters}</span>
            <span>{company.size} employees</span><span>{company.workplace}</span></div>
          <div className="guest-actions">
            <Link className="button primary" href={signInHref(`${path}?intent=follow`)}>Follow company</Link>
            <CopyPublicLink path={path} />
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
      <section aria-labelledby="company-open-roles">
        <div className="guest-section-heading"><h2 id="company-open-roles">Open roles</h2></div>
        {jobs.length > 0 ? <div className="guest-card-grid">{jobs.map((job) => <PublicJobCard job={job} key={job.id} />)}</div> :
          <p className="guest-content-note">This company has no public job openings right now.</p>}
      </section>
    </div>
  </PublicFrame>;
}
