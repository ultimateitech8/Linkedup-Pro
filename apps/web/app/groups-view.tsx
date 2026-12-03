'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, BriefcaseBusiness, CalendarDays, Camera, ChartNoAxesColumn, Clock3, Ellipsis, Flag, Globe2, ImagePlus, Info, Link2, LockKeyhole, LogOut, MapPin, MessageCircle, Plus, Search, Settings2, Share2, ShieldCheck, UserPlus, UsersRound, X } from 'lucide-react';
import { Avatar, Dialog, Empty, FeedPost } from './components';
import { FeedComposer } from './feed-composer';
import { GroupSettings } from './group-settings';
import { api, day, type Action, type Dashboard, type Person, type Post } from './data';
import { FilterTabs } from './views';

type Membership = 'none' | 'active' | 'pending' | 'invited';
type Role = 'owner' | 'admin' | 'member';
type Group = {
  id: number; name: string; description: string; industry: string; location: string; visibility: 'public' | 'private';
  hasProfileImage: boolean; hasBackgroundImage: boolean;
  membership: Membership; role: Role | null; memberCount: number; notifyPosts: boolean;
  createdAt: string; activityCount: number;
};
type Member = Pick<Person, 'id' | 'name' | 'image' | 'headline'>;
type Invitee = Member & { location:string; company:string };
type GroupDetail = {
  group: Group; posts: Post[]; members: (Member & { role: Role })[];
  requests: (Member & { requestedAt: string })[]; invitees: Invitee[];
  hidden: { id: number; topic: string; body: string; author: string }[];
};
type GroupSidebarEvent = {
  id: number; title: string; category: string; startsAt: string; ended: boolean; cancelled: boolean;
  registration: 'none' | 'invited' | 'registered' | 'declined'; isHost: boolean;
};
type MemberAction = 'approve' | 'decline' | 'promote' | 'demote' | 'transfer' | 'remove';

const membershipLabels = { active: 'Joined', pending: 'Request pending', invited: 'Invited', none: '' };
const roles = { owner: 'Owner', admin: 'Admin', member: 'Member' };
const results = {
  approve: 'Request approved', decline: 'Request declined', promote: 'Admin added',
  demote: 'Admin removed', transfer: 'Ownership transferred', remove: 'Member removed'
};
const directoryTabs = ['Discover', 'My groups', 'Invitations'];

function Visibility({ group }: { group: Group }) {
  const Icon = group.visibility === 'private' ? LockKeyhole : Globe2;
  return <span className="status group-visibility"><Icon size={14} />{group.visibility === 'private' ? 'Private' : 'Public'}</span>;
}

function GroupMark({ group }: { group: Group }) {
  const Icon = group.visibility === 'private' ? LockKeyhole : UsersRound;
  return <span className={`group-mark ${group.visibility}${group.hasProfileImage ? ' has-image' : ''}`}
    style={group.hasProfileImage ? { backgroundImage: `url(/api/groups/${group.id}/media/profile)` } : undefined} aria-hidden="true">
    {!group.hasProfileImage && <Icon size={24} />}
  </span>;
}

function GroupCover({ group }: { group: Group }) {
  return <div className={`group-card-cover ${group.visibility}${group.hasBackgroundImage ? ' has-image' : ''}`}
    style={group.hasBackgroundImage ? { backgroundImage: `url(/api/groups/${group.id}/media/background)` } : undefined}>
    <GroupMark group={group} /><Visibility group={group} />
  </div>;
}

function GroupCard({ group, open }: { group: Group; open: (group: number) => void }) {
  return <article className="card group-card">
    <GroupCover group={group} />
    <div className="group-card-body">
      <h2><button className="group-title-link" onClick={() => open(group.id)}>{group.name}</button></h2>
      <p>{group.description}</p>
      <div className="group-card-meta"><span className="status violet">{group.industry}</span>
        {group.location && <span className="group-location"><MapPin size={14} />{group.location}</span>}
        <span className="group-member-count"><UsersRound size={15} /> {group.memberCount} {group.memberCount === 1 ? 'member' : 'members'}</span>
      </div>
      <div className="group-card-footer">
        {group.membership !== 'none' && <span className={`status ${group.membership === 'active' ? 'green' : 'violet'}`}>{membershipLabels[group.membership]}</span>}
        <button className="button secondary compact" onClick={() => open(group.id)}>View group<span className="sr-only"> {group.name}</span></button>
      </div>
    </div>
  </article>;
}

