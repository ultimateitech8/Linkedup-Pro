'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { BriefcaseBusiness, Check, Copy, Ellipsis, ExternalLink, Flag, Handshake, Mail,
  MapPin, MessageCircle, Star, UserRoundPlus, UsersRound } from 'lucide-react';
import { sendAnalyticsEvent } from './analytics-events';
import { useApiResource } from './api-resource';
import { Avatar, Dialog, Empty } from './components';
import { day, type Action, type Dashboard, type Person, type Project } from './data';
import { ProfileCertificates } from './learning-view';
import { ConnectionDialog } from './network-view';
import { ReportForm } from './platform-report';
import { ProfileRecords, useProfileDetails } from './profile-records';
import { profilePicture, profileStatus, type ProfileDetails } from './profile-records-data';
import { MemberFeaturedWork } from './profile-work';
import { ProfileService } from './services-view';

type Member = Person & { openToCollaborate: boolean };
type Contact = Pick<Person,'id' | 'name' | 'image'> & { total: number };
type Activity = { id: number; body: string; createdAt: string };
const profilePath = (id: string) => '/members/' + encodeURIComponent(id);
const mutualPath = (id: string) => 'network/people/' + encodeURIComponent(id) + '/mutual';

function MemberActions({ person, details, hasMutuals, action, message, changed }: {
  person: Member; details?: ProfileDetails; hasMutuals: boolean; action: Action; message: (id: string) => void; changed: () => void;
}) {
  const id = encodeURIComponent(person.id);
  const menu = useRef<HTMLDetailsElement>(null);
  const [dialog,setDialog] = useState<'invite' | 'intro' | 'report' | 'share'>();
  const [busy,setBusy] = useState(false);
  const [reported,setReported] = useState(false);
  const [copied,setCopied] = useState(false);
  const [shareUrl,setShareUrl] = useState('');

  useEffect(() => {
    function dismiss(event: PointerEvent) {
      if (menu.current?.open && event.target instanceof Node && !menu.current.contains(event.target)) menu.current.open = false;
    }
    document.addEventListener('pointerdown',dismiss);
    return () => document.removeEventListener('pointerdown',dismiss);
  }, []);

  function closeMenu() {
    if (menu.current?.open) {
      menu.current.open = false;
      menu.current.querySelector('summary')?.focus();
    }
  }

  function openDialog(next: typeof dialog) {
    closeMenu();
    setDialog(next);
  }

  async function mutate(path: string, body: object, success: string) {
    if (busy) return;
    setBusy(true);
    try { await action(path,body,success); }
    finally { setBusy(false); }
  }

  async function copy() {
    closeMenu();
    const path = details?.publicProfile ? '/people/' + encodeURIComponent(details.publicSlug ?? person.id) : profilePath(person.id);
    const url = new URL(path,window.location.origin).href;
    try { await navigator.clipboard.writeText(url); setCopied(true); }
    catch { setShareUrl(url); setDialog('share'); }
  }

  return <div className="member-profile-actions">
    {person.connection === 'connected' ? <button type="button" className="button primary" onClick={() => message(person.id)}>
      <MessageCircle size={18} aria-hidden="true" /> Message</button> :
      person.connection === 'sent' ? <span className="button secondary member-profile-pending">Pending</span> :
      <button type="button" className="button primary" disabled={busy} onClick={() => person.connection === 'received'
        ? void mutate('connections/' + id,{ action: 'accept' },'Connection accepted')
        : openDialog('invite')}><UserRoundPlus size={18} aria-hidden="true" />
        {person.connection === 'received' ? 'Accept request' : 'Connect'}</button>}
    <details ref={menu} className="post-menu" onKeyDown={(event) => {
      if (event.key === 'Escape' && menu.current?.open) { event.preventDefault(); closeMenu(); }
    }}>
      <summary className="button secondary member-profile-menu" aria-label="More profile actions"><Ellipsis size={19} aria-hidden="true" /></summary>
      <div className="menu-panel">
        <button type="button" disabled={busy} onClick={() => {
          closeMenu();
          void mutate('members/' + id + '/follow',{ active: !person.following },person.following ? 'Member unfollowed' : 'Member followed');
        }}>{person.following ? <Check size={16} /> : <UserRoundPlus size={16} />}{person.following ? 'Unfollow' : 'Follow'}</button>
        {person.connection !== 'connected' && <button type="button" onClick={() => { closeMenu(); message(person.id); }}>
          <MessageCircle size={16} /> Send InMail</button>}
        {person.connection === 'sent' && <button type="button" disabled={busy} onClick={() => {
          closeMenu(); void mutate('connections/' + id,{ action: 'withdraw' },'Request withdrawn');
        }}>Withdraw request</button>}
        {hasMutuals && person.connection === 'none' && <button type="button" onClick={() => openDialog('intro')}>
          <UsersRound size={16} /> Request introduction</button>}
        <button type="button" onClick={() => void copy()}><Copy size={16} /> Copy profile link</button>
        <button type="button" onClick={() => openDialog('report')}><Flag size={16} /> Report member</button>
      </div>
    </details>
    <span className="sr-only" role="status">{copied ? 'Profile link copied.' : ''}</span>
    {(dialog === 'invite' || dialog === 'intro') && <ConnectionDialog modal={{ kind: dialog,member: person }}
      changed={changed} close={() => setDialog(undefined)} />}
    {dialog === 'report' && (reported ? <Dialog title="Report member" close={() => setDialog(undefined)}><p>Report submitted.</p></Dialog> :
      <ReportForm label="Report member" path={'reports/member/' + id} close={() => setDialog(undefined)} done={() => setReported(true)} />)}
    {dialog === 'share' && <Dialog title="Copy profile link" close={() => setDialog(undefined)}>
      <div className="field-form"><label>Profile link<input readOnly value={shareUrl} onFocus={(event) => event.target.select()} /></label></div>
    </Dialog>}
  </div>;
}

