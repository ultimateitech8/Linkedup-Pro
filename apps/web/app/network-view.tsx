'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { BadgeCheck, BellRing, BookOpen, Building2, CalendarDays, Handshake, Mail, MapPin, MessageCircle,
  PartyPopper, Search, SlidersHorizontal, UserRoundPlus, UsersRound, X } from 'lucide-react';
import { useApiMutation, useApiResource } from './api-resource';
import { Avatar, Dialog, Empty, ProfilePreview } from './components';
import { ago, api, type Action, type Person } from './data';
import { profilePicture } from './profile-records-data';
import type { NetworkPersonActions } from './views';

const navigation = [
  { id: 'discover', label: 'Discover' }, { id: 'connections', label: 'Connections' },
  { id: 'received', label: 'Invitations' }, { id: 'following', label: 'Following' },
  { id: 'updates', label: 'Network updates' }, { id: 'introductions', label: 'Introductions' }
] as const;
type Tab = typeof navigation[number]['id'] | 'sent' | 'followers';
type Relation = 'request' | 'accept' | 'ignore' | 'withdraw' | 'remove';
type Contact = Pick<Person, 'id' | 'name' | 'image'>;
type VerifiedProject = { id: number; title: string; contribution: string; verifier: string; url: string | null };
type Member = Contact & {
  headline: string; location: string; connection: Person['connection']; following: boolean; mutualCount: number;
  sharedCompany: string | null; sharedSchool: string | null; sharedSkill: string | null; openToCollaborate: boolean;
  relationshipAt: string | null; note: string | null; project: VerifiedProject | null;
  hasBanner?: boolean | null; mutualContact?: Omit<Contact, 'id'> | null;
};
type Summary = { connections: number; received: number; sent: number; following: number; followers: number;
  introductions: number; openToCollaborate: boolean };
type Page<T> = { items: T[]; next: number | null };
type NetworkUpdate = {
  id: number; kind: string; source: 'project' | 'post'; title: string | null; detail: string; verifier: string | null;
  occurredAt: string; congratulated: boolean; name: string; image: string | null; memberId: string;
};
type Introduction = {
  id: number; incoming: boolean; outgoing: boolean; requester: string; target: string; introducer: string;
  status: 'pending' | 'accepted' | 'declined' | 'withdrawn'; note: string | null; threadId: number | null; createdAt: string;
};
type ResourceLink = { id: number; name: string };
type Memberships = Record<'companies' | 'groups' | 'events' | 'newsletters', ResourceLink[]>;
type NetworkModal = { kind: 'invite' | 'intro'; member: Member };
type NetworkAction = (path: string, body?: object, success?: string, method?: string, done?: () => void) => Promise<boolean>;
type ChangeSuggestion = (id: string, update: Partial<Member> | null) => void;
const sections = [
  { key: 'companies', label: 'Followed companies', icon: Building2, list: '/companies?tab=following', prefix: '/companies/' },
  { key: 'groups', label: 'Joined groups', icon: UsersRound, list: '/groups?tab=joined', prefix: '/groups/' },
  { key: 'events', label: 'My events', icon: CalendarDays, list: '/events?tab=mine', prefix: '/events/' },
  { key: 'newsletters', label: 'Subscribed newsletters', icon: BookOpen, list: '/publications?tab=subscribed', prefix: '/publications?newsletter=' }
] as const;
const relationMessages: Record<Relation, string> = {
  request: 'Invitation sent', accept: 'Invitation accepted', ignore: 'Invitation ignored',
  withdraw: 'Invitation withdrawn', remove: 'Connection removed'
};

function readTab(value: string | null): Tab {
  if (value === 'sent' || value === 'followers') return value;
  return navigation.find(({ id }) => id === value)?.id ?? 'discover';
}

function Count({ count }: { count?: number }) {
  return typeof count === 'number' ? <span className="network-count">{count}</span> : null;
}

