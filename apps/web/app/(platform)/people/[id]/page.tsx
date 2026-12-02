import type { Metadata } from 'next';
import { requireWorkspace, workspaceDestination } from '../../../workspace-access';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { BadgeCheck, MapPin } from 'lucide-react';
import { Avatar } from '../../../components';
import { loadPublic, publicAccess } from '../../../public-api';
import { CopyPublicLink } from '../../../public-actions';
import { signInHref, type SearchParams } from '../../../public-data';
import { PublicEmpty, PublicFrame } from '../../../public-directory';
import { EntryList, ProfilePublications, RecommendationList } from '../../../profile-entry-list';
import { profilePicture, profileStatus, type ProfileArticle, type ProfileDetails, type ProfileEntry, type ProfileSkill, type Recommendation } from '../../../profile-records-data';

type PublicProfile = {
  id: string; name: string; headline: string; image: string | null; location: string | null;
  about: string | null; skills: string[] | null; connected: boolean;
  publicSlug: string | null; hasBanner: boolean; website: string | null; contactEmail: string | null;
  careerStatus: ProfileDetails['careerStatus'] | null; entries: ProfileEntry[]; endorsements: ProfileSkill[]; recommendations: Recommendation[];
  articles: ProfileArticle[];
  projects: { id: number; title: string; contribution: string; url: string | null }[];
};
type Props = { params: Promise<{ id: string }>; searchParams: Promise<SearchParams> };

const publicProfile = cache(async (id: string) => {
  if (!/^[\w-]{1,128}$/.test(id)) return null;
  try { return await loadPublic<PublicProfile>(`profiles/${id}`, true); }
  catch { return undefined; }
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const profile = await publicProfile((await params).id);
  return profile ? { title: `${profile.name} | Linkedup Pro`, description: profile.headline,
    alternates: { canonical: `/people/${profile.publicSlug ?? profile.id}` } } : { title: 'Public profile | Linkedup Pro', robots: { index: false } };
}

export default async function PublicProfilePage({ params, searchParams }: Props) {
  const [{ id }, query, access] = await Promise.all([params, searchParams, publicAccess()]);
  if (access.memberId) await requireWorkspace(workspaceDestination(`/people/${id}`, query));
  const profile = await publicProfile(id);
  if (profile === null) notFound();
  if (!profile) return <PublicFrame access={access}><div className="guest-width guest-results">
    <PublicEmpty title="Profile temporarily unavailable">Try reloading this page in a moment.</PublicEmpty>
  </div></PublicFrame>;

  const path = `/people/${profile.publicSlug ?? profile.id}`;
  const own = profile.id === access.memberId;
  const translations = profile.entries.filter((entry) => entry.kind === 'translation');
  const variant = translations.find((entry) => String(entry.id) === query.language);
  const headline = variant?.organization || profile.headline;
  const about = variant?.description || profile.about;
  return <PublicFrame access={access} section={own ? 'Profile' : undefined} returnTo={path}>
    <div className="guest-width guest-detail">
      {profile.hasBanner && <img className="guest-card guest-company-banner" alt="" src={profilePicture(profile.id, 'banner', true)} />}
      <section className="guest-card guest-detail-hero">
        <div className="guest-listing-top">
          <Avatar size={70} person={{ name: profile.name, image: profile.image }} />
          <div><h1>{profile.name}</h1>{headline && <p className="guest-detail-company">{headline}</p>}
            {profile.careerStatus && <span className="status green">{profileStatus[profile.careerStatus]}</span>}</div>
        </div>
        {profile.location && <p className="guest-card-location"><MapPin size={17} aria-hidden="true" />{profile.location}</p>}
        <div className="guest-actions">
          {own ? <Link className="button primary" href="/settings">Edit visibility</Link> :
            profile.connected ? <Link className="button primary" href={`/messages?person=${profile.id}`}>Message</Link> :
            access.memberId ? <Link className="button primary" href={`/network?person=${profile.id}`}>View in my network</Link> :
            <Link className="button primary" href={signInHref(`${path}?intent=message`)}>Sign in to message</Link>}
          <CopyPublicLink path={path} />
        </div>
        {query.intent === 'message' && access.memberId && !own && !profile.connected &&
          <p className="guest-action-note">Connect with this member to start a conversation.</p>}
        {translations.length > 0 && <nav className="button-row" aria-label="Profile language"><Link className="text-link" href={path}>Original</Link>
          {translations.map((entry) => <Link className="text-link" key={entry.id} href={`${path}?language=${entry.id}`}>{entry.title}</Link>)}</nav>}
      </section>
      {about && <section className="guest-card guest-detail-body"><h2>About</h2><p className="body-copy">{about}</p></section>}
      {(profile.website || profile.contactEmail) && <section className="guest-card guest-detail-body">
        <h2>Contact</h2>
        {profile.contactEmail && <a className="text-link" href={`mailto:${profile.contactEmail}`}>{profile.contactEmail}</a>}
        {profile.website && <a className="text-link" href={profile.website} target="_blank" rel="noopener noreferrer">Visit website</a>}
      </section>}
      {Boolean(profile.skills?.length) && <section className="guest-card guest-detail-body"><h2>Skills</h2>
        <div className="guest-tags">{profile.endorsements.map(({ skill,count }, index) =>
          <span key={skill + index}>{skill}{count > 0 && ` · ${count} ${count === 1 ? 'endorsement' : 'endorsements'}`}</span>)}</div>
      </section>}
      <EntryList entries={profile.entries} />
      <ProfilePublications entries={profile.articles} guest />
      {profile.recommendations.length > 0 && <section className="guest-card guest-detail-body">
        <h2>Recommendations</h2><RecommendationList entries={profile.recommendations} />
      </section>}
      {profile.projects.length > 0 && <section aria-labelledby="public-projects">
        <div className="guest-section-heading"><h2 id="public-projects">Confirmed projects</h2></div>
        <div className="guest-card-grid">{profile.projects.map((project) => <article className="guest-card guest-detail-body" key={project.id}>
          <div className="guest-project-title"><BadgeCheck aria-hidden="true" size={20} /><h3>{project.title}</h3></div>
          <p className="body-copy">{project.contribution}</p>
          {project.url && /^https?:\/\//i.test(project.url) &&
            <a className="text-link" href={project.url} target="_blank" rel="noopener noreferrer">View project</a>}
        </article>)}</div>
      </section>}
    </div>
  </PublicFrame>;
}
