import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import type { PoolClient } from 'pg';
import { appOrigin, configuredStaffEmails, db, managedStaffRoles, staffRole, type ManagedStaffRole, type StaffAccount } from './database.js';
import { writePlatformAudit } from './platform-admin.js';

type Member = StaffAccount & { id:string; name:string };

async function transaction<T>(work:(client:PoolClient) => Promise<T>) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

const memberFields = 'id,name,email,"emailVerified","platformStaffAccess"';
const tokenHash = (token:string) => createHash('sha256').update(token).digest('hex');

async function activeMember(client:PoolClient, member:Member) {
  if (!member.emailVerified) throw new BadRequestException('The member must verify their email first.');
  const suspension = await client.query('SELECT 1 FROM platform_suspensions WHERE member_id=$1',[member.id]);
  if (suspension.rowCount) throw new ConflictException('Restore this account before granting staff access.');
}

export async function staffDirectory() {
  const [members,invitations] = await Promise.all([
    db.query<Member>(`SELECT ${memberFields} FROM "user" WHERE "platformStaffAccess"=ANY($1::text[])
      OR lower(email)=ANY($2::text[]) ORDER BY lower(name),id`,[managedStaffRoles,configuredStaffEmails]),
    db.query(`SELECT invitation.id,u.name,u.email,invitation.role,invitation.expires_at AS "expiresAt",
      CASE WHEN invitation.accepted_at IS NOT NULL THEN 'accepted' WHEN invitation.revoked_at IS NOT NULL THEN 'revoked'
        WHEN invitation.expires_at<=now() THEN 'expired' ELSE 'pending' END AS status
      FROM platform_staff_invitations invitation JOIN "user" u ON u.id=invitation.member_id
      ORDER BY invitation.id DESC LIMIT 50`)
  ]);
  return { members:members.rows.flatMap((member) => {
    const role = staffRole(member);
    return role ? [{ id:member.id,name:member.name,email:member.email,role }] : [];
  }), invitations:invitations.rows };
}

export async function inviteStaff(actor:string, email:string, role:ManagedStaffRole) {
  const token = randomBytes(32).toString('base64url');
  await transaction(async (client) => {
    const { rows:[member] } = await client.query<Member>(`SELECT ${memberFields} FROM "user" WHERE lower(email)=$1 FOR UPDATE`,[email.toLowerCase()]);
    if (!member) throw new NotFoundException('Choose an existing Linkedup Pro member.');
    await activeMember(client,member);
    if (staffRole(member)) throw new ConflictException('This member already has staff access.');
    await client.query(`UPDATE platform_staff_invitations SET revoked_at=now() WHERE member_id=$1
      AND accepted_at IS NULL AND revoked_at IS NULL`,[member.id]);
    await client.query(`INSERT INTO platform_staff_invitations(member_id,invited_by,role,token_hash,expires_at)
      VALUES($1,$2,$3,$4,now()+interval '7 days')`,[member.id,actor,role,tokenHash(token)]);
    await writePlatformAudit(client,actor,'invited staff member','member',member.id,`Invited to the ${role} role.`);
  });
  return { url:new URL('/admin/invite/'+token,appOrigin).href };
}

export async function acceptStaffInvitation(memberId:string, token:string) {
  return transaction(async (client) => {
    const { rows:[member] } = await client.query<Member>(`SELECT ${memberFields} FROM "user" WHERE id=$1 FOR UPDATE`,[memberId]);
    if (!member) throw new NotFoundException('This staff invitation is unavailable.');
    await activeMember(client,member);
    if (staffRole(member)) throw new ConflictException('This account already has staff access.');
    const { rows:[invitation] } = await client.query<{ role:ManagedStaffRole }>(`UPDATE platform_staff_invitations SET accepted_at=now()
      WHERE member_id=$1 AND token_hash=$2 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>now() RETURNING role`,
    [memberId,tokenHash(token)]);
    if (!invitation) throw new NotFoundException('This invitation is expired, revoked, or belongs to a different account.');
    await client.query('UPDATE "user" SET "platformStaffAccess"=$2 WHERE id=$1',[memberId,invitation.role]);
    await writePlatformAudit(client,memberId,'accepted staff invitation','member',memberId,`Accepted the ${invitation.role} role.`);
    return { ok:true };
  });
}

export async function revokeStaffInvitation(actor:string, id:number) {
  return transaction(async (client) => {
    const { rows:[invitation] } = await client.query<{ member_id:string }>(`UPDATE platform_staff_invitations SET revoked_at=now()
      WHERE id=$1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>now() RETURNING member_id`,[id]);
    if (!invitation) throw new NotFoundException('This invitation is no longer pending.');
    await writePlatformAudit(client,actor,'revoked staff invitation','member',invitation.member_id,'Cancelled the pending invitation.');
    return { ok:true };
  });
}

