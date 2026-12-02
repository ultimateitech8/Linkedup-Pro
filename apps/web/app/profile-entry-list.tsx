import Link from 'next/link';
import type { ReactNode } from 'react';
import { entryDate, recordTypes, type ProfileArticle, type ProfileEntry, type RecordKind } from './profile-records-data';
import { signInHref } from './public-data';

export function EntryList({ entries, controls, add, showEmpty = false }: {
  entries: ProfileEntry[]; controls?: (entry: ProfileEntry) => ReactNode;
  add?: (kind: RecordKind, entries: ProfileEntry[]) => ReactNode; showEmpty?: boolean;
}) {
  const kinds = Object.keys(recordTypes) as RecordKind[];
  return <>
    {kinds.map((kind) => {
      const section = entries.filter((entry) => entry.kind === kind);
      if ((!showEmpty && kind === 'translation') || (!section.length && !(showEmpty && (kind === 'experience' || kind === 'education')))) return null;
      return <section className="card content-card profile-entry-section" key={kind}>
        <div className="profile-entry-heading"><h2>{recordTypes[kind].heading}</h2>{add?.(kind,section)}</div>
        {section.length ? <ul className="profile-entry-list">{section.map((entry) => <li key={entry.id}>
          <div><h3>{entry.title}</h3>{entry.organization && <p className="muted">{entry.organization}</p>}
            {entry.startMonth && <p className="profile-entry-date">{entryDate(entry.startMonth)}
              {entry.current ? ' – Present' : entry.endMonth ? ` – ${entryDate(entry.endMonth)}` : ''}</p>}</div>
          {controls?.(entry)}
          {entry.description && <p className="body-copy profile-entry-description">{entry.description}</p>}
          {entry.url && <a className="text-link profile-entry-description" href={entry.url} target="_blank" rel="noopener noreferrer">
            {kind === 'featured' ? 'Open featured work' : 'Open related link'}</a>}
        </li>)}</ul> : <p className="muted">{kind === 'experience' ? 'Add a role and describe your work.' : 'Add a school, degree, or course of study.'}</p>}
      </section>;
    })}
  </>;
}

export function RecommendationList({ entries, actions }: {
  entries: { authorId: string; name: string; body: string; visible: boolean }[]; actions?: (author: string, visible: boolean) => ReactNode;
}) {
  if (!entries.length) return null;
  return <ul className="profile-entry-list profile-recommendation-list">{entries.map((entry) => <li key={entry.authorId}>
    <div><strong>{entry.name}</strong>{!entry.visible && <p className="muted">Private</p>}</div>
    {actions?.(entry.authorId, entry.visible)}
    <p className="body-copy profile-entry-description">{entry.body}</p>
  </li>)}</ul>;
}

export function ProfilePublications({ entries, guest = false, open }: {
  entries: ProfileArticle[]; guest?: boolean; open?: () => void;
}) {
  if (!entries.length) return null;
  return <section className="card content-card profile-entry-section"><h2>Publications</h2>
    <ul className="profile-entry-list">{entries.map((article) => {
      const href = `/publications?article=${article.id}`;
      return <li key={article.id}><Link className="text-link" href={guest ? signInHref(href) : href} onClick={open}>{article.title}</Link>
        {article.excerpt && <p className="muted profile-entry-description">{article.excerpt}</p>}
      </li>;
    })}</ul>
  </section>;
}
