'use client';

import { useEffect, useState } from 'react';
import { Bell, ChevronLeft, Eye, Flag, MessageCircle, Rss, ShieldCheck, UsersRound } from 'lucide-react';
import { useApiResource } from './api-resource';
import { api, day } from './data';

type Frequency = 'all'|'important'|'daily'|'weekly'|'none';
type Sorting = 'latest'|'popular'|'recommended';
type Preferences = {
  id:number; name:string; rules:string; membership:'active'; joinedAt:string; role:'owner'|'admin'|'member'; ownerId:string; ownerName:string;
  allowMemberMessages:boolean; allowMemberConnections:boolean; allowEventInvites:boolean; allowMentions:boolean;
  showMembershipProfile:boolean; showMembershipSearch:boolean; showInDirectory:boolean; showActivityProfile:boolean;
  notifyNewPosts:boolean; notifyComments:boolean; notifyAnnouncements:boolean; notifyMentions:boolean; notifyEvents:boolean; notifyActivity:boolean;
  notificationFrequency:Frequency; showInFeed:boolean; prioritizeContent:boolean; muted:boolean; defaultSort:Sorting;
};
type PreferenceKey = Exclude<keyof Preferences,'id'|'name'|'rules'|'membership'|'joinedAt'|'role'|'ownerId'|'ownerName'>;

const groups = [
  { title:'Messaging preferences', icon:MessageCircle, items:[
    ['allowMemberMessages','Allow messages from group members','Members can contact you through LinkedUp messaging.'],
    ['allowMemberConnections','Allow connection requests','Group members can send you connection requests.'],
    ['allowEventInvites','Allow event invitations','Members can invite you to relevant group events.'],
    ['allowMentions','Allow mentions','Members can mention you in group posts and comments.']
  ]},
  { title:'Privacy & visibility', icon:Eye, items:[
    ['showMembershipProfile','Display membership on my profile','Show this group in eligible profile sections.'],
    ['showMembershipSearch','Show membership in search results','Let relevant LinkedUp searches reference this membership.'],
    ['showInDirectory','Show my profile in the member directory','Group rules and platform privacy controls still apply.'],
    ['showActivityProfile','Display eligible group activity on my profile','Only activity allowed by group privacy rules can appear.']
  ]},
  { title:'Notification preferences', icon:Bell, items:[
    ['notifyNewPosts','New posts','Updates when members publish in this group.'],
    ['notifyComments','Comments & replies','Activity on your group posts and discussions.'],
    ['notifyAnnouncements','Group announcements','Important announcements from group admins.'],
    ['notifyMentions','Mentions','Alerts when a member mentions you.'],
    ['notifyEvents','Group events','Invitations, changes and reminders for group events.'],
    ['notifyActivity','Group activity updates','Periodic updates about relevant group activity.']
  ]}
] as const;

function Toggle({ checked, disabled, change }: { checked:boolean; disabled?:boolean; change:(value:boolean)=>void }) {
  return <button type="button" className="group-preference-toggle" role="switch" aria-checked={checked} disabled={disabled}
    onClick={() => change(!checked)}><span /></button>;
}