function GroupDetailSidebar({ dashboard, groups, currentGroup, openGroup, openEvent, openProfile }: {
  dashboard: Dashboard; groups: Group[]; currentGroup: Group; openGroup: (id: number) => void;
  openEvent: (id: number) => void; openProfile: () => void;
}) {
  const [events,setEvents] = useState<GroupSidebarEvent[] | null>(null);
  const [eventsError,setEventsError] = useState(false);
  const loadEvents = useCallback(async (signal?: AbortSignal) => {
    try {
      const result = await api<GroupSidebarEvent[]>('events',{ signal });
      if (signal?.aborted) return;
      setEvents(result.filter((event) => !event.cancelled && !event.ended)
        .sort((left,right) => new Date(left.startsAt).getTime() - new Date(right.startsAt).getTime()).slice(0,3));
      setEventsError(false);
    } catch {
      if (!signal?.aborted) { setEvents([]); setEventsError(true); }
    }
  },[]);
  useEffect(() => {
    const controller = new AbortController();
    void loadEvents(controller.signal);
    return () => controller.abort();
  },[loadEvents]);

  const joined = groups.filter((item) => item.membership === 'active')
    .sort((left,right) => Number(left.id === currentGroup.id) - Number(right.id === currentGroup.id)).slice(0,3);
  return <aside className="group-detail-aside" aria-label="Profile, recent groups and events">
    <section className="card group-aside-profile">
      <div className="group-aside-profile-cover" />
      <div className="group-aside-profile-body">
        <button type="button" className="group-aside-avatar" onClick={openProfile} aria-label="View your profile">
          <Avatar person={dashboard.me} size={58} />
        </button>
        <button type="button" className="group-aside-profile-name" onClick={openProfile}>{dashboard.me.name}</button>
        <p>{dashboard.me.headline || 'LinkedUp member'}</p>
        <div className="group-aside-profile-stats"><span><strong>{dashboard.me.connections}</strong> Connections</span>
          <span><strong>{dashboard.me.followers}</strong> Followers</span></div>
        <button type="button" className="button secondary full compact" onClick={openProfile}>View profile</button>
      </div>
    </section>
    <section className="card group-aside-card group-aside-about">
      <div className="group-aside-heading"><span><Info size={18} /></span><h2>About this group</h2></div>
      <p>{currentGroup.description}</p>
      <div className="group-aside-about-details">
        <div><BriefcaseBusiness size={16} /><span><small>Industry</small><strong>{currentGroup.industry}</strong></span></div>
        <div><MapPin size={16} /><span><small>Location</small><strong>{currentGroup.location || 'Not specified'}</strong></span></div>
        <div><Clock3 size={16} /><span><small>Created</small><strong>{new Intl.DateTimeFormat(undefined,{ month:'short',day:'numeric',year:'numeric' }).format(new Date(currentGroup.createdAt))}</strong></span></div>
        <div><MessageCircle size={16} /><span><small>Activity</small><strong>{currentGroup.activityCount} {currentGroup.activityCount === 1 ? 'discussion' : 'discussions'}</strong></span></div>
      </div>
      <div className="group-aside-about-meta"><span><Visibility group={currentGroup} /></span>
        <span><UsersRound size={14} />{currentGroup.memberCount} {currentGroup.memberCount === 1 ? 'member' : 'members'}</span></div>
    </section>
    <section className="card group-aside-card">
      <div className="group-aside-heading"><span><UsersRound size={18} /></span><h2>Recent groups</h2></div>
      {joined.length ? <div className="group-aside-list">{joined.map((item) => <button type="button" key={item.id}
        className={item.id === currentGroup.id ? 'current' : ''} onClick={() => openGroup(item.id)}>
        <GroupMark group={item} /><span><strong>{item.name}</strong><small>{item.industry} · {item.memberCount} {item.memberCount === 1 ? 'member' : 'members'}</small></span>
      </button>)}</div> : <p className="group-aside-empty">Your joined groups will appear here.</p>}
      <button type="button" className="text-link group-aside-more" onClick={() => openGroup(0)}>View all groups</button>
    </section>
    <section className="card group-aside-card">
      <div className="group-aside-heading orange"><span><CalendarDays size={18} /></span><h2>Recent events</h2></div>
      {events === null && <p className="group-aside-empty" role="status">Loading events…</p>}
      {eventsError && <div className="group-aside-empty"><span>Events are unavailable.</span>
        <button type="button" className="text-link" onClick={() => void loadEvents()}>Try again</button></div>}
      {!eventsError && events?.length === 0 && <p className="group-aside-empty">No upcoming events right now.</p>}
      {!eventsError && events && events.length > 0 && <div className="group-aside-event-list">{events.map((event) => {
        const starts = new Date(event.startsAt);
        return <button type="button" key={event.id} onClick={() => openEvent(event.id)}>
          <span className="group-aside-event-date"><small>{new Intl.DateTimeFormat(undefined,{ month:'short' }).format(starts)}</small><strong>{starts.getDate()}</strong></span>
          <span><strong>{event.title}</strong><small>{event.category} · {new Intl.DateTimeFormat(undefined,{ hour:'numeric',minute:'2-digit' }).format(starts)}</small></span>
        </button>;
      })}</div>}
      <button type="button" className="text-link group-aside-more" onClick={() => openEvent(0)}>Explore events</button>
    </section>
  </aside>;
}

