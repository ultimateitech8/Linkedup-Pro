import Link from 'next/link';
import { MapPin } from 'lucide-react';
import { profileStatus, type ProfileDetails } from './profile-records-data';

export function ProfileIntro({ headline, location, details }: {
  headline: string; location: string; details?: ProfileDetails;
}) {
  const intro = details?.intro;
  const careerStatus = details?.careerStatus;
  return <div className="profile-intro">
    <p className="profile-intro-role">{intro?.role || headline || 'Linkedup Pro member'}</p>
    {(intro?.organization || location || careerStatus) && <div className="profile-intro-meta">
      {intro?.organization && (intro.companyId ? <Link className="profile-intro-organization" href={`/companies/${intro.companyId}`}>
        {intro.organization}</Link> : <span className="profile-intro-organization">{intro.organization}</span>)}
      {intro?.organization && location && <span aria-hidden="true">·</span>}
      {location && <span className="profile-intro-location"><MapPin size={14} aria-hidden="true" />{location}</span>}
      {careerStatus && <span className="status green">{profileStatus[careerStatus]}</span>}
    </div>}
  </div>;
}