export function GroupSettings({ groupId, back }: { groupId:number; back:()=>void }) {
  const { snapshot,refresh } = useApiResource<Preferences>(`groups/${groupId}/preferences`);
  const [preferences,setPreferences] = useState<Preferences | null>(null);
  const [saving,setSaving] = useState<PreferenceKey | null>(null);
  const [message,setMessage] = useState('');
  const [error,setError] = useState('');
  const [rulesOpen,setRulesOpen] = useState(false);
  const [reportOpen,setReportOpen] = useState(false);
  const [reportReason,setReportReason] = useState('Spam or misleading content');
  useEffect(() => { if (snapshot && 'data' in snapshot) setPreferences(snapshot.data); },[snapshot]);
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(''),2200);
    return () => window.clearTimeout(timer);
  },[message]);

  async function update<K extends PreferenceKey>(key:K,value:Preferences[K]) {
    if (!preferences || saving) return;
    const previous = preferences;
    setPreferences({ ...preferences,[key]:value }); setSaving(key); setError('');
    try {
      const updated = await api<Preferences>(`groups/${groupId}/preferences`,{ method:'PATCH',body:JSON.stringify({ [key]:value }) });
      setPreferences(updated); setMessage('Preferences saved');
    } catch (failure) { setPreferences(previous); setError((failure as Error).message); }
    finally { setSaving(null); }
  }

  if (snapshot && 'error' in snapshot) return <section className="group-settings-page"><button className="text-link group-settings-back" onClick={back}>
    <ChevronLeft size={18} />Back to group</button><div className="card content-card"><p className="form-error">{snapshot.error}</p>
    <button className="button secondary" onClick={refresh}>Try again</button></div></section>;
  if (!snapshot || !preferences) return <section className="group-settings-page"><button className="text-link group-settings-back" onClick={back}>
    <ChevronLeft size={18} />Back to group</button><p className="muted">Loading group settings…</p></section>;

  return <section className="group-settings-page">
    <button className="text-link group-settings-back" onClick={back}><ChevronLeft size={18} />Back to group</button>
    <header className="group-settings-header"><div><span className="group-settings-kicker">Personal preferences</span>
      <h1>Group settings</h1><p>Manage how {preferences.name} appears and communicates with you.</p></div>
      <span className="group-settings-lock"><ShieldCheck size={17} />Only you can see these settings</span></header>
    {error && <p className="dialog-error group-settings-error" role="alert">{error}</p>}
    <div className="group-settings-grid">
      {groups.map(({ title,icon:Icon,items }) => <article className="card group-preference-card" key={title}>
        <div className="group-preference-heading"><span><Icon size={19} /></span><h2>{title}</h2></div>
        <div>{items.map(([key,label,description]) => <div className="group-preference-row" key={key}>
          <span><strong>{label}</strong><small>{description}</small></span>
          <Toggle checked={Boolean(preferences[key])} disabled={Boolean(saving)} change={(value) => void update(key,value)} />
        </div>)}</div>
        {title === 'Notification preferences' && <label className="group-preference-select">Notification frequency
          <select value={preferences.notificationFrequency} disabled={Boolean(saving)}
            onChange={(event) => void update('notificationFrequency',event.target.value as Frequency)}>
            <option value="all">All Notifications</option><option value="important">Important Updates Only</option>
            <option value="daily">Daily Digest</option><option value="weekly">Weekly Digest</option><option value="none">None</option>
          </select><small>Digest delivery is grouped by your selected schedule.</small></label>}
      </article>)}

      <article className="card group-preference-card">
        <div className="group-preference-heading"><span><Rss size={19} /></span><h2>Feed preferences</h2></div>
        <div className="group-preference-row"><span><strong>Show group posts in Home Feed</strong><small>Include eligible posts from this group in your feed.</small></span>
          <Toggle checked={preferences.showInFeed} disabled={Boolean(saving)} change={(value) => void update('showInFeed',value)} /></div>
        <div className="group-preference-row"><span><strong>Prioritize group content</strong><small>Rank relevant posts from this group higher.</small></span>
          <Toggle checked={preferences.prioritizeContent} disabled={Boolean(saving)} change={(value) => void update('prioritizeContent',value)} /></div>
        <div className="group-preference-row"><span><strong>Mute group</strong><small>Stop feed and notification updates without leaving.</small></span>
          <Toggle checked={preferences.muted} disabled={Boolean(saving)} change={(value) => void update('muted',value)} /></div>
        <label className="group-preference-select">Default post sorting<select value={preferences.defaultSort} disabled={Boolean(saving)}
          onChange={(event) => void update('defaultSort',event.target.value as Sorting)}>
          <option value="latest">Latest</option><option value="popular">Popular</option><option value="recommended">Recommended</option>
        </select><small>Controls the initial order of posts on this group page.</small></label>
      </article>

      <article className="card group-preference-card group-membership-card">
        <div className="group-preference-heading"><span><UsersRound size={19} /></span><h2>Membership management</h2></div>
        <dl className="group-membership-summary"><div><dt>Status</dt><dd>Active member</dd></div><div><dt>Joined</dt><dd>{day(preferences.joinedAt)}</dd></div>
          <div><dt>Role</dt><dd>{preferences.role[0].toUpperCase()+preferences.role.slice(1)}</dd></div></dl>
        {rulesOpen && <div className="group-rules-panel"><strong>Group rules</strong><p>{preferences.rules}</p></div>}
        {reportOpen && <form className="group-report-form" onSubmit={async (event) => { event.preventDefault(); setError('');
          try { await api(`groups/${groupId}/report`,{ method:'POST',body:JSON.stringify({ reason:reportReason }) }); setReportOpen(false); setMessage('Report submitted'); }
          catch (failure) { setError((failure as Error).message); } }}>
          <label>Reason<select value={reportReason} onChange={(event) => setReportReason(event.target.value)}>
            <option>Spam or misleading content</option><option>Harassment or hate</option><option>Fraud or impersonation</option><option>Other</option>
          </select></label><div className="button-row"><button type="button" className="button secondary compact" onClick={() => setReportOpen(false)}>Cancel</button>
            <button className="button primary compact">Submit report</button></div></form>}
        <div className="group-membership-links">
          <button type="button" onClick={() => setRulesOpen(!rulesOpen)}>{rulesOpen ? 'Hide group rules' : 'View group rules'}</button>
          <button type="button" onClick={() => window.location.assign(`/messages?person=${encodeURIComponent(preferences.ownerId)}`)}>Contact {preferences.ownerName}</button>
          <button type="button" onClick={() => setReportOpen(!reportOpen)}><Flag size={16} />Report group</button>
        </div>
      </article>
    </div>
    {message && <div className="preferences-saved-toast" role="status">{message}</div>}
  </section>;
}
