'use client';

import { useState, type FormEvent } from 'react';
import type { Action, Me } from './data';
import { CopyPublicLink } from './public-actions';

const sectionOptions = [
  { value: 'photo', label: 'Profile photo' },
  { value: 'banner', label: 'Profile banner' },
  { value: 'location', label: 'Location' },
  { value: 'about', label: 'About' },
  { value: 'skills', label: 'Skills' },
  { value: 'projects', label: 'Confirmed projects shown on my profile' },
  { value: 'career', label: 'Career history and education' },
  { value: 'highlights', label: 'Credentials, volunteering, awards, languages, and featured work' },
  { value: 'status', label: 'Career status' },
  { value: 'contact', label: 'Contact email and website' },
  { value: 'recommendations', label: 'Approved recommendations' },
  { value: 'translations', label: 'Profile translations' },
  { value: 'publications', label: 'Published articles' }
];

export function PublicProfileSettings({ profile, action }: { profile: Me; action: Action }) {
  const [enabled, setEnabled] = useState(profile.publicProfile);
  const [sections, setSections] = useState(profile.publicSections);
  const [busy, setBusy] = useState(false);
  const dirty = enabled !== profile.publicProfile || sectionOptions.some(({ value }) => sections.includes(value) !== profile.publicSections.includes(value));
  const path = `/people/${encodeURIComponent(profile.publicSlug ?? profile.id)}`;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !dirty) return;
    setBusy(true);
    try {
      await action('profile/visibility', { publicProfile: enabled, publicSections: sections }, 'Public profile settings saved', 'PATCH');
    } finally {
      setBusy(false);
    }
  }

  return <section id="public-profile" className="card content-card public-profile-settings" aria-labelledby="public-profile-heading">
    <h2 id="public-profile-heading">Public profile</h2>
    <p className="body-copy">Share a profile link with people outside Linkedup Pro. Your name and headline appear when you publish it.</p>
    <form className="field-form" onSubmit={submit}>
      <label className="guest-check"><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
        Publish my public profile</label>
      {enabled && <fieldset className="public-profile-options">
        <legend>Include on my public profile</legend>
        {sectionOptions.map(({ value, label }) => <label className="guest-check" key={value}>
          <input type="checkbox" checked={sections.includes(value)} onChange={(event) => setSections((current) =>
            event.target.checked ? [...current, value] : current.filter((item) => item !== value)
          )} /> {label}
        </label>)}
      </fieldset>}
      <div className="button-row">
        <button className="button primary" disabled={!dirty || busy}>{busy ? 'Saving…' : 'Save visibility'}</button>
        {profile.publicProfile && <a className="button secondary" href={path}>View public profile</a>}
        {profile.publicProfile && <CopyPublicLink path={path} />}
      </div>
    </form>
  </section>;
}
