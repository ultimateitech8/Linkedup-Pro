import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { ArrowLeft, ArrowUpRight, BadgeCheck, Bookmark, CalendarDays } from 'lucide-react';
import { loadMemberJob, loadPublic, publicAccess } from '../../../public-api';
import { CopyPublicLink, MemberJobOptions, PublicJobActions } from '../../../public-actions';
import { jobPageHref, positivePublicId, signInHref, type JobPageSource, type MemberJobDetail, type PublicJobDetail, type SearchParams, type SimilarJob } from '../../../public-data';
import { ListingFacts, PublicCompanyMark, PublicEmpty, PublicFrame } from '../../../public-directory';
import { day } from '../../../data';
import { SkillMatch } from '../../../job-details';
import { TeamProjectCard } from '../../../company-workspace';
import { requireWorkspace, workspaceDestination } from '../../../workspace-access';

type Props = { params: Promise<{ id: string }>; searchParams: Promise<SearchParams> };

const publicJob = cache(async (id: string) => {
  if (!positivePublicId(id)) return null;
  try { return await loadPublic<PublicJobDetail>(`jobs/${id}`, true); }
  catch { return undefined; }
});

const memberJob = cache(async (id: string) => {
  if (!positivePublicId(id)) return null;
  try { return await loadMemberJob(id); }
  catch { return undefined; }
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const [{ id }, access] = await Promise.all([params, publicAccess()]);
  const listing = access.memberId ? await memberJob(id) : null;
  const job = access.memberId ? listing : await publicJob(id);
  return job && (!listing || (listing.publiclyListed && !listing.closed))
    ? { title: `${job.title} at ${job.company} | Linkedup Pro`, description: job.description.slice(0, 160),
      alternates: { canonical: jobPageHref(job.id) } }
    : { title: 'Job details | Linkedup Pro', robots: { index: false } };
}

const jobSources: Record<JobPageSource, string> = { saved: 'Saved jobs', applications: 'Applications', manage: 'Manage jobs' };

function SimilarJobs({ jobs, from, member, back }: { jobs: SimilarJob[]; from?: JobPageSource; member: boolean; back: string }) {
  return <section id="similar-jobs" className="similar-jobs" aria-labelledby="similar-jobs-heading">
    <h2 id="similar-jobs-heading">Similar jobs</h2>
    {jobs.length ? <div className="similar-jobs-grid">{jobs.map((job) => <article key={job.id} className="guest-card job-link-card similar-job-card">
      <div className="guest-listing-top"><PublicCompanyMark id={job.companyId} name={job.company} hasLogo={job.hasLogo} member={member} />
        <div><h3><Link className="job-card-link" href={jobPageHref(job.id,from)} prefetch={false}>{job.title}</Link></h3><p>{job.company}</p></div>
        <ArrowUpRight size={17} className="similar-job-arrow" aria-hidden="true" />
      </div>
      <ListingFacts job={job} />
      <div className="similar-job-foot"><strong>{job.salary}</strong><span>{job.reason}</span></div>
    </article>)}</div> : <div className="guest-card similar-jobs-empty">
      <p className="muted">No similar open roles right now.</p><Link className="text-link" href={back}>Explore jobs</Link>
    </div>}
  </section>;
}

export default async function JobPage({ params, searchParams }: Props) {
  const [{ id }, query, access] = await Promise.all([params, searchParams, publicAccess()]);
  if (!positivePublicId(id)) notFound();
  const member = Boolean(access.memberId);
  if (member) await requireWorkspace(workspaceDestination(`/jobs/${id}`, query));
  const memberListing: MemberJobDetail | null | undefined = member ? await memberJob(id) : null;
  const job = member ? memberListing : await publicJob(id);
  if (job === null) notFound();
  if (!job) return <PublicFrame access={access} section="Jobs"><div className="guest-width guest-results">
    <PublicEmpty title="Job details are temporarily unavailable">Try reloading this page in a moment.</PublicEmpty>
  </div></PublicFrame>;

  const path = jobPageHref(job.id);
  const from = member && (query.from === 'saved' || query.from === 'applications' || query.from === 'manage') ? query.from : undefined;
  const allJobs = '/jobs';
  const back = from ? `/jobs?tab=${from}` : allJobs;
  const closed = Boolean(memberListing?.closed);
  const showSkillMatch = member && !job.canManage && !memberListing?.hiddenByModeration && job.requiredSkills.length > 0;
  const showTimeline = job.responseDate && !job.applyUrl && !closed;
  const intent = query.intent === 'apply' || query.intent === 'save' ? query.intent : undefined;
  return <PublicFrame access={access} section="Jobs" returnTo={workspaceDestination(path, query)}>
    <div className="guest-width guest-detail job-dedicated-page">
      <Link className="text-link job-back" href={back}><ArrowLeft size={17} aria-hidden="true" /> Back to {from ? jobSources[from] : 'Jobs'}</Link>
      <header className="guest-card guest-detail-hero job-detail-hero">
        <div className="guest-listing-top">
          <PublicCompanyMark id={job.companyId} name={job.company} hasLogo={job.hasLogo} member={member} />
          <div>{job.companyId ? <Link className="guest-detail-company" href={`/companies/${job.companyId}`}>{job.company}</Link> :
            <p className="guest-detail-company">{job.company}</p>}
            {job.companyVerified && <span className="status green job-verified-badge"><BadgeCheck size={14} aria-hidden="true" /> Verified company domain</span>}
            <h1>{job.title}</h1>
          </div>
        </div>
        <ListingFacts job={job} />
        <div className="job-hero-pay"><strong className="guest-salary">{job.salary}</strong>
          {job.experienceLevel && <span className="muted">{job.experienceLevel}</span>}
          {closed && <span className="status">{memberListing?.hiddenByModeration ? 'Hidden by moderation' : 'Closed'}</span>}
        </div>
        {member ? <PublicJobActions key={job.id} id={job.id} saved={job.saved} applied={job.applied} canManage={job.canManage} closed={closed} intent={intent}
          applyUrl={job.applyUrl} questions={job.screeningQuestions} /> :
          <div className="guest-actions">
            {job.applyUrl ? <a className="button primary" href={job.applyUrl} target="_blank" rel="noreferrer">Apply on employer website</a> :
              <Link className="button primary" href={signInHref(`${path}?intent=apply`)}>Apply now</Link>}
            <Link className="button secondary" href={signInHref(`${path}?intent=save`)}><Bookmark aria-hidden="true" size={16} /> Save job</Link>
            <CopyPublicLink path={path} />
          </div>}
      </header>
      <div className="guest-detail-columns">
        <section className="guest-card guest-detail-body">
          <h2>About the role</h2><p className="body-copy">{job.description}</p>
          {job.requiredSkills.length > 0 && <div><h2>Required skills</h2>
            <div className="guest-tags">{job.requiredSkills.map((skill) => <span key={skill}>{skill}</span>)}</div></div>}
          {member && !closed && <MemberJobOptions key={job.id} id={job.id} companyId={job.companyId} canManage={job.canManage} />}
        </section>
        {(showSkillMatch || showTimeline) && <aside className="job-detail-aside">
          {showSkillMatch && <SkillMatch jobId={job.id} />}
          {showTimeline && <section className="guest-card guest-detail-body guest-details-aside">
            <h2><CalendarDays aria-hidden="true" size={19} /> Hiring timeline</h2>
            <p>Expected response by {day(job.responseDate ?? undefined)}.</p>
          </section>}
        </aside>}
      </div>
      {!!memberListing?.teamProjects?.length && <section className="similar-jobs" aria-labelledby="job-team-projects">
        <h2 id="job-team-projects">Verified work from this team</h2>
        <div className="company-life-grid">{memberListing.teamProjects.map((project) => <TeamProjectCard key={project.id} project={{ ...project, jobId:null }} />)}</div>
      </section>}
      {!memberListing?.hiddenByModeration && <SimilarJobs jobs={job.similarJobs} from={from} member={member} back={allJobs} />}
    </div>
  </PublicFrame>;
}