export async function changeStaffRole(actor:string, memberId:string, role:ManagedStaffRole | null, reason:string) {
  return transaction(async (client) => {
    const { rows:[member] } = await client.query<Member>(`SELECT ${memberFields} FROM "user" WHERE id=$1 FOR UPDATE`,[memberId]);
    const previous = member ? staffRole(member) : null;
    if (!previous) throw new NotFoundException('This member does not have an active staff role.');
    if (previous==='owner') throw new BadRequestException('The platform owner role is managed in deployment settings.');
    if (previous===role) return { ok:true };
    if (role) await activeMember(client,member);
    await client.query('UPDATE "user" SET "platformStaffAccess"=$2 WHERE id=$1',[memberId,role ?? 'revoked']);
    await writePlatformAudit(client,actor,role ? 'changed staff role' : 'revoked staff access','member',memberId,
      (role ? `${previous} → ${role}. ` : `${previous} access revoked. `)+reason);
    return { ok:true };
  });
}

export async function announcements() {
  return (await db.query(`SELECT a.id,a.title,a.body,u.name AS author,a.created_at AS "createdAt",
    a.published_at AS "publishedAt",a.archived_at AS "archivedAt" FROM platform_announcements a
    LEFT JOIN "user" u ON u.id=a.author_id ORDER BY a.id DESC LIMIT 50`)).rows;
}

export async function saveAnnouncement(actor:string, title:string, body:string) {
  return transaction(async (client) => {
    const { rows:[announcement] } = await client.query<{ id:number }>(`INSERT INTO platform_announcements(author_id,title,body)
      VALUES($1,$2,$3) RETURNING id`,[actor,title,body]);
    await writePlatformAudit(client,actor,'drafted announcement','announcement',String(announcement.id),title);
    return announcement;
  });
}

export async function editAnnouncement(actor:string, id:number, title:string, body:string) {
  return transaction(async (client) => {
    const updated = await client.query(`UPDATE platform_announcements SET title=$2,body=$3 WHERE id=$1
      AND published_at IS NULL AND archived_at IS NULL`,[id,title,body]);
    if (!updated.rowCount) throw new ConflictException('Only active drafts can be edited.');
    await writePlatformAudit(client,actor,'edited announcement','announcement',String(id),title);
    return { ok:true };
  });
}

export async function changeAnnouncement(actor:string, id:number, action:'publish' | 'archive') {
  return transaction(async (client) => {
    const { rows:[announcement] } = await client.query<{ title:string }>(action==='publish' ?
      'UPDATE platform_announcements SET published_at=now() WHERE id=$1 AND published_at IS NULL AND archived_at IS NULL RETURNING title' :
      'UPDATE platform_announcements SET archived_at=now() WHERE id=$1 AND archived_at IS NULL RETURNING title',[id]);
    if (!announcement) throw new ConflictException('This announcement is already updated. Refresh and try again.');
    await writePlatformAudit(client,actor,action==='publish' ? 'published announcement' : 'archived announcement',
      'announcement',String(id),announcement.title);
    return { ok:true };
  });
}

export async function liveAnnouncements() {
  return (await db.query(`SELECT id,title,body,published_at AS "publishedAt" FROM platform_announcements
    WHERE published_at IS NOT NULL AND archived_at IS NULL ORDER BY published_at DESC,id DESC LIMIT 3`)).rows;
}

export async function financeActivity() {
  const [totals,updates,payments] = await Promise.all([
    db.query(`SELECT live_mode AS live,
      count(*) FILTER (WHERE status IN ('active','trialing') AND period_end>now())::int AS active,
      count(*) FILTER (WHERE status IN ('past_due','unpaid'))::int AS "needsAttention"
      FROM billing_accounts WHERE subscription_id IS NOT NULL GROUP BY live_mode`),
    db.query(`SELECT event.id,COALESCE(member.name,company.name,'Former account') AS account,b.live_mode AS live,
      event.received_at AS "receivedAt" FROM billing_webhook_events event
      JOIN billing_accounts b ON b.id=event.account_id LEFT JOIN "user" member ON member.id=b.member_id
      LEFT JOIN professional_companies company ON company.id=b.company_id ORDER BY event.received_at DESC,event.id LIMIT 12`),
    db.query(`SELECT p.id,a.name AS campaign,c.name AS company,p.live,p.state,p.currency,
      COALESCE(p.paid_at,p.created_at) AS "activityAt" FROM ad_payments p JOIN ad_campaigns a ON a.id=p.campaign_id
      JOIN professional_companies c ON c.id=a.company_id ORDER BY COALESCE(p.paid_at,p.created_at) DESC,p.id LIMIT 12`)
  ]);
  return { totals:totals.rows,updates:updates.rows,payments:payments.rows };
}
