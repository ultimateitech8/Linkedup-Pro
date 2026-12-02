import Link from 'next/link';
import { publicAccess } from './public-api';
import { PublicFrame } from './public-directory';

export default async function NotFoundPage() {
  const access = await publicAccess();
  return <PublicFrame access={access} section="Jobs"><div className="guest-width guest-results">
    <section className="guest-card guest-empty"><h1>This page is unavailable</h1>
      <p>The listing may have closed or the page may have been unpublished.</p>
      <Link className="button primary" href="/jobs">Browse jobs</Link>
    </section>
  </div></PublicFrame>;
}