function PageControls({ offset, next, change }: { offset: number; next: number | null; change: (value: number) => void }) {
  if (offset === 0 && next === null) return null;
  return <nav className="network-pagination" aria-label="Network pages">
    <button className="button secondary" type="button" disabled={!offset} onClick={() => change(Math.max(0,offset-12))}>Previous</button>
    <button className="button secondary" type="button" disabled={next === null} onClick={() => { if (next !== null) change(next); }}>Next</button>
  </nav>;
}

function NetworkResources() {
  const { snapshot, refresh } = useApiResource<Memberships>('network/memberships');
  const lists = snapshot && 'data' in snapshot ? snapshot.data : undefined;
  return <section className="card network-resources" aria-label="Manage your network">
    <h2>Manage your network</h2>
    {sections.map(({ key, label, icon: Icon, list, prefix }) => <div key={key}>
      <Link className="network-resource-link" href={list}><Icon size={17} /> {label}</Link>
      {!!lists?.[key].length && <ul>{lists[key].map((item) => <li key={item.id}>
        <Link className="text-link" href={prefix+item.id}>{item.name}</Link>
      </li>)}</ul>}
    </div>)}
    {snapshot && 'error' in snapshot && <button type="button" className="text-link" onClick={refresh}>Retry loading memberships</button>}
  </section>;
}

function PeopleFilters({ discover, change }: { discover: boolean; change: (filters: URLSearchParams) => void }) {
  const [version, setVersion] = useState(0);
  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new URLSearchParams();
    for (const [key, value] of new FormData(event.currentTarget)) {
      if (typeof value === 'string' && value.trim()) values.set(key,value.trim());
    }
    change(values);
  }
  return <form className="card network-filters field-form" onSubmit={apply} key={version}>
    <div className="network-search-row">
      <label><span className="sr-only">Search people</span><input name="q" type="search" maxLength={120} placeholder="Search name or headline" /></label>
      <label><span className="sr-only">Sort people</span><select name="sort" defaultValue={discover ? 'relevant' : 'recent'}>
        {discover && <option value="relevant">Most relevant</option>}<option value="recent">Recently added</option><option value="name">Name A–Z</option>
      </select></label>
      <button className="button primary" type="submit"><Search size={17} /> Search</button>
    </div>
    <details className="network-filter-options">
      <summary><SlidersHorizontal size={17} /> Filters</summary>
      <div className="network-filter-grid">
        <label>Company<input name="company" maxLength={120} /></label>
        <label>College or university<input name="school" maxLength={120} /></label>
        <label>Location<input name="location" maxLength={120} /></label>
        <label>Skill<input name="skill" maxLength={120} /></label>
        <label className="network-project-filter">Verified project keyword<input name="project" maxLength={120} placeholder="e.g. mobile redesign" /></label>
      </div>
      <div className="network-filter-actions">
        <label className="network-check"><input type="checkbox" name="open" value="yes" /> Open to collaborate</label>
        <label className="network-check"><input type="checkbox" name="verified" value="yes" /> Has a verified project</label>
        <button className="text-link" type="button" onClick={() => { setVersion(version+1); change(new URLSearchParams()); }}>Clear filters</button>
        <button className="button secondary compact" type="submit">Apply filters</button>
      </div>
    </details>
  </form>;
}

