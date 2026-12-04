'use client';

import Link from 'next/link';
import { Code2 } from 'lucide-react';
import { useApiResource } from './api-resource';
import { caseStudyHref,courseHref,pathHref,projectHref,type LearningPath } from './learning-data';

export function JobLearning({ id }: { id:number }) {
  type Match = { title:string; premiumOnly:boolean; matchingSkills:string[] };
  const { snapshot,refresh } = useApiResource<{
    skills:{ name:string; listed:boolean; evidence:{ title:string; courseId:number; projectId:number | null } | null }[];
    courses:(Match & { id:number })[]; paths:LearningPath[]; projects:(Match & { courseId:number })[];
  }>(`learning/jobs/${id}`);
  if (snapshot && 'error' in snapshot) return <section className="guest-card guest-detail-body learning-section">
    <p role="alert">{snapshot.error}</p><button className="text-link" onClick={refresh}>Retry skill comparison</button>
  </section>;
  if (!snapshot || !snapshot.data.skills.length) return null;
  const { skills,courses,projects,paths } = snapshot.data;
  return <section className="guest-card guest-detail-body learning-section">
    <h2><Code2 size={19} /> Your skills for this role</h2>
    <ul className="learning-inline-list">{skills.map(({name,listed,evidence}) => <li key={name}>
      <div><strong>{name}</strong>{evidence && <p><Link className="text-link"
        href={evidence.projectId ? caseStudyHref(evidence.projectId) : projectHref(evidence.courseId)}>{evidence.title}</Link></p>}</div>
      <div className="project-tags">
        {listed && <span className="status">On your profile</span>}
        {evidence && <span className="status green">Instructor-reviewed project</span>}
        {!listed && !evidence && <span className="status violet">Skill to build</span>}
      </div>
    </li>)}</ul>
    {(courses.length>0 || projects.length>0 || paths.length>0) && <><h3>Build skills for this role</h3>
      <ul className="learning-inline-list">
        {projects.map((project) => <li key={'project-'+project.courseId}><div>
          <Link className="text-link" href={projectHref(project.courseId)}>{project.title}</Link>
          <p className="learning-meta">Practice {project.matchingSkills.join(', ')}</p></div>
          <span className="status">{project.premiumOnly ? 'Premium project' : 'Practice project'}</span></li>)}
        {courses.map((course) => <li key={'course-'+course.id}><div><Link className="text-link" href={courseHref(course.id)}>{course.title}</Link>
          <p className="learning-meta">Covers {course.matchingSkills.join(', ')}</p></div>
          <span className="status">{course.premiumOnly ? 'Premium course' : 'Course'}</span></li>)}
        {paths.map((path) => <li key={'path-'+path.id}><Link className="text-link" href={pathHref(path.id)}>{path.title}</Link>
          <span className="status">Learning path</span></li>)}
      </ul></>}
  </section>;
}
