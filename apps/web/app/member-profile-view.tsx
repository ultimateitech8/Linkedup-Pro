'use client';

import { ArrowLeft, MessageCircle } from 'lucide-react';
import { useApiResource } from './api-resource';
import { Avatar, Empty, PersonAction, ProjectItem } from './components';
import { type Action, type Dashboard, type Person, type Project } from './data';
import { ProfileCertificates } from './learning-view';
import { ReportAction } from './platform-report';
import { ProfileIntro } from './profile-intro';
import { ProfileRecords, useProfileDetails } from './profile-records';
import { ProfileService } from './services-view';

export function MemberProfileView({ memberId, dashboard, action, message }: {
  memberId: string; dashboard: Dashboard; action: Action; message: (id: string) => void;
}) {
  const dashboardPerson = dashboard.people.find((item) => item.id === memberId);
  const revision = dashboard.notifications[0]?.id;
  const { snapshot: loadedPerson, refresh: refreshPerson } = useApiResource<Person>(
    dashboardPerson ? null : `profiles/${encodeURIComponent(memberId)}`,revision);
  const { snapshot: projects } = useApiResource<Project[]>(`profiles/${encodeURIComponent(memberId)}/projects`,revision);
  const detailsResource = useProfileDetails(memberId,revision);
  const details = detailsResource.snapshot && 'data' in detailsResource.snapshot ? detailsResource.snapshot.data : undefined;
  const person = dashboardPerson ?? (loadedPerson && 'data' in loadedPerson ? loadedPerson.data : undefined);

  if (!person && !loadedPerson) return <p className="muted member-profile-loading" role="status">Loading member profile…</p>;
  if (!person) return <Empty title="Profile unavailable">
    {loadedPerson && 'error' in loadedPerson ? loadedPerson.error : 'This member profile could not be loaded.'}
  </Empty>;

  const profileAction: Action = async (...args) => {
    const ok = await action(...args);
    if (ok && !dashboardPerson) refreshPerson();
    return ok;
  };
  const publicProjects = projects && 'data' in projects ? projects.data : [];

  return <div className="member-profile-page">
    <div className="member-profile-page-heading">
      <button type="button" className="button secondary compact" onClick={() => window.history.back()}><ArrowLeft size={17} /> Back</button>
      <div><h1>Member profile</h1><p>Professional details, work and recommendations.</p></div>
    </div>
    <section className="card profile-full member-profile-hero">
      <div className="profile-pattern"><span /><span /><span /></div>
      <div className="profile-full-info">
        <div className="avatar-border"><Avatar person={person} size={88} /></div>
        <div className="member-profile-actions">
          <PersonAction person={person} action={profileAction} />
          <button type="button" className="button primary compact" onClick={() => message(person.id)}><MessageCircle size={17} />
            {person.connection === 'connected' ? 'Message' : 'InMail'}
          </button>
        </div>
        <h2>{person.name}</h2>
        <ProfileIntro headline={person.headline} location={person.location} details={details} />
      </div>
    </section>
    {person.about && <section className="card content-card"><h2>About</h2><p className="body-copy">{person.about}</p></section>}
    <ProfileRecords id={person.id} viewer={dashboard.me.id} action={profileAction} resource={detailsResource} hideCareerStatus
      connected={person.connection === 'connected'} />
    {(publicProjects.length > 0 || (projects && 'error' in projects)) && <section id="member-projects" className="card content-card">
      <h2>Projects</h2>
      {publicProjects.map((project) => <ProjectItem key={project.id} project={project} />)}
      {projects && 'error' in projects && <p className="muted">Projects couldn’t be loaded.</p>}
    </section>}
    <ProfileCertificates profileId={person.id} />
    <ProfileService memberId={person.id} />
    <section className="card content-card member-profile-report"><ReportAction label="Report member"
      path={`reports/member/${encodeURIComponent(person.id)}`} nested /></section>
  </div>;
}