function MemberCard({ member, tab, busy, showPerson, message, connect, run, open, changeSuggestion }: {
  member: Member; tab: Tab; busy: boolean; showPerson: (id: string, network?: NetworkPersonActions) => void; message: (id: string) => void;
  connect: (id: string, action: Relation) => void; run: NetworkAction;
  open: (kind: NetworkModal['kind'], member: Member) => void;
  changeSuggestion: ChangeSuggestion;
}) {
  const discover = tab === 'discover';
  const invitation = tab === 'received' || tab === 'sent';
  const canRequestIntro = member.connection === 'none' && member.mutualCount > 0;
  const mutual = member.mutualCount ? `${member.mutualCount} mutual connection${member.mutualCount === 1 ? '' : 's'}` : '';
  const follow = (active: boolean) => run(`members/${encodeURIComponent(member.id)}/follow`,{ active },
    active ? 'Member followed' : 'Member unfollowed','POST',() => changeSuggestion(member.id,{ following: active }));

  if (discover) {
    const shared = [
      member.sharedCompany ? `Shared company · ${member.sharedCompany}` : '',
      member.sharedSchool ? `Same school · ${member.sharedSchool}` : '',
      member.sharedSkill ? `Shared skill · ${member.sharedSkill}` : ''
    ].filter(Boolean);
    const collaboration = member.openToCollaborate ? 'Open to collaborate' : '';
    const context = [
      { text: mutual || shared[0], Icon: UsersRound },
      { text: member.project ? `Verified project · ${member.project.title}` : '', Icon: BadgeCheck },
      { text: collaboration, Icon: Handshake },
      { text: member.location, Icon: MapPin }
    ].find(({ text }) => text);
    const headline = member.headline || 'Linkedup Pro member';
    const coverVariant = member.id.charCodeAt(member.id.length - 1) % 4;

    return <article className="card network-suggestion" data-cover={coverVariant}>
      <ProfilePreview person={member} onFollow={follow} className="network-suggestion-preview">
        <button type="button" className="network-suggestion-profile" disabled={busy} onClick={() => showPerson(member.id, {
          following: member.following, follow, requestIntro: canRequestIntro ? () => open('intro',member) : undefined,
          requestConnection: (path, body, success, method) => run(path,body,success,method,
            () => changeSuggestion(member.id,null)),
          suggestionReasons: [mutual, ...shared, collaboration].filter(Boolean)
        })}>
          <span className="network-suggestion-cover" aria-hidden="true">
            {member.hasBanner && <img src={profilePicture(member.id, 'banner')} alt="" loading="lazy"
              onError={(event) => { event.currentTarget.hidden = true; }} />}
          </span>
          <span className="network-suggestion-avatar" aria-hidden="true"><Avatar person={member} size={96} /></span>
          <strong title={member.name}>{member.name}</strong>
          <small title={headline}>{headline}</small>
        </button>
      </ProfilePreview>
      <button className="icon-btn network-dismiss" type="button" disabled={busy}
        aria-label={`Hide suggestion for ${member.name}`} title="Hide suggestion"
        onClick={() => void run(`network/suggestions/${encodeURIComponent(member.id)}/hide`,{},'Suggestion hidden','POST',
          () => changeSuggestion(member.id,null))}><X size={18} /></button>
      {context && <p className="network-suggestion-context">
        {mutual && member.mutualContact
          ? <span aria-hidden="true"><Avatar person={member.mutualContact} size={23} /></span>
          : <context.Icon size={16} aria-hidden="true" />}
        <span title={context.text}>{context.text}</span>
      </p>}
      <button className="button primary network-suggestion-connect" type="button" disabled={busy}
        onClick={() => open('invite',member)}><UserRoundPlus size={17} aria-hidden="true" /> Connect</button>
    </article>;
  }

  return <article className="card network-person">
    <ProfilePreview person={member} onFollow={follow} className="network-profile-preview">
      <button type="button" className="network-person-heading" disabled={busy} onClick={() => showPerson(member.id)}>
        <Avatar person={member} size={46} /><span>
          <strong>{member.name}</strong>
          <small>{member.headline || 'Linkedup Pro member'}</small>
        </span>
      </button>
    </ProfilePreview>
    {member.location && <p className="network-meta"><MapPin size={15} /> {member.location}</p>}
    {invitation && member.relationshipAt && <p className="network-meta">
      {tab === 'received' ? 'Received' : 'Sent'} {ago(member.relationshipAt)}
    </p>}
    {invitation && member.note && <blockquote className="network-note">{member.note}</blockquote>}
    {member.openToCollaborate && <p className="network-meta network-available"><Handshake size={16} /> Open to collaborate</p>}
    {member.project && !invitation && <div className="network-project">
      <p><BadgeCheck size={16} /> Contribution verified by {member.project.verifier}</p>
      <strong>{member.project.title}</strong><span>{member.project.contribution}</span>
      {member.project.url && <a className="text-link" href={member.project.url} target="_blank" rel="noreferrer">View project</a>}
    </div>}
    <div className="network-person-actions">
      {member.connection === 'received' && <>
        <button className="button primary compact" type="button" disabled={busy} onClick={() => connect(member.id,'accept')}>Accept</button>
        <button className="button secondary compact" type="button" disabled={busy} onClick={() => connect(member.id,'ignore')}>Ignore</button>
      </>}
      {member.connection === 'sent' && <button className="button secondary compact" type="button" disabled={busy}
        onClick={() => connect(member.id,'withdraw')}>Withdraw</button>}
      {member.connection === 'connected' && <button className="button secondary compact" type="button" onClick={() => message(member.id)}>
        <MessageCircle size={17} /> Message
      </button>}
      {member.connection === 'none' && <button className="button primary compact" type="button" onClick={() => open('invite',member)}>
        <UserRoundPlus size={17} /> Connect
      </button>}
      {!invitation && <button className="button secondary compact" type="button" disabled={busy} aria-pressed={member.following}
        onClick={() => void follow(!member.following)}>
        {member.following ? 'Unfollow' : 'Follow'}
      </button>}
      {canRequestIntro && <button className="text-link" type="button" onClick={() => open('intro',member)}>
        Request intro
      </button>}
      {tab === 'connections' && <button className="text-link" type="button" disabled={busy}
        onClick={() => { if (window.confirm(`Remove ${member.name} from your connections?`)) connect(member.id,'remove'); }}>Remove</button>}
    </div>
  </article>;
}