export function GroupsView({ id, dashboard, action, showPerson, showReport }: {
  id?: number; dashboard: Dashboard; action: Action; showPerson: (id: string) => void; showReport: (id: number) => void;
}) {
  const [groups, setGroups] = useState<Group[] | null>(null);
  const selected = id ?? null;
  const router = useRouter();
  const params = useSearchParams();
  const [detail, setDetail] = useState<GroupDetail | null>(null);
  const directory = params.get('tab') === 'joined' ? 'My groups' : params.get('tab') === 'invitations' ? 'Invitations' : 'Discover';
  const settingsPage = params.get('settings') === 'personal';
  const [tab, setTab] = useState('Discussions');
  const [query, setQuery] = useState('');
  const [memberQuery, setMemberQuery] = useState('');
  const [groupActionDialog,setGroupActionDialog] = useState<'invite'|'report'|'share'|null>(null);
  const [inviteQuery,setInviteQuery] = useState('');
  const [inviteLocation,setInviteLocation] = useState('');
  const [inviteCompany,setInviteCompany] = useState('');
  const [selectedInvitees,setSelectedInvitees] = useState<string[]>([]);
  const [shareQuery,setShareQuery] = useState('');
  const [reportReason,setReportReason] = useState('Spam or misleading content');
  const [dialog, setDialog] = useState<'create' | 'discussion' | null>(null);
  const [dialogError, setDialogError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [postComposer, setPostComposer] = useState<false | 'text' | 'media' | 'poll'>(false);
  const [profilePreview, setProfilePreview] = useState('');
  const [backgroundPreview, setBackgroundPreview] = useState('');
  const [groupMenuOpen,setGroupMenuOpen] = useState(false);
  const [copied,setCopied] = useState(false);
  const groupMenu = useRef<HTMLDivElement>(null);
  const groupNotice = dashboard.notifications.find((notice) => notice.category === 'Groups')?.id;

  const load = useCallback(async (group: number | null, signal?: AbortSignal) => {
    try {
      const result = await Promise.all([
        api<Group[]>('groups', { signal }),
        group ? api<GroupDetail>(`groups/${group}`, { signal }) : null
      ]);
      if (signal?.aborted) return;
      setGroups(result[0]);
      setDetail(result[1]);
      setError('');
    } catch (failure) {
      if (!signal?.aborted) setError((failure as Error).message);
    }
  }, []);
  useEffect(() => {
    setTab('Discussions');
    setMemberQuery('');
    setGroupActionDialog(null);
    setInviteQuery('');
    setInviteLocation('');
    setInviteCompany('');
    setSelectedInvitees([]);
    setShareQuery('');
    setDialog(null);
    setPostComposer(false);
  }, [selected]);
  useEffect(() => {
    if (!groupMenuOpen) return;
    const close = (event: PointerEvent) => {
      if (!groupMenu.current?.contains(event.target as Node)) setGroupMenuOpen(false);
    };
    document.addEventListener('pointerdown',close);
    return () => document.removeEventListener('pointerdown',close);
  },[groupMenuOpen]);
  useEffect(() => {
    const controller = new AbortController();
    void load(selected, controller.signal);
    return () => controller.abort();
  }, [selected, load, groupNotice]);

  function open(group: number | null) {
    router.push(group ? `/groups/${group}` : '/groups');
  }

  function show(kind: typeof dialog) {
    setDialogError('');
    if (!kind) { setProfilePreview(''); setBackgroundPreview(''); }
    setDialog(kind);
  }

  function preview(file: File | undefined, update: (value: string) => void) {
    if (!file) { update(''); return; }
    const reader = new FileReader();
    reader.onload = () => update(typeof reader.result === 'string' ? reader.result : '');
    reader.readAsDataURL(file);
  }

  const refreshAfter: Action = async (path, data, success, method) => {
    const ok = await action(path, data, success, method);
    if (ok && window.location.pathname === (selected ? `/groups/${selected}` : '/groups')) await load(selected);
    return ok;
  };

  async function run(path: string, data: object, success: string) {
    setBusy(true);
    try { return await refreshAfter(path, data, success); }
    finally { setBusy(false); }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dialog || busy) return;
    setBusy(true);
    setDialogError('');
    try {
      const form = new FormData(event.currentTarget);
      const created = await api<{ id: number }>(dialog === 'create' ? 'groups' : `groups/${selected}/posts`, {
        method: 'POST', body: dialog === 'create' ? form : JSON.stringify(Object.fromEntries(form))
      });
      setDialog(null);
      setProfilePreview(''); setBackgroundPreview('');
      if (dialog === 'create') open(created.id);
      else await load(selected);
    } catch (failure) {
      setDialogError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const group = detail?.group.id === selected ? detail.group : null;
  const isMember = group?.membership === 'active';
  const isOwner = group?.role === 'owner' && isMember;
  const manages = isMember && (isOwner || group?.role === 'admin');
  const members = group && detail ? detail.members : [];
  const memberLookup = memberQuery.trim().toLowerCase();
  const visibleMembers = members.filter((person) => !memberLookup ||
    `${person.name} ${person.headline} ${roles[person.role]}`.toLowerCase().includes(memberLookup));
  const inviteLookup = inviteQuery.trim().toLowerCase();
  const invitees = detail?.invitees ?? [];
  const inviteLocations = [...new Set(invitees.map((person) => person.location).filter(Boolean))].sort((a,b) => a.localeCompare(b));
  const inviteCompanies = [...new Set(invitees.map((person) => person.company).filter(Boolean))].sort((a,b) => a.localeCompare(b));
  const visibleInvitees = invitees.filter((person) => (!inviteLookup ||
      `${person.name} ${person.headline} ${person.location} ${person.company}`.toLowerCase().includes(inviteLookup)) &&
    (!inviteLocation || person.location === inviteLocation) && (!inviteCompany || person.company === inviteCompany));
  const selectedConnections = invitees.filter((person) => selectedInvitees.includes(person.id));
  const shareLookup = shareQuery.trim().toLowerCase();
  const shareConnections = dashboard.people.filter((person) => person.connection === 'connected' &&
    (!shareLookup || `${person.name} ${person.headline} ${person.location}`.toLowerCase().includes(shareLookup)));
  const lookup = query.trim().toLowerCase();
  const listed = groups?.filter((item) => {
    if (directory === 'My groups' && !['active', 'pending'].includes(item.membership)) return false;
    if (directory === 'Invitations' && item.membership !== 'invited') return false;
    return !lookup || `${item.name} ${item.industry} ${item.location} ${item.description}`.toLowerCase().includes(lookup);
  });

  function manageMember(person: Member, decision: MemberAction) {
    if (!group) return;
    if (decision === 'transfer' && !window.confirm(`Transfer ownership of ${group.name} to ${person.name}?`)) return;
    void run(`groups/${group.id}/members/${person.id}`, { action: decision }, results[decision]);
  }

  async function copyGroupLink(groupId: number) {
    const link = `${window.location.origin}/groups/${groupId}`;
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      const field = document.createElement('textarea');
      field.value = link; field.style.position = 'fixed'; field.style.opacity = '0';
      document.body.appendChild(field); field.select(); document.execCommand('copy'); field.remove();
    }
    setCopied(true);
    window.setTimeout(() => { setCopied(false); setGroupMenuOpen(false); },700);
  }

  function openGroupAction(kind:'invite'|'report'|'share') {
    setGroupMenuOpen(false);
    setDialogError('');
    if (kind === 'invite') { setInviteQuery(''); setInviteLocation(''); setInviteCompany(''); setSelectedInvitees([]); }
    if (kind === 'share') { setShareQuery(''); setCopied(false); }
    setGroupActionDialog(kind);
  }

  async function shareGroupInMessage(person:Person) {
    if (!group || busy) return;
    setBusy(true);
    try {
      const link = `${window.location.origin}/groups/${group.id}`;
      const ok = await action(`messages/${encodeURIComponent(person.id)}`,
        { body:`Take a look at ${group.name} on LinkedUp: ${link}` },`Group shared with ${person.name}`);
      if (ok) setGroupActionDialog(null);
    } finally { setBusy(false); }
  }

  async function sendInvitations(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!group || !selectedInvitees.length || busy) return;
    setBusy(true);
    try {
      const ok = await refreshAfter(`groups/${group.id}/invitations`,{ members:selectedInvitees },
        selectedInvitees.length === 1 ? 'Group invitation sent' : `${selectedInvitees.length} group invitations sent`);
      if (ok) setGroupActionDialog(null);
    } finally { setBusy(false); }
  }

  async function submitGroupReport(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!group || busy) return;
    setBusy(true);
    try {
      const ok = await refreshAfter(`groups/${group.id}/report`,{ reason:reportReason },'Group reported');
      if (ok) setGroupActionDialog(null);
    } finally { setBusy(false); }
  }

  let content;
  if (error) {
    content = <section className="card content-card">
      <p className="form-error" role="alert">{error}</p>
      <div className="button-row"><button className="button secondary" onClick={() => void load(selected)}>Try again</button>
        {selected && <button className="button secondary" onClick={() => open(null)}>Back to groups</button>}</div>
    </section>;
  } else if (selected && group && detail) {
    const membershipAction = group.membership === 'invited' || group.membership === 'none' ? 'join' : 'leave';
    const joinLabel = group.membership === 'invited' ? 'Accept invitation' :
      group.visibility === 'private' ? 'Request to join' : 'Join group';
    const leaveLabel = group.membership === 'pending' ? 'Cancel request' : 'Leave group';
    const joinMessage = group.membership === 'invited' || group.visibility === 'public' ? 'Joined group' : 'Membership request sent';
    const membership = (decision: 'join' | 'leave', message: string) =>
      run(`groups/${group.id}/membership`, { action: decision }, message);
    const visible = group.visibility === 'public' || isMember;
    const tabs = isMember ? manages ? ['Discussions', 'Members', 'Manage'] : ['Discussions', 'Members'] : ['Discussions'];
    const activeTab = tabs.includes(tab) ? tab : 'Discussions';
    content = <>
      <button className="text-link group-back" onClick={() => open(null)}><ArrowLeft size={17} />Back to groups</button>
      <section className="card group-detail-heading">
        <GroupCover group={group} />
        <div className="group-detail-body">
          <div className="group-detail-title">
            <div><h1>{group.name}</h1><p>{group.description}</p></div>
            <div className="group-membership-actions">
              {isOwner && <span className="status violet"><ShieldCheck size={15} /> Group owner</span>}
              {!isMember && <button className={`button ${membershipAction === 'join' ? 'primary' : 'secondary'}`} disabled={busy}
                onClick={() => void membership(membershipAction, membershipAction === 'join' ? joinMessage :
                  group.membership === 'pending' ? 'Request cancelled' : 'Left group')}>
                {membershipAction === 'join' ? joinLabel : leaveLabel}
              </button>}
              {group.membership === 'invited' && <button className="button secondary" disabled={busy}
                onClick={() => void membership('leave', 'Invitation declined')}>Decline invitation</button>}
              <button type="button" className="icon-btn group-overflow-trigger group-share-trigger" aria-label="Share group"
                title="Share group" onClick={() => openGroupAction('share')}><Share2 size={19} /></button>
              <div className="group-overflow-menu" ref={groupMenu}>
                <button type="button" className="icon-btn group-overflow-trigger" aria-label="Group actions" aria-expanded={groupMenuOpen}
                  onClick={() => setGroupMenuOpen(!groupMenuOpen)}><Ellipsis size={22} /></button>
                {groupMenuOpen && <div className="menu-panel" role="menu">
                  <button type="button" role="menuitem" onClick={() => void copyGroupLink(group.id)}><Link2 size={18} />{copied ? 'Link copied' : 'Copy group link'}</button>
                  {isMember && <button type="button" role="menuitem" onClick={() => openGroupAction('invite')}>
                    <UserPlus size={18} />Invite connections</button>}
                  {isMember && <button type="button" role="menuitem" onClick={() => { setGroupMenuOpen(false); router.push(`/groups/${group.id}?settings=personal`); }}>
                    <Settings2 size={18} />Group settings</button>}
                  <button type="button" role="menuitem" onClick={() => openGroupAction('report')}><Flag size={18} />Report group</button>
                  {isMember && <button type="button" role="menuitem" className="group-leave-action" disabled={isOwner || busy}
                    title={isOwner ? 'Transfer ownership before leaving this group.' : undefined} onClick={() => {
                      if (!window.confirm(`Leave ${group.name}?`)) return;
                      setGroupMenuOpen(false); void membership('leave','Left group');
                    }}><LogOut size={18} />Leave group</button>}
                </div>}
              </div>
            </div>
          </div>
          <div className="group-card-meta"><span className="status violet">{group.industry}</span>
            {group.location && <span className="group-location"><MapPin size={15} />{group.location}</span>}
            <span className="group-member-count"><UsersRound size={16} />{group.memberCount} {group.memberCount === 1 ? 'member' : 'members'}</span>
            {['pending', 'invited'].includes(group.membership) && <span className="status">{membershipLabels[group.membership]}</span>}
          </div>
        </div>
      </section>
      {visible ? <>
        {tabs.length > 1 && <FilterTabs values={tabs} current={activeTab} change={(next) => {
          setTab(next);
          if (next !== activeTab) void load(group.id);
        }} />}
        {activeTab === 'Discussions' && <>
          <div className="section-heading group-section-heading"><h2>Discussions</h2></div>
          {isMember && <section className="card group-post-composer" aria-label={`Create a post in ${group.name}`}>
            <div className="group-post-composer-start"><Avatar person={dashboard.me} size={43} />
              <button type="button" onClick={() => setPostComposer('text')}>Share something with {group.name}...</button>
            </div>
            <div className="group-post-composer-actions">
              <button type="button" onClick={() => setPostComposer('media')}><ImagePlus size={18} />Media</button>
              <button type="button" onClick={() => setPostComposer('poll')}><ChartNoAxesColumn size={18} />Poll</button>
              <button type="button" className="group-create-post" onClick={() => setPostComposer('text')}><Plus size={18} />Create post</button>
            </div>
          </section>}
          {detail.posts.length ? <div className="post-stack">{detail.posts.map((post) => <FeedPost key={post.id}
            post={post} dashboard={dashboard} action={refreshAfter} showPerson={showPerson} showReport={showReport}
            hideDiscussion={manages ? (id) => { if (!busy) void run(`groups/${group.id}/posts/${id}`, { action: 'hide' }, 'Discussion hidden'); } : undefined} />)}</div> :
            <Empty title="No discussions yet">{isMember ? 'Start the first conversation in this group.' : 'Discussions will appear here.'}</Empty>}
        </>}
        {activeTab === 'Members' && <section className="card content-card group-member-directory">
          <div className="group-member-directory-heading"><h2>Member directory</h2>
            <label className="group-member-search"><Search size={17} /><span className="sr-only">Search group members</span>
              <input value={memberQuery} onChange={(event) => setMemberQuery(event.target.value)} placeholder="Search members" /></label>
          </div>
          {visibleMembers.map((person) => <div className="group-person-row" key={person.id}>
            <MemberSummary person={person} />
            <div className="group-member-actions"><span className={`status ${person.role === 'member' ? '' : 'violet'}`}>{roles[person.role]}</span>
              {person.id !== dashboard.me.id && <button type="button" className="button secondary compact group-message-member"
                title={`Message ${person.name}`} onClick={() => router.push(`/messages?person=${encodeURIComponent(person.id)}`)}>
                <MessageCircle size={16} />Message</button>}
            </div>
            {manages && person.id !== dashboard.me.id && person.role !== 'owner' && <div className="group-row-actions">
              {isOwner && <button className="button secondary compact" disabled={busy}
                onClick={() => manageMember(person, person.role === 'admin' ? 'demote' : 'promote')}>{person.role === 'admin' ? 'Make member' : 'Make admin'}</button>}
              {isOwner && <button className="text-link" disabled={busy} onClick={() => manageMember(person, 'transfer')}>Transfer ownership</button>}
              {(person.role === 'member' || isOwner) && <button className="text-link" disabled={busy} onClick={() => manageMember(person, 'remove')}>Remove</button>}
            </div>}
          </div>)}
          {!visibleMembers.length && <p className="group-member-no-results">No members match “{memberQuery.trim()}”.</p>}
        </section>}
        {activeTab === 'Manage' && <div className="column-stack">
          <section className="card content-card group-member-directory"><div className="section-heading"><h2>Membership requests</h2>
            <span className="status violet">{detail.requests.length} pending</span></div>
            {detail.requests.length ? detail.requests.map((person) => <div className="group-person-row" key={person.id}>
              <MemberSummary person={person} note={`Requested ${day(person.requestedAt)}`} />
              <div className="group-row-actions"><button className="button secondary compact" disabled={busy} onClick={() => manageMember(person, 'decline')}>Decline</button>
                <button className="button primary compact" disabled={busy} onClick={() => manageMember(person, 'approve')}>Approve</button></div>
            </div>) : <p className="muted group-inline-empty">No pending requests.</p>}
          </section>
          <section className="card content-card"><h2>Hidden discussions</h2>
            {detail.hidden.length ? detail.hidden.map((post) => <div className="group-hidden-row" key={post.id}><div>
              <h3>{post.topic}</h3><p className="muted">{post.author}</p><p className="review-excerpt">{post.body}</p></div>
              <button className="button secondary compact" disabled={busy} onClick={() => void run(
                `groups/${group.id}/posts/${post.id}`, { action: 'restore' }, 'Discussion restored'
              )}>Restore</button></div>) : <p className="muted">No hidden discussions.</p>}
          </section>
        </div>}
      </> : <Empty title="Discussions are private">{group.membership === 'pending' ? 'A group admin will review your request.' :
        group.membership === 'invited' ? 'Accept your invitation to see the discussions and member directory.' : 'Request to join to see the discussions and member directory.'}</Empty>}
    </>;
  } else if (selected || !groups) {
    content = <p className="muted" role="status">Loading groups…</p>;
  } else {
    content = <>
      <div className="page-intro"><div><h1>Groups</h1><p>Find people in your field and share what you’re learning.</p></div>
        <button className="button primary" onClick={() => show('create')}><Plus size={18} /> Create a group</button></div>
      <div className="group-tools">
        <FilterTabs values={directoryTabs} current={directory} change={(next) => router.push(next === 'My groups' ? '/groups?tab=joined' : next === 'Invitations' ? '/groups?tab=invitations' : '/groups', { scroll: false })} />
        <label className="group-search"><Search size={18} /><span className="sr-only">Search groups</span><input
          placeholder="Search name or industry" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      </div>
      {listed?.length ? <div className="group-grid">{listed.map((item) => <GroupCard group={item} open={open} key={item.id} />)}</div> :
        <Empty title={lookup ? 'No matching groups' : directory === 'Invitations' ? 'No group invitations' :
          directory === 'My groups' ? 'You haven’t joined any groups' : 'No groups yet'}>
          {lookup ? 'Try searching for another industry or group name.' : directory === 'My groups' ? 'Find a group in Discover to get started.' : undefined}
        </Empty>}
    </>;
  }

  if (settingsPage && selected) return <GroupSettings groupId={selected} back={() => router.push(`/groups/${selected}`)} />;

  const pageContent = selected && group && detail ? <div className="group-detail-layout">
    <main className="group-detail-main">{content}</main>
    <GroupDetailSidebar dashboard={dashboard} groups={groups ?? []} currentGroup={group} openGroup={(groupId) => open(groupId || null)}
      openEvent={(eventId) => router.push(eventId ? `/events/${eventId}` : '/events')} openProfile={() => router.push('/profile')} />
  </div> : content;

  return <>{pageContent}{postComposer && group && <FeedComposer dashboard={dashboard} group={{ id: group.id, name: group.name }}
    initial={postComposer === 'media' ? 'media' : postComposer === 'poll' ? 'poll' : undefined} action={refreshAfter}
    close={() => setPostComposer(false)} />}{dialog && <Dialog title={dialog === 'create' ? 'Create a group' : 'Start a discussion'} close={() => show(null)} error={dialogError}
    className={dialog === 'create' ? 'group-create-dialog' : ''}>
    <form className={`field-form${dialog === 'create' ? ' group-create-form' : ''}`} onSubmit={save}>
      {dialog === 'create' ? <>
        <div className="group-create-content">
          <div className="group-branding-editor">
            <div className={`group-background-preview${backgroundPreview ? ' selected' : ''}`}
              style={backgroundPreview ? { backgroundImage: `url(${backgroundPreview})` } : undefined}>
              <label className="group-image-control" title="Add group background image"><ImagePlus size={18} /><span>{backgroundPreview ? 'Change cover' : 'Add cover'}</span>
                <input type="file" name="backgroundImage" accept="image/jpeg,image/png,image/webp"
                  onChange={(event) => preview(event.target.files?.[0],setBackgroundPreview)} /></label>
            </div>
            <div className={`group-profile-preview${profilePreview ? ' selected' : ''}`}
              style={profilePreview ? { backgroundImage: `url(${profilePreview})` } : undefined}>
              {!profilePreview && <UsersRound size={25} />}
              <label title="Add group profile image"><Camera size={17} /><span className="sr-only">Group profile image</span>
                <input type="file" name="profileImage" accept="image/jpeg,image/png,image/webp"
                  onChange={(event) => preview(event.target.files?.[0],setProfilePreview)} /></label>
            </div>
          </div>
          <p className="field-hint group-image-hint">JPG, PNG or WebP <span>Profile 2 MB · Cover 5 MB</span></p>
          <div className="group-create-fields">
            <label className="group-name-field">Group name<input autoFocus name="name" required maxLength={80} placeholder="Name your group" /></label>
            <label>Industry<input name="industry" placeholder="e.g. Design" required maxLength={60} /></label>
            <label>Location <small>Optional</small><input name="location" placeholder="e.g. Delhi or Remote" maxLength={120} /></label>
            <label className="group-description-field">Description<textarea name="description" rows={3} required maxLength={700}
              placeholder="Tell members what this group is about" /></label>
            <label className="group-visibility-field">Visibility<select name="visibility" aria-describedby="group-privacy">
              <option value="public">Public — anyone can view discussions</option>
              <option value="private">Private — members only</option></select></label>
            <p className="field-hint group-privacy-hint" id="group-privacy">People can discover both group types. Private content is visible after joining.</p>
          </div>
        </div>
      </> : <>
        <label>Topic<input autoFocus name="topic" required maxLength={140} /></label>
        <label>Post<textarea name="body" rows={5} required maxLength={3000} /></label>
      </>}
      <div className="dialog-footer"><button className="button secondary" type="button" onClick={() => show(null)}>Cancel</button>
        <button className="button primary" disabled={busy}>{dialog === 'create' ? 'Create group' : 'Publish discussion'}</button></div>
    </form>
  </Dialog>}{groupActionDialog === 'share' && group && <Dialog title="Share group" close={() => setGroupActionDialog(null)}
    error={dialogError} className="group-share-dialog">
    <div className="group-share-panel">
      <div className="group-share-summary"><GroupMark group={group} /><span><strong>{group.name}</strong><small>{group.industry} · {group.memberCount} {group.memberCount === 1 ? 'member' : 'members'}</small></span></div>
      <h3>Send in a message</h3>
      <label className="group-invite-search"><Search size={18} /><span className="sr-only">Search connections to share with</span>
        <input autoFocus value={shareQuery} onChange={(event) => setShareQuery(event.target.value)} placeholder="Search your connections" /></label>
      <div className="group-share-people">{shareConnections.map((person) => <div key={person.id}>
        <Avatar person={person} size={40} /><span><strong>{person.name}</strong><small>{person.headline || person.location || 'LinkedUp member'}</small></span>
        <button type="button" className="button secondary compact" disabled={busy} onClick={() => void shareGroupInMessage(person)}>
          <MessageCircle size={16} />Send</button>
      </div>)}
        {!shareConnections.length && <p className="group-invite-empty">{shareLookup ? 'No connections match your search.' : 'No connections are available.'}</p>}
      </div>
      <div className="group-share-copy"><span><Link2 size={18} /><span><strong>Copy link</strong><small>Share this group anywhere</small></span></span>
        <button type="button" className="button secondary compact" onClick={() => void copyGroupLink(group.id)}>{copied ? 'Copied' : 'Copy'}</button></div>
    </div>
  </Dialog>}{groupActionDialog === 'invite' && group && <Dialog title="Invite connections" close={() => setGroupActionDialog(null)}
    error={dialogError} className="group-invite-dialog">
    <form className="group-invite-connections" onSubmit={sendInvitations}>
      <p className="muted">Choose connections to invite to <strong>{group.name}</strong>.</p>
      <label className="group-invite-search"><Search size={18} /><span className="sr-only">Search connections</span>
        <input autoFocus value={inviteQuery} onChange={(event) => setInviteQuery(event.target.value)} placeholder="Search your connections" /></label>
      <div className="group-invite-filters">
        <label>Location<select value={inviteLocation} onChange={(event) => setInviteLocation(event.target.value)}>
          <option value="">All locations</option>{inviteLocations.map((location) => <option key={location}>{location}</option>)}
        </select></label>
        <label>Company<select value={inviteCompany} onChange={(event) => setInviteCompany(event.target.value)}>
          <option value="">All companies</option>{inviteCompanies.map((company) => <option key={company}>{company}</option>)}
        </select></label>
      </div>
      <div className="group-invite-selection-heading"><strong>{selectedInvitees.length} selected</strong>
        {selectedInvitees.length > 0 && <button type="button" className="text-link" onClick={() => setSelectedInvitees([])}>Clear</button>}</div>
      {selectedConnections.length > 0 && <div className="group-invite-chips" aria-label="Selected connections">{selectedConnections.map((person) =>
        <span key={person.id}><Avatar person={person} size={23} /><span>{person.name}</span><button type="button" aria-label={`Remove ${person.name}`}
          onClick={() => setSelectedInvitees((current) => current.filter((id) => id !== person.id))}><X size={14} /></button></span>)}</div>}
      <fieldset className="group-invite-picker"><legend className="sr-only">Select connections</legend>
        {visibleInvitees.map((person) => <label key={person.id}><input type="checkbox" checked={selectedInvitees.includes(person.id)}
          onChange={() => setSelectedInvitees((current) => current.includes(person.id)
            ? current.filter((id) => id !== person.id) : [...current,person.id])} />
          <Avatar person={person} size={40} /><span><strong>{person.name}</strong><small>{person.headline || 'LinkedUp member'}</small>
            {(person.company || person.location) && <small className="group-invite-context">{[person.company,person.location].filter(Boolean).join(' · ')}</small>}</span></label>)}
        {!visibleInvitees.length && <p className="group-invite-empty">{invitees.length
          ? 'No connections match these filters.' : 'All eligible connections are already members, pending, or invited.'}</p>}
      </fieldset>
      <div className="dialog-footer"><button type="button" className="button secondary" onClick={() => setGroupActionDialog(null)}>Cancel</button>
        <button className="button primary" disabled={busy || selectedInvitees.length === 0}><UserPlus size={17} />
          {busy ? 'Sending…' : `Send ${selectedInvitees.length || ''} invitation${selectedInvitees.length === 1 ? '' : 's'}`}</button></div>
    </form>
  </Dialog>}{groupActionDialog === 'report' && group && <Dialog title="Report group" close={() => setGroupActionDialog(null)} error={dialogError}>
    <form className="field-form group-report-dialog" onSubmit={submitGroupReport}>
      <p className="muted">Tell us why you are reporting <strong>{group.name}</strong>. The group will not be notified.</p>
      <label>Reason<select autoFocus value={reportReason} onChange={(event) => setReportReason(event.target.value)}>
        <option>Spam or misleading content</option><option>Harassment or hate</option><option>Fraud or impersonation</option>
        <option>Unsafe or prohibited content</option><option>Other</option></select></label>
      <div className="dialog-footer"><button type="button" className="button secondary" onClick={() => setGroupActionDialog(null)}>Cancel</button>
        <button className="button primary" disabled={busy}><Flag size={17} />{busy ? 'Submitting…' : 'Submit report'}</button></div>
    </form>
  </Dialog>}</>;
}

function MemberSummary({ person, note }: { person: Member; note?: string }) {
  return <div className="group-person-summary"><Avatar person={person} size={38} />
    <div><strong>{person.name}</strong>{(note || person.headline) && <small>{note || person.headline}</small>}</div>
  </div>;
}