function MutualList({ id, firstPage, close }: { id: string; firstPage: Contact[]; close: () => void }) {
  const [offset,setOffset] = useState(0);
  const page = useApiResource<Contact[]>(offset ? mutualPath(id) + '?offset=' + offset : null);
  const contacts = offset ? page.snapshot && 'data' in page.snapshot ? page.snapshot.data : undefined : firstPage;
  return <Dialog title="Mutual connections" close={close}>
    {!contacts && !page.snapshot && <p className="muted" role="status">Loading mutual connections…</p>}
    {page.snapshot && 'error' in page.snapshot && <button type="button" className="text-link" onClick={page.refresh}>Try again</button>}
    {contacts && <ul className="member-mutual-list">{contacts.map((contact) => <li key={contact.id}>
      <Link href={profilePath(contact.id)} onClick={close}><Avatar person={contact} size={38} /> {contact.name}</Link>
    </li>)}</ul>}
    {(offset > 0 || (contacts && contacts.length < firstPage[0].total)) && <div className="dialog-footer">
      <button type="button" className="button secondary compact" disabled={!offset} onClick={() => setOffset((current) => Math.max(0,current - firstPage.length))}>Previous</button>
      <button type="button" className="button secondary compact" disabled={!contacts || offset + contacts.length >= firstPage[0].total}
        onClick={() => setOffset((current) => current + firstPage.length)}>Next</button>
    </div>}
  </Dialog>;
}

function MemberAbout({ about }: { about: string }) {
  const [expanded,setExpanded] = useState(false);
  const long = about.length > 330;
  const end = about.lastIndexOf(' ',330);
  return <section className="card content-card member-about" aria-labelledby="member-about-heading">
    <h2 id="member-about-heading">About</h2>
    <p className="body-copy" id="member-about-copy">{long && !expanded ? about.slice(0,end > 250 ? end : 330) + '…' : about}</p>
    {long && <button type="button" className="text-link" aria-expanded={expanded} aria-controls="member-about-copy"
      onClick={() => setExpanded((current) => !current)}>{expanded ? 'See less' : 'See more'}</button>}
  </section>;
}