function ConnectionDialog({ modal, changed, close }: { modal: NetworkModal; changed: () => void; close: () => void }) {
  const { member, kind } = modal;
  const mutation = useApiMutation();
  const { snapshot } = useApiResource<Contact[]>(kind === 'intro' ? `network/people/${encodeURIComponent(member.id)}/mutual` : null);
  const contacts = snapshot && 'data' in snapshot ? snapshot.data : [];
  const intro = kind === 'intro';
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const result = intro ? await mutation.save('network/introductions',{ ...fields, target: member.id }) :
      await mutation.save(`connections/${encodeURIComponent(member.id)}`,{ ...fields, action: 'request' });
    if (result) { changed(); close(); }
  }
  return <Dialog title={intro ? 'Request an introduction' : `Connect with ${member.name}`} error={mutation.error} close={close}>
    <form className="field-form" onSubmit={submit}>
      {intro && <>
        <p className="muted">Ask a mutual connection to introduce you to {member.name}. They can start a group chat if they accept.</p>
        {!snapshot && <p role="status" className="muted">Loading mutual connections…</p>}
        {snapshot && 'error' in snapshot && <p role="alert" className="form-error">{snapshot.error}</p>}
        {snapshot && 'data' in snapshot && !contacts.length && <p className="muted">There are no mutual connections available.</p>}
        {!!contacts.length && <label>Mutual connection<select name="introducer" required defaultValue="">
          <option value="" disabled>Choose someone</option>
          {contacts.map((contact) => <option key={contact.id} value={contact.id}>{contact.name}</option>)}
        </select></label>}
      </>}
      <label>{intro ? 'Why would you like an introduction?' : 'Personal note'}{!intro && <small>Optional</small>}
        <textarea name="note" rows={3} required={intro} maxLength={intro ? 500 : 300}
          placeholder={intro ? 'Explain what you’d like to talk about.' : 'Remind them how you met or why you’d like to connect.'} />
      </label>
      <div className="dialog-footer"><button className="button secondary" type="button" onClick={close}>Cancel</button>
        <button className="button primary" type="submit" disabled={mutation.busy || (intro && !contacts.length)}>
          {mutation.busy ? 'Sending…' : intro ? 'Send intro request' : 'Send invitation'}
        </button></div>
    </form>
  </Dialog>;
}

