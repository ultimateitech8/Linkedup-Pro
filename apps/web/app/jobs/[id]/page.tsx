import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { Bookmark, CalendarDays } from 'lucide-react';
import { loadPublic, publicAccess } from '../../public-api';
import { CopyPublicLink, PublicJobActions } from '../../public-actions';
import { positivePublicId, signInHref, type PublicJobDetail, type SearchParams } from '../../public-data';
import { ListingFacts, PublicCompanyMark, PublicEmpty, PublicFrame } from '../../public-directory';
import { day } from '../../data';

type Props = { params: Promise<{ id: string }>; searchParams: Promise<SearchParams> };

const publicJob = cache(async (id: string) => {
  if (!positivePublicId(id)) return null;
  try { return await loadPublic<PublicJobDetail>(`jobs/${id}`, true); }
  catch { return undefined; }
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const job = await publicJob((await params).id);
  return job ? { title: `${job.title} at ${job.company} | Linkedup Pro`, description: job.description.slice(0, 160),
    alternates: { canonical: `/jobs/${job.id}` } } : { title: 'Public job | Linkedup Pro', robots: { index: false } };
}

export default async function PublicJobPage({ params, searchParams }: Props) {
  const [{ id }, query, access] = await Promise.all([params, searchParams, publicAccess()]);
  const job = await publicJob(id);
  if (job === null) notFound();
  if (!job) return <PublicFrame access={access} section="Jobs"><div className="guest-width guest-results">
    <PublicEmpty title="Job details are temporarily unavailable">Try reloading this page in a moment.</PublicEmpty>
  </div></PublicFrame>;

  const path = `/jobs/${job.id}`;
  const intent = query.intent === 'apply' || query.intent === 'save' ? query.intent : undefined;
  return <PublicFrame access={access} section="Jobs" returnTo={path}>
    <div className="guest-width guest-detail">
      <Link className="text-link" href="/jobs">All jobs</Link>
      <section className="guest-card guest-detail-hero">
        <div className="guest-listing-top">
          <PublicCompanyMark id={job.companyId} name={job.company} hasLogo={job.hasLogo} />
          <div>{job.companyId ? <Link className="guest-detail-company" href={`/companies/${job.companyId}`}>{job.company}</Link> :
            <p className="guest-detail-company">{job.company}</p>}
          <h1>{job.title}</h1></div>
        </div>
        <ListingFacts job={job} />
        <p className="guest-salary">{job.salary}</p>
        {job.experienceLevel && <p className="muted">{job.experienceLevel}</p>}
        {access.memberId ? <PublicJobActions id={job.id} saved={job.saved} applied={job.applied} canManage={job.canManage} intent={intent}
          applyUrl={job.applyUrl} questions={job.screeningQuestions} /> :
          <div className="guest-actions">
            {job.applyUrl ? <a className="button primary" href={job.applyUrl} target="_blank" rel="noreferrer">Apply on employer website</a> :
              <Link className="button primary" href={signInHref(`${path}?intent=apply`)}>Apply now</Link>}
            <Link className="button secondary" href={signInHref(`${path}?intent=save`)}><Bookmark aria-hidden="true" size={16} /> Save job</Link>
            <CopyPublicLink path={path} />
          </div>}
      </section>
      <div className="guest-detail-columns">
        <section className="guest-card guest-detail-body">
          <h2>About the role</h2><p className="body-copy">{job.description}</p>
          {job.requiredSkills.length > 0 && <div><h2>Required skills</h2>
            <div className="guest-tags">{job.requiredSkills.map((skill) => <span key={skill}>{skill}</span>)}</div></div>}
        </section>
        {job.responseDate && !job.applyUrl && <aside className="guest-card guest-detail-body guest-details-aside">
          <CalendarDays aria-hidden="true" size={22} /><h2>Hiring timeline</h2>
          <p>Expected response by {day(job.responseDate)}.</p>
          <p>You can follow updates from the hiring team after you apply.</p>
        </aside>}
      </div>
    </div>
  </PublicFrame>;
}
