'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { BadgeCheck, ExternalLink, FolderOpen, GraduationCap, ImagePlus, Link2, Star } from 'lucide-react';
import type { Action, Project } from './data';
import { caseStudyHref } from './learning-data';
import type { ProfileEntry } from './profile-records-data';

export function ProfileWorkCard({ project, entry, action }: { project?: Project; entry?: ProfileEntry; action?: Action }) {
  const [version,setVersion] = useState(0);
  const [failedVersion,setFailedVersion] = useState<number>();
  const [busy,setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const item = project ?? entry;
  if (!item) return null;
  const url = /^https?:\/\//i.test(item.url ?? '') ? item.url : undefined;
  const Icon = project ? FolderOpen : Link2;
  const cover = project?.hasCover && failedVersion !== version ? `/api/projects/${project.id}/cover?v=${version}` : undefined;
  const contribution = project?.contribution ?? entry?.description;

  async function changeCover(file?: File) {
    if (!project || !action || busy) return;
    const data = new FormData();
    if (file) data.set('image',file);
    setBusy(true);
    try {
      if (await action(`projects/${project.id}/cover`,file ? data : undefined,
        file ? 'Project cover saved' : 'Project cover removed',file ? 'PATCH' : 'DELETE')) setVersion((current) => current + 1);
    } finally { setBusy(false); }
  }

  return <article className="profile-work-card">
    <div className="profile-work-cover" aria-hidden="true">
      {cover ? <img src={cover} alt="" loading="lazy" onError={() => setFailedVersion(version)} /> : <Icon size={29} strokeWidth={1.6} />}
    </div>
    <div className="profile-work-copy">
      <h3>{item.title}</h3>
      {contribution && <p>{contribution}</p>}
      {(url || project?.verifiedAt || project?.learningCourseId || (action && project && (project.verifierId || !project.isPublic))) && <div className="project-tags">
        {project?.verifiedAt && <span className="status green"><BadgeCheck size={15} aria-hidden="true" />
          Confirmed{project.verifier ? ` by ${project.verifier}` : ''}</span>}
        {project?.learningCourseId && <Link className="status violet" href={caseStudyHref(project.id)}>
          <GraduationCap size={15} aria-hidden="true" /> Instructor-reviewed{project.learningReviewer ? ` by ${project.learningReviewer}` : ''}</Link>}
        {action && project?.isPublic === false && <span className="status">Private</span>}
        {action && project?.verifierId && !project.verifiedAt && <span className="status violet">Verification requested</span>}
        {url && <a className="text-link" href={url} target="_blank" rel="noopener noreferrer">View work <ExternalLink size={13} aria-hidden="true" /></a>}
      </div>}
      {!!project?.learningSkills?.length && <ul className="skill-list learning-evidence-skills" aria-label="Reviewed skills">
        {project.learningSkills.map((skill) => <li className="status violet" key={skill}>{skill}</li>)}</ul>}
      {action && project && <div className="profile-work-controls">
        <input hidden type="file" ref={input} accept="image/jpeg,image/png,image/webp" onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void changeCover(file);
        }} />
        <button type="button" className="text-link" disabled={busy} onClick={() => input.current?.click()}><ImagePlus size={14} aria-hidden="true" />
          {project.hasCover ? 'Change cover' : 'Add cover'}<span className="sr-only"> for {project.title}</span></button>
        {project.hasCover && <button type="button" className="text-link" disabled={busy} onClick={() => void changeCover()}>
          Remove cover<span className="sr-only"> for {project.title}</span></button>}
      </div>}
    </div>
  </article>;
}

export function MemberFeaturedWork({ projects, entries, skill, clearSkill }: {
  projects: Project[]; entries: ProfileEntry[]; skill?: string; clearSkill: () => void;
}) {
  const [expanded,setExpanded] = useState(false);
  const cards = [
    ...projects.map((project) => <ProfileWorkCard key={`project-${project.id}`} project={project} />),
    ...entries.map((entry) => <ProfileWorkCard key={`link-${entry.id}`} entry={entry} />)
  ];
  if (!cards.length) return null;
  return <section className="card content-card member-featured" aria-labelledby="member-featured-heading">
    <h2 id="member-featured-heading"><Star size={20} aria-hidden="true" /> Featured work</h2>
    {skill && <div className="project-tags"><span className="status violet">{skill}</span>
      <button className="text-link" type="button" onClick={clearSkill}>Show all skills</button></div>}
    <div className="profile-project-grid" id="member-featured-cards">{expanded ? cards : cards.slice(0,2)}</div>
    {cards.length > 2 && <button type="button" className="text-link" aria-expanded={expanded} aria-controls="member-featured-cards"
      onClick={() => setExpanded((current) => !current)}>{expanded ? 'Show less' : `Show all ${cards.length} items`}</button>}
  </section>;
}