function UpdateCard({ item, busy, showPerson, message, celebrate }: {
  item: NetworkUpdate; busy: boolean; showPerson: (id: string) => void; message: (id: string) => void; celebrate: () => void;
}) {
  return <article className="card network-person">
    <button className="network-person-heading" type="button" onClick={() => showPerson(item.memberId)}>
      <Avatar person={item} size={42} /><span><strong>{item.name}</strong><small>{item.kind} · {ago(item.occurredAt)}</small></span>
    </button>
    {item.title && <h3>{item.title}</h3>}
    {item.detail && <p className="body-copy">{item.detail}</p>}
    {item.verifier && <p className="network-meta network-available"><BadgeCheck size={16} /> Verified by {item.verifier}</p>}
    <div className="network-person-actions">
      {item.source === 'post' && <>
        <button className="button secondary compact" type="button" disabled={busy} aria-pressed={item.congratulated} onClick={celebrate}>
          <PartyPopper size={16} /> {item.congratulated ? 'Congratulated' : 'Congratulate'}
        </button>
        <Link className="text-link" href={`/feed?post=${item.id}`}>View post</Link>
      </>}
      {item.source === 'project' && <button className="text-link" type="button" onClick={() => showPerson(item.memberId)}>View projects</button>}
      <button className="button secondary compact" type="button" onClick={() => message(item.memberId)}><MessageCircle size={16} /> Message</button>
    </div>
  </article>;
}

function Introductions({ items, busy, respond }: {
  items: Introduction[]; busy: boolean; respond: (id: number, action: string) => void;
}) {
  if (!items.length) return <Empty title="No introduction requests">Open someone’s profile from Discover and choose Request intro when you share a connection.</Empty>;
  return <div className="network-cards">{items.map((item) => <article className="card network-person" key={item.id}>
    <div className="section-heading"><h3>{item.incoming ? `${item.requester} → ${item.target}` :
      item.outgoing ? item.target : `Introduction to ${item.requester}`}</h3>
      <span className="status violet">{item.status}</span></div>
    <p className="network-meta">{item.incoming ? 'Asked you to introduce them' : `Through ${item.introducer}`} · {ago(item.createdAt)}</p>
    {item.note && <blockquote className="network-note">{item.note}</blockquote>}
    <div className="network-person-actions">
      {item.status === 'pending' && item.incoming && <>
        <button className="button primary compact" type="button" disabled={busy} onClick={() => respond(item.id,'accept')}>Accept and start chat</button>
        <button className="button secondary compact" type="button" disabled={busy} onClick={() => respond(item.id,'decline')}>Decline</button>
      </>}
      {item.status === 'pending' && item.outgoing && <button className="button secondary compact" type="button" disabled={busy}
        onClick={() => respond(item.id,'withdraw')}>Withdraw</button>}
      {item.threadId && <Link className="button secondary compact" href={`/messages?thread=${item.threadId}`}>
        <MessageCircle size={16} /> Open group chat</Link>}
    </div>
  </article>)}</div>;
}

function NetworkResults<T>({ snapshot, render, retry }: {
  snapshot: { data: Page<T> } | { error: string } | undefined; render: (data: Page<T>) => ReactNode; retry: () => void;
}) {
  if (!snapshot) return <p className="muted" role="status">Loading your network…</p>;
  if ('error' in snapshot) return <div role="alert"><p className="form-error">{snapshot.error}</p>
    <button className="text-link" type="button" onClick={retry}>Try again</button></div>;
  return render(snapshot.data);
}

type DiscoverPage = Page<Member> & { path: string; loading: boolean; error?: string };

