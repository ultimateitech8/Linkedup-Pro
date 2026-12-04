import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { BadgeCheck,ExternalLink } from 'lucide-react';
import { caseStudyHref,courseHref,issueDate } from '../../../learning-data';
import { loadLearningCaseStudy,publicAccess } from '../../../public-api';
import { PublicEmpty,PublicFrame } from '../../../public-directory';
import { positiveRouteId } from '../../../workspace-routes';

export const metadata:Metadata = { title:'Reviewed case study | Linkedup Pro',robots:{ index:false } };

export default async function CaseStudyPage({ params }: { params:Promise<{ id:string }> }) {
  const { id } = await params;
  if (!positiveRouteId(id)) notFound();
  const access = await publicAccess();
  const member = Boolean(access.memberId && access.onboardingStatus!=='pending');
  const study = await loadLearningCaseStudy(id,member).catch(() => undefined);
  if (study===null) notFound();
  return <PublicFrame access={access} returnTo={caseStudyHref(Number(id))}>
    <div className="guest-width guest-detail learning-case-page">
      {study ? <>
        <header className="guest-card guest-detail-hero learning-section">
          <span className="status green"><BadgeCheck size={17} /> Instructor-reviewed{study.reviewer ? ' by '+study.reviewer : ''}</span>
          <h1>{study.title}</h1>
          <p>{member ? <Link className="text-link" href={'/members/'+encodeURIComponent(study.learnerId)}>{study.learner}</Link> : study.learner}
            {' · '}{issueDate(study.approvedAt)}</p>
          <p className="learning-meta">{member ? <Link className="text-link" href={courseHref(study.courseId)}>{study.courseTitle}</Link> : study.courseTitle}</p>
          <a className="button primary" href={study.url} target="_blank" rel="noreferrer">Open project <ExternalLink size={16} /></a>
        </header>
        <section className="guest-card guest-detail-body learning-section"><h2>Contribution</h2>
          <p className="learning-notes">{study.contribution}</p>
          {study.caseStudy && <dl className="learning-case-notes">
            {([['Challenge',study.caseStudy.challenge],['Approach',study.caseStudy.approach],['Outcome',study.caseStudy.outcome]]).map(([label,body]) =>
              <div key={label}><dt>{label}</dt><dd>{body}</dd></div>)}
          </dl>}
        </section>
        <section className="guest-card guest-detail-body learning-section"><h2>Review criteria met</h2>
          <ul className="learning-criteria">{study.criteria.map((value,index) => <li key={index}>{value}</li>)}</ul>
          {study.skills.length>0 && <ul className="skill-list learning-evidence-skills" aria-label="Reviewed skills">
            {study.skills.map((skill) => <li className="status violet" key={skill}>{skill}</li>)}</ul>}
        </section>
      </> : <PublicEmpty title="Case study temporarily unavailable">Try opening the link again in a moment.</PublicEmpty>}
    </div>
  </PublicFrame>;
}
