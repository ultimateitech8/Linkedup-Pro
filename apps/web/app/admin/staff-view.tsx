'use client';

import { useState } from 'react';
import { Copy, UserPlus } from 'lucide-react';
import { useApiMutation, useApiResource } from '../api-resource';
import { staffRoleLabels, type StaffRole } from '../admin-navigation';
import { Dialog } from '../components';
import { day } from '../data';

type StaffMember = { id:string; name:string; email:string; role:StaffRole };
type Invitation = { id:number; name:string; email:string; role:StaffRole; expiresAt:string; status:'pending'|'accepted'|'revoked'|'expired' };
type StaffList = { members:StaffMember[]; invitations:Invitation[] };

function RoleOptions() {
  return <><option value="moderator">Moderator</option><option value="operations">Operations admin</option><option value="finance">Finance admin</option></>;
}

export function StaffView() {
  const { snapshot,refresh } = useApiResource<StaffList>('admin/staff');
  const [invite,setInvite] = useState(false);
  const [member,setMember] = useState<StaffMember>();
  const [cancel,setCancel] = useState<Invitation>();
  const cancellation = useApiMutation();
  if (!snapshot) return <p role="status" className="muted">Loading management team…</p>;
  if ('error' in snapshot) return <p role="alert" className="form-error">{snapshot.error}</p>;
  const { members,invitations } = snapshot.data;
  return <div className="column-stack">
    <section className="card content-card">
      <div className="section-heading"><h2>Platform staff</h2><button type="button" className="button primary compact" onClick={() => setInvite(true)}>
        <UserPlus size={16} aria-hidden="true" /> Invite staff member</button></div>
      {members.map((item) => <article className="admin-row" key={item.id}><header>
        <div><h3>{item.name}</h3><small>{item.email}</small></div><span className="status violet">{staffRoleLabels[item.role]}</span>
      </header>{item.role!=='owner' && <button type="button" className="button secondary compact admin-row-action" onClick={() => setMember(item)}>Manage role</button>}</article>)}
    </section>
    <section className="card content-card"><h2>Staff invitations</h2>
      {invitations.length===0 && <p className="muted">No staff invitations yet.</p>}
      {invitations.map((item) => <article className="admin-row" key={item.id}><header>
        <div><h3>{item.name}</h3><small>{item.email} · {staffRoleLabels[item.role]}</small></div><span className="status admin-status-label">{item.status}</span>
      </header>{item.status==='pending' && <div className="admin-invite-actions"><p className="muted">Expires {day(item.expiresAt)}</p>
        <button type="button" className="button secondary compact" onClick={() => setCancel(item)}>Cancel invitation</button></div>}</article>)}
    </section>
    {invite && <InviteDialog close={() => setInvite(false)} refresh={refresh} />}
    {member && <RoleDialog member={member} close={() => setMember(undefined)} refresh={refresh} />}
    {cancel && <Dialog title="Cancel staff invitation" error={cancellation.error} close={() => setCancel(undefined)}>
      <p>{cancel.name} · {cancel.email}</p>
      <div className="dialog-footer"><button type="button" className="button secondary" onClick={() => setCancel(undefined)}>Back</button>
        <button type="button" className="button primary" disabled={cancellation.busy} onClick={async () => {
          if (await cancellation.save('admin/staff/invitations/'+cancel.id,{},'PATCH')) { setCancel(undefined);refresh(); }
        }}>Cancel invitation</button></div>
    </Dialog>}
  </div>;
}

function InviteDialog({ close,refresh }: { close:()=>void;refresh:()=>void }) {
  const mutation = useApiMutation();
  const [url,setUrl] = useState('');
  const [copied,setCopied] = useState(false);
  return <Dialog title={url ? 'Staff invitation created' : 'Invite a staff member'} error={mutation.error} close={close}>
    {url ? <div className="field-form"><p>Share this link with the invited member. The link expires after seven days.</p>
      <label>Invitation link<input readOnly value={url} onFocus={(event) => event.currentTarget.select()} /></label>
      <div className="button-row"><button type="button" className="button primary" onClick={async () => {
        try { await navigator.clipboard.writeText(url);setCopied(true); } catch { setCopied(false); }
      }}><Copy size={16} /> {copied ? 'Copied' : 'Copy link'}</button><button type="button" className="button secondary" onClick={close}>Done</button></div>
    </div> : <form className="field-form" onSubmit={async (event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const result = await mutation.save<{ url:string }>('admin/staff/invitations',{ email:form.get('email'),role:form.get('role') });
      if (result) { setUrl(result.url);refresh(); }
    }}>
      <label>Verified member email<input type="email" name="email" maxLength={254} required /></label>
      <label>Staff role<select name="role"><RoleOptions /></select></label>
      <div className="dialog-footer"><button type="button" className="button secondary" onClick={close}>Cancel</button>
        <button className="button primary" disabled={mutation.busy}>Create invitation</button></div>
    </form>}
  </Dialog>;
}

function RoleDialog({ member,close,refresh }: { member:StaffMember;close:()=>void;refresh:()=>void }) {
  const mutation = useApiMutation();
  return <Dialog title="Manage staff role" error={mutation.error} close={close}>
    <form className="field-form" onSubmit={async (event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const role = form.get('role');
      if (await mutation.save('admin/staff/'+encodeURIComponent(member.id),{ role:role==='remove' ? null : role,reason:form.get('reason') },'PATCH')) {
        refresh();close();
      }
    }}>
      <p>{member.name} · {member.email}</p>
      <label>Staff role<select name="role" defaultValue={member.role}><RoleOptions /><option value="remove">Revoke staff access</option></select></label>
      <label>Reason for the audit log<textarea name="reason" required minLength={3} maxLength={500} rows={3} /></label>
      <div className="dialog-footer"><button type="button" className="button secondary" onClick={close}>Cancel</button>
        <button className="button primary" disabled={mutation.busy}>Save access</button></div>
    </form>
  </Dialog>;
}