function useDiscoverPeople(path: string | null, paused: boolean) {
  const [result, setResult] = useState<DiscoverPage | null>(null);
  const page = result?.path === path ? result : null;

  useEffect(() => {
    setResult(path ? { path, items: [], next: 0, loading: true } : null);
  }, [path]);

  useEffect(() => {
    if (!page?.loading || page.next === null || paused) return;
    const controller = new AbortController();
    void api<Page<Member>>(`${page.path}&offset=${page.next}`, { signal: controller.signal }).then(({ items, next }) => {
      if (controller.signal.aborted) return;
      const members = new Map(page.items.map((member) => [member.id, member]));
      for (const member of items) members.set(member.id, member);
      setResult((current) => current === page ? { ...page, items: [...members.values()], next, loading: false } : current);
    }).catch((error: Error) => {
      if (controller.signal.aborted) return;
      setResult((current) => current === page ? { ...page, loading: false, error: error.message } : current);
    });
    return () => controller.abort();
  }, [page, paused]);

  const load = useCallback(() => {
    setResult((current) => current && current.path === path && current.next !== null && !current.loading
      ? { ...current, loading: true, error: undefined } : current);
  }, [path]);

  function changeSuggestion(id: string, update: Partial<Member> | null) {
    setResult((current) => {
      if (!current?.items.some((member) => member.id === id)) return current;
      if (update) return { ...current, items: current.items.map((member) => member.id === id ? { ...member, ...update } : member) };
      // Removing a loaded suggestion shifts all later offsets in the result set.
      return { ...current, items: current.items.filter((member) => member.id !== id),
        next: current.next === null ? null : Math.max(0, current.next - 1) };
    });
  }

  return { page, load, changeSuggestion };
}

function DiscoverLoader({ loading, error, paused, load }: {
  loading: boolean; error?: string; paused: boolean; load: () => void;
}) {
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = sentinel.current;
    if (!element || loading || error || paused || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      load();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [loading, error, paused, load]);

  return <div ref={sentinel} className="network-more-profiles">
    {loading && <div role="status"><div className="loading-indicator" aria-hidden="true" />
      <span className="sr-only">Loading profiles…</span></div>}
    {error && <div role="alert"><p className="form-error">{error}</p>
      <button type="button" className="text-link" disabled={paused} onClick={load}>Try again</button></div>}
    {!loading && !error && typeof IntersectionObserver === 'undefined' &&
      <button type="button" className="text-link" disabled={paused} onClick={load}>Load more profiles</button>}
  </div>;
}