export function MemberProfileView({ memberId, dashboard, action, message, reload }: {
  memberId: string; dashboard: Dashboard; action: Action; message: (id: string) => void; reload: () => Promise<unknown>;
}) {
  const ownPreview = memberId === dashboard.me.id;
  const id = encodeURIComponent(memberId);
  const [mutualOpen,setMutualOpen] = useState(false);
  const [featuredSkill,setFeaturedSkill] = useState<{ member: string; skill: string }>();
  const revision = dashboard.notifications[0]?.id;
  const memberResource = useApiResource<Member>('profiles/' + id,revision);
  const { snapshot } = memberResource;
  const person = snapshot && 'data' in snapshot ? snapshot.data : undefined;
  const { snapshot: projects } = useApiResource<Project[]>(person ? 'profiles/' + id + '/projects' : null,revision);
  const { snapshot: recent, refresh: refreshActivity } = useApiResource<Activity[]>(person ? 'profiles/' + id + '/activity' : null);
  const mutualResource = useApiResource<Contact[]>(person && !ownPreview ? mutualPath(memberId) : null,revision);
  const detailsResource = useProfileDetails(person ? memberId : null,revision);
  const details = detailsResource.snapshot && 'data' in detailsResource.snapshot ? detailsResource.snapshot.data : undefined;
  const mutuals = mutualResource.snapshot && 'data' in mutualResource.snapshot ? mutualResource.snapshot.data : [];
  const contact = details?.contactVisible ? details : undefined;
  const topSkills = details?.skills.slice(0,3) ?? [];
  const work = projects && 'data' in projects ? projects.data : [];
  const selectedSkill = featuredSkill?.member === memberId ? featuredSkill.skill : undefined;
  const matchesSkill = (project: Project, skill: string) =>
    project.learningSkills?.some((value) => value.toLowerCase() === skill.toLowerCase());
  const matchingWork = selectedSkill ? work.filter((project) => matchesSkill(project,selectedSkill)) : [];
  const activeSkill = matchingWork.length ? selectedSkill : undefined;
  const evidenceForSkill = (skill:string) => work.some((project) => matchesSkill(project,skill))
    ? () => setFeaturedSkill({ member:memberId,skill }) : undefined;
  const activity = recent && 'data' in recent ? recent.data : [];
  const trackedId = person && !ownPreview ? person.id : null;

  useEffect(() => {
    if (trackedId) sendAnalyticsEvent('profile',{ id: trackedId });
  },[trackedId]);

  if (!snapshot) return <p className="muted member-profile-loading" role="status">Loading member profile…</p>;
  if (!person) return <Empty title="Profile unavailable">{'error' in snapshot ? snapshot.error : undefined}</Empty>;

  function refreshRelationship() {
    memberResource.refresh();
    mutualResource.refresh();
    refreshActivity();
  }

  const profileAction: Action = async (...args) => {
    const ok = await action(...args);
    if (ok) refreshRelationship();
    return ok;
  };

  return <div className="member-profile-page">
    <div className="member-profile-main">
      {ownPreview && <div className="member-preview-strip"><strong>Preview as member</strong><Link className="text-link" href="/profile">Back to my profile</Link></div>}
      <section className="card profile-page-hero member-profile-hero" aria-labelledby="member-name">
        <div className="profile-pattern" aria-hidden="true">
          <span /><span /><span />
          {details?.hasBanner && <img className="member-profile-banner" src={profilePicture(person.id,'banner')} alt=""
            onError={(event) => { event.currentTarget.hidden = true; }} />}
        </div>
        <div className="member-profile-identity">
          <div className="avatar-border"><Avatar person={person} size={112} /></div>
          <div className="member-profile-intro">
            <div className="member-profile-name"><h1 id="member-name">{person.name}</h1>
              {person.openToCollaborate && <span className="status green"><Handshake size={14} aria-hidden="true" /> Open to collaborate</span>}
              {details?.careerStatus && <span className="status green">{profileStatus[details.careerStatus]}</span>}
            </div>
            <p className="member-profile-role">{details?.intro.position || person.headline || 'Linkedup Pro member'}
              {details?.intro.organization && <> at {details.intro.companyId
                ? <Link href={'/companies/' + details.intro.companyId}>{details.intro.organization}</Link> : details.intro.organization}</>}
            </p>
            {details?.intro.role && details.intro.role !== details.intro.position &&
              <p className="member-profile-headline">{details.intro.role}</p>}
            {person.location && <p className="member-profile-location"><MapPin size={16} aria-hidden="true" />{person.location}</p>}
          </div>
          {!ownPreview && <MemberActions person={person} details={details} action={profileAction} message={message}
            hasMutuals={Boolean(mutuals.length)} changed={() => { refreshRelationship(); void reload().catch(() => {}); }} />}
        </div>
      </section>
      {person.about && <MemberAbout about={person.about} />}
      <MemberFeaturedWork key={activeSkill ?? 'all'} projects={activeSkill ? matchingWork : work}
        entries={activeSkill ? [] : details?.entries.filter((entry) => entry.kind === 'featured') ?? []}
        skill={activeSkill} clearSkill={() => setFeaturedSkill(undefined)} />
      {projects && 'error' in projects && <p className="muted" role="status">Featured projects couldn’t be loaded.</p>}
      <ProfileRecords id={person.id} viewer={ownPreview ? '' : dashboard.me.id} action={profileAction} resource={detailsResource}
        hideContact hideCareerStatus visitorPage connected={!ownPreview && person.connection === 'connected'}
        evidenceForSkill={evidenceForSkill} />
      {activity.length > 0 && <section className="card content-card profile-entry-section" aria-labelledby="member-activity">
        <h2 id="member-activity">Recent activity</h2>
        <ul className="profile-entry-list">{activity.map((post) => <li key={post.id}>
          <Link className="member-activity-link" href={'/feed?post=' + post.id}><span>{post.body || 'Shared a post'}</span>
            <small>{day(post.createdAt)}</small></Link>
        </li>)}</ul>
      </section>}
      <ProfileCertificates profileId={person.id} />
      <ProfileService memberId={person.id} />
    </div>
    {(mutuals.length > 0 || contact?.website || contact?.contactEmail || topSkills.length > 0) &&
      <aside className="member-profile-sidebar" aria-label="Profile highlights">
        {mutuals.length > 0 && <section className="card profile-side-card">
          <h2><UsersRound size={20} aria-hidden="true" /> Mutual connections</h2>
          <div className="member-mutual-avatars" aria-hidden="true">{mutuals.slice(0,3).map((item) => <Avatar key={item.id} person={item} size={42} />)}</div>
          <p>{mutuals[0].name}{mutuals[0].total > 1 && ` and ${mutuals[0].total - 1} ${mutuals[0].total === 2 ? 'other' : 'others'}`}</p>
          <button className="text-link" type="button" onClick={() => setMutualOpen(true)}>View mutual connections</button>
        </section>}
        {(contact?.website || contact?.contactEmail) && <section className="card profile-side-card">
          <h2><BriefcaseBusiness size={20} aria-hidden="true" /> Contact info</h2>
          <div className="profile-contact-list">
            {contact.website && <a href={contact.website} target="_blank" rel="noopener noreferrer"><ExternalLink size={16} aria-hidden="true" /> Portfolio website</a>}
            {contact.contactEmail && <a href={'mailto:' + contact.contactEmail}><Mail size={16} aria-hidden="true" /><span>{contact.contactEmail}</span></a>}
          </div>
        </section>}
        {topSkills.length > 0 && <section className="card profile-side-card">
          <h2><Star size={20} aria-hidden="true" /> Top skills</h2>
          <ul className="member-top-skills">{topSkills.map(({ skill }) => {
            const showEvidence = evidenceForSkill(skill);
            return <li key={skill}><a href={showEvidence ? '#member-featured-heading' : '#member-skills'}
              onClick={showEvidence}>{skill}</a></li>;
          })}</ul>
        </section>}
      </aside>}
    {mutualOpen && mutuals.length > 0 && <MutualList id={memberId} firstPage={mutuals} close={() => setMutualOpen(false)} />}
  </div>;
}