export function Network({ action, showPerson, message, revision }: {
  action: Action; showPerson: (id: string, network?: NetworkPersonActions) => void; message: (id: string) => void; revision?: number;
}) {
  const router = useRouter();
  const tab = readTab(useSearchParams().get('tab'));
  const [filters, setFilters] = useState('');
  const [offset, setOffset] = useState(0);
  const [modal, setModal] = useState<NetworkModal | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [collaboration, setCollaboration] = useState<boolean | null>(null);
  const invitations = tab === 'received' || tab === 'sent';
  const following = tab === 'following' || tab === 'followers';
  const { snapshot: summary, refresh: refreshSummary } = useApiResource<Summary>('network/summary',revision,true);
  const counts = summary && 'data' in summary ? summary.data : undefined;
  const params = new URLSearchParams(filters);
  params.set('view',tab);
  const discoverPath = tab === 'discover' ? `network/people?${params}` : null;
  const discoverPaused = busy || modal?.kind === 'invite';
  const { page: suggestions, load: loadSuggestions, changeSuggestion } = useDiscoverPeople(discoverPath,discoverPaused);
  params.set('offset',String(offset));
  const peoplePath = tab === 'discover' || tab === 'updates' || tab === 'introductions' ? null : `network/people?${params}`;
  const { snapshot: people, refresh: refreshPeople } = useApiResource<Page<Member>>(peoplePath,revision,peoplePath !== null);
  const { snapshot: updates, refresh: refreshUpdates } = useApiResource<Page<NetworkUpdate>>(
    tab === 'updates' ? `network/updates?offset=${offset}` : null,revision,tab === 'updates');
  const { snapshot: intros, refresh: refreshIntros } = useApiResource<Page<Introduction>>(
    tab === 'introductions' ? `network/introductions?offset=${offset}` : null,revision,true);

  useEffect(() => {
    if (collaboration === counts?.openToCollaborate) setCollaboration(null);
  }, [collaboration, counts?.openToCollaborate]);

  useEffect(() => {
    setOffset(0);
    setFilters('');
    setNotice('');
  }, [tab]);

  function changeTab(next: Tab) {
    if (tab !== next) router.push(next === 'discover' ? '/network' : `/network?tab=${next}`, { scroll: false });
  }

  function refresh() {
    refreshSummary(); refreshPeople(); refreshIntros(); refreshUpdates();
  }

  async function run(path: string, body?: object, success?: string, method = 'POST', done?: () => void) {
    if (busy) return false;
    setBusy(true);
    try {
      const saved = await action(path,body,success,method);
      if (saved) {
        done?.();
        refresh();
      }
      return saved;
    } finally { setBusy(false); }
  }

  function cards(items: Member[]) {
    return <div className={tab === 'discover' ? 'network-cards network-suggestion-grid' : 'network-cards'}>
      {items.map((member) => <MemberCard key={member.id} member={member} tab={tab} busy={busy} showPerson={showPerson}
        message={message} connect={connect} run={run} changeSuggestion={changeSuggestion}
        open={(kind,person) => setModal({ kind, member: person })} />)}
    </div>;
  }

  function connect(id: string, relation: Relation) {
    void run(`connections/${encodeURIComponent(id)}`,{ action: relation },relationMessages[relation]);
  }

  const pager = (next: number | null) => <PageControls offset={offset} next={next} change={setOffset} />;
  return <div className="network-page">
    <div className="page-intro network-intro"><div><h1>My network</h1><p>Find people to work with and stay in touch with your connections.</p></div>
      {counts && <label className="card network-check network-opt-in"><input type="checkbox"
        checked={collaboration ?? counts.openToCollaborate} disabled={busy} onChange={async (event) => {
          const openToCollaborate = event.currentTarget.checked;
          setCollaboration(openToCollaborate);
          if (!await run('network/preferences',{ openToCollaborate },'Collaboration preference updated','PATCH')) setCollaboration(null);
        }} />
        Open to collaborate</label>}
    </div>
    <div className="network-layout">
      <div className="network-main">
        {tab === 'discover' && !!counts?.received && <button type="button" className="card network-invitation-banner" onClick={() => changeTab('received')}>
          <Mail size={19} /> <strong>{counts.received} pending invitation{counts.received === 1 ? '' : 's'}</strong><span>Review</span>
        </button>}
        <nav className="network-tabs filter-tabs" aria-label="Network views">
          {navigation.map(({ id,label }) => <button type="button" key={id}
            aria-pressed={tab === id || (id === 'received' && invitations) || (id === 'following' && following)} onClick={() => changeTab(id)}>
            {label}{id === 'received' && !!counts?.received && <Count count={counts.received} />}
            {id === 'introductions' && !!counts?.introductions && <Count count={counts.introductions} />}
          </button>)}
        </nav>
        {invitations && <div className="network-subtabs" aria-label="Invitation direction">
          <button type="button" className="button secondary compact" aria-pressed={tab === 'received'} onClick={() => changeTab('received')}>
            Received <Count count={counts?.received} /></button>
          <button type="button" className="button secondary compact" aria-pressed={tab === 'sent'} onClick={() => changeTab('sent')}>
            Sent <Count count={counts?.sent} /></button>
        </div>}
        {following && <div className="network-subtabs" aria-label="Follow lists">
          <button type="button" className="button secondary compact" aria-pressed={tab === 'following'} onClick={() => changeTab('following')}>
            Following <Count count={counts?.following} /></button>
          <button type="button" className="button secondary compact" aria-pressed={tab === 'followers'} onClick={() => changeTab('followers')}>
            Followers <Count count={counts?.followers} /></button>
        </div>}
        {(tab === 'discover' || tab === 'connections' || following) && <PeopleFilters key={tab} discover={tab === 'discover'}
          change={(value) => { setFilters(value.toString()); setOffset(0); }} />}
        {notice && <p className="form-status" role="status">{notice}</p>}
        {tab === 'updates' ? <NetworkResults snapshot={updates} retry={refreshUpdates} render={({ items,next }) => <>
          {items.length ? <div className="network-cards">{items.map((item) => <UpdateCard key={`${item.source}-${item.id}`} item={item}
            busy={busy} showPerson={showPerson} message={message} celebrate={() => void run(`posts/${item.id}/like`,
              { active: !item.congratulated, reaction: 'celebrate' },item.congratulated ? 'Congratulations removed' : 'Congratulations sent')} />)}</div> :
            <Empty title="No recent network updates">Shared milestones and verified projects from your connections will appear here.</Empty>}
          {pager(next)}
        </>} /> : tab === 'introductions' ? <NetworkResults snapshot={intros} retry={refreshIntros} render={({ items,next }) => <>
          <Introductions items={items} busy={busy} respond={(id,response) => void run(`network/introductions/${id}`,{ action: response },
            response === 'accept' ? 'Introduction chat created' : response === 'decline' ? 'Introduction declined' : 'Introduction withdrawn','PATCH')} />
          {pager(next)}
        </>} /> : tab === 'discover' ? <>
          {!!suggestions?.items.length && <>
            <h2 className="network-suggestions-title">People you may know</h2>
            {cards(suggestions.items)}
          </>}
          {suggestions?.next === null ? !suggestions.items.length &&
            <Empty title={filters ? 'No matching people' : 'No more suggestions'}>
              {filters ? 'Try a different search or clear the filters.' : 'Search for someone by name or try a different filter.'}
            </Empty>
            : <DiscoverLoader loading={suggestions?.loading ?? true} error={suggestions?.error}
              paused={discoverPaused} load={loadSuggestions} />}
        </> : <NetworkResults snapshot={people} retry={refreshPeople} render={({ items,next }) => <>
          {items.length ? cards(items) :
            <Empty title={invitations ? (tab === 'received' ? 'No invitations received' : 'No invitations sent') : filters ?
              'No matching people' : tab === 'connections' ? 'No connections yet' : tab === 'following' ? 'You aren’t following anyone yet' :
                'No followers yet'}>
              {filters ? 'Try a different search or clear the filters.' : undefined}
            </Empty>}
          {pager(next)}
        </>} />}
      </div>
      <aside className="network-side" aria-label="Network shortcuts">
        <section className="card network-resources" aria-label="Network summary">
          <h2>Your network</h2>
          <button className="network-resource-link" type="button" onClick={() => changeTab('connections')}>
            <UsersRound size={17} /> Connections <Count count={counts?.connections} />
          </button>
          <button className="network-resource-link" type="button" onClick={() => changeTab('following')}>
            <BellRing size={17} /> Following <Count count={counts?.following} />
          </button>
          <button className="network-resource-link" type="button" onClick={() => changeTab('followers')}>
            <UserRoundPlus size={17} /> Followers <Count count={counts?.followers} />
          </button>
          {summary && 'error' in summary && <button type="button" className="text-link" onClick={refreshSummary}>Retry loading network summary</button>}
        </section>
        <NetworkResources />
      </aside>
    </div>
    {modal && <ConnectionDialog modal={modal} close={() => setModal(null)} changed={() => {
      if (modal.kind === 'invite') changeSuggestion(modal.member.id,null);
      refresh();
      setNotice(modal.kind === 'invite' ? 'Invitation sent.' : 'Introduction request sent.');
    }} />}
  </div>;
}
