import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Request } from 'express';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { positiveId, requireMemberSession } from './access.js';
import { db, isDemoAdmin, isLearningInstructor, staffRole, type LearningInstructorAccount, type PlatformStaffRole, type StaffAccount } from './database.js';
import { disconnectMember, notifyMember } from './realtime.js';
import { openJob } from './job-visibility.js';
import { transaction } from './transaction.js';

export const reportKinds = z.enum(['member','job','campaign','company','event','service','course','credential']);
type ReportKind = z.output<typeof reportKinds>;
export const reportFields = z.object({
  reason: z.enum(['Spam','Fraud or impersonation','Misleading listing','Harassment','Policy violation','Other']),
  detail: z.string().trim().max(1000).default('')
});

export const staffPermissions = {
  owner: ['overview','review','moderation','members','companies','jobs','learning','campaigns','subscriptions','announcements','audit','staff'],
  operations: ['overview','review','moderation','members','companies','jobs','learning','campaigns','announcements','audit'],
  moderator: ['review','moderation','jobs','campaigns'],
  finance: ['subscriptions']
} as const;
export type StaffPermission = typeof staffPermissions.owner[number];

export function canManage(role:PlatformStaffRole, permission:StaffPermission) {
  return (staffPermissions[role] as readonly StaffPermission[]).includes(permission);
}

export async function staffSession(request: Request) {
  const session = await requireMemberSession(request);
  const role = staffRole(session.user);
  if (!role) throw new ForbiddenException('Platform staff access is required.');
  return { ...session, role };
}

export function staffVerification({ user, session }: Awaited<ReturnType<typeof staffSession>>) {
  if (isDemoAdmin(user)) return 'ready' as const;
  if (!user.twoFactorEnabled) return 'setup' as const;
  return session.staffFactorVerified ? 'ready' as const : 'verify' as const;
}

export async function verifiedStaff(request:Request) {
  const staff = await staffSession(request);
  if (staffVerification(staff) !== 'ready') throw new ForbiddenException({
    code: 'STAFF_2FA_REQUIRED', message: 'Sign in with two-step verification to access administration.'
  });
  return staff;
}

export async function platformStaff(request: Request, permission:StaffPermission = 'moderation') {
  const staff = await verifiedStaff(request);
  if (!canManage(staff.role,permission)) throw new ForbiddenException('Your staff role cannot access this section.');
  return staff.user;
}

const availableTargets: Record<ReportKind,string> = {
  member: 'SELECT u.id FROM "user" u WHERE u.id=$2 AND u.id<>$1',
  company: 'SELECT c.id::text FROM professional_companies c WHERE c.id::text=$2 AND c.owner_id<>$1',
  job: `SELECT j.id::text FROM jobs j WHERE j.id::text=$2 AND ${openJob}`,
  campaign: `SELECT a.id::text FROM ad_campaigns a WHERE a.id::text=$2 AND
    EXISTS(SELECT 1 FROM ad_deliveries d WHERE d.campaign_id=a.id AND d.viewer_id=$1)`,
  event: `SELECT e.id::text FROM professional_events e WHERE e.id::text=$2 AND e.host_id<>$1`,
  service: `SELECT s.id::text FROM service_offerings s JOIN service_providers p ON p.id=s.provider_id
    WHERE s.id::text=$2 AND p.owner_id<>$1 AND s.active`,
  course: `SELECT c.id::text FROM learning_courses c WHERE c.id::text=$2 AND c.published_at IS NOT NULL AND c.instructor_id IS DISTINCT FROM $1`,
  credential: `SELECT e.certificate_id::text FROM learning_enrollments e WHERE e.certificate_id::text=$2 AND e.user_id<>$1
      AND e.credential_hidden_at IS NULL AND (e.public_share OR e.profile_visible)
    UNION ALL SELECT p.certificate_id::text FROM learning_path_members p WHERE p.certificate_id::text=$2 AND p.user_id<>$1
      AND p.credential_hidden_at IS NULL AND (p.public_share OR p.profile_visible)`
};

export async function reportToPlatform(member: string, kind: ReportKind, id: string, report: z.output<typeof reportFields>) {
  const { rows: [result] } = await db.query(`WITH target AS (${availableTargets[kind]}),
    inserted AS (INSERT INTO platform_reports(reporter_id,kind,target_id,reason,detail)
      SELECT $1,$3,$2,$4,$5 FROM target ON CONFLICT DO NOTHING)
    SELECT EXISTS(SELECT 1 FROM target) AS found`, [member,id,kind,report.reason,report.detail]);
  if (!result.found) throw new NotFoundException('This item is unavailable to report.');
  return { ok: true };
}

export async function writePlatformAudit(client: PoolClient, actor: string, action: string, kind: string, id: string, reason: string) {
  await client.query('INSERT INTO platform_audit(actor_id,action,target_type,target_id,reason) VALUES($1,$2,$3,$4,$5)',
    [actor,action,kind,id,reason]);
}

export async function platformOverview() {
  const [{ rows: [result] },audit] = await Promise.all([db.query(`SELECT
    (SELECT count(*)::int FROM "user") AS members,
    (SELECT count(*)::int FROM platform_suspensions) AS suspended,
    (SELECT count(*)::int FROM jobs j WHERE ${openJob}) AS "openJobs",
    (SELECT count(*)::int FROM ad_campaigns WHERE review_status='pending' AND state='active') AS "queuedAds",
    (SELECT count(*)::int FROM platform_reports WHERE reviewed_at IS NULL) AS "platformReports",
    ((SELECT count(*) FROM post_reports WHERE reviewed_at IS NULL)
      +(SELECT count(*) FROM message_reports WHERE reviewed_at IS NULL))::int AS "contentReports",
    (SELECT count(*)::int FROM billing_accounts WHERE status IN ('active','trialing') AND period_end>now()) AS subscriptions,
    (SELECT count(*)::int FROM connected_integrations WHERE revoked_at IS NULL AND expires_at>now()) AS integrations,
    (SELECT count(*)::int FROM company_ownership_claims WHERE status='review') AS "companyClaims",
    (SELECT count(*)::int FROM learning_courses c WHERE c.published_at IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM learning_courses newer WHERE newer.previous_version_id=c.id AND newer.published_at IS NOT NULL
    )) AS "publishedCourses",
    now() AS "databaseTime"`),platformDirectory('audit','',1)]);
  return { ...result, reports:result.platformReports+result.contentReports, uptime:Math.floor(process.uptime()),recentActions:audit.items.slice(0,5) };
}

export async function reviewQueue() {
  const [reports, campaigns, signals] = await Promise.all([
    db.query(`SELECT r.id,r.kind,r.target_id AS "targetId",r.reason,r.detail,r.created_at AS "createdAt",
      reporter.name AS reporter,
      COALESCE(member.name,job.title,ad.name,company.name,event.title,'Unavailable') AS target
      FROM platform_reports r LEFT JOIN "user" reporter ON reporter.id=r.reporter_id
      LEFT JOIN "user" member ON r.kind='member' AND member.id=r.target_id
      LEFT JOIN jobs job ON r.kind='job' AND job.id::text=r.target_id
      LEFT JOIN ad_campaigns ad ON r.kind='campaign' AND ad.id::text=r.target_id
      LEFT JOIN professional_companies company ON r.kind='company' AND company.id::text=r.target_id
      LEFT JOIN professional_events event ON r.kind='event' AND event.id::text=r.target_id
      WHERE r.reviewed_at IS NULL ORDER BY r.id LIMIT 100`),
    db.query(`SELECT a.id,a.name,c.name AS company,a.headline,
      CASE WHEN a.format='Sponsored post' THEN left(p.body,1400) ELSE a.body END AS body,
      a.objective,a.destination,a.created_at AS "createdAt",a.image IS NOT NULL AS "hasImage",
      COALESCE(j.title,'') AS job
      FROM ad_campaigns a JOIN professional_companies c ON c.id=a.company_id LEFT JOIN posts p ON p.id=a.post_id
      LEFT JOIN jobs j ON j.id=a.job_id
      WHERE a.review_status='pending' AND a.state='active' ORDER BY a.id LIMIT 100`),
    db.query(`SELECT u.id,u.name,'Multiple recent account reports' AS signal,count(*)::int AS count
      FROM platform_reports r JOIN "user" u ON u.id=r.target_id AND r.kind='member'
      WHERE r.reviewed_at IS NULL AND r.created_at>now()-interval '7 days' GROUP BY u.id HAVING count(*)>=2
      UNION ALL SELECT u.id,u.name,'Repeated post text in the last 24 hours',max(repeats)::int
      FROM (SELECT author_id,count(*) AS repeats FROM posts WHERE created_at>now()-interval '24 hours'
        AND char_length(btrim(body))>=35 AND group_id IS NULL AND event_id IS NULL AND company_id IS NULL
        AND hidden_at IS NULL GROUP BY author_id,lower(btrim(body)) HAVING count(*)>=3) d
      JOIN "user" u ON u.id=d.author_id GROUP BY u.id ORDER BY count DESC LIMIT 45`)
  ]);
  return { reports: reports.rows, campaigns: campaigns.rows, signals: signals.rows };
}

const like = (fields: string) => `($1='' OR strpos(lower(${fields}),lower($1))>0)`;
export const adminDirectories = ['members','companies','jobs','campaigns','subscriptions','audit','learning'] as const;
export type AdminDirectory = typeof adminDirectories[number];
export async function platformDirectory(tab: AdminDirectory, q: string, page: number, size = 30) {
  const tables = {
    members: `SELECT u.id,u.name,u.email,u."emailVerified",u."learningInstructorAccess",u."createdAt" AS "createdAt",
      u."platformStaffAccess",s.created_at AS "suspendedAt",s.reason FROM "user" u LEFT JOIN platform_suspensions s ON s.member_id=u.id
      WHERE ${like("concat_ws(' ',u.name,u.email,u.id)")} ORDER BY u."createdAt" DESC,u.id`,
    companies: `SELECT c.id,c.name,c.slug,c.industry,c.headquarters,u.name AS owner,v.verified_at AS "verifiedAt",
      (SELECT count(*)::int FROM jobs j WHERE j.company_id=c.id AND ${openJob}) AS "openJobs"
      FROM professional_companies c JOIN "user" u ON u.id=c.owner_id LEFT JOIN company_verifications v ON v.company_id=c.id
      WHERE ${like("concat_ws(' ',c.name,c.industry,c.headquarters,u.name)")} ORDER BY lower(c.name),c.id`,
    jobs: `SELECT j.id,j.title,COALESCE(c.name,j.company) AS company,j.closed,j.moderation_hidden_at AS "hiddenAt",j.created_at AS "createdAt",
      j.publication_status AS "publicationStatus",j.publication_note AS reason
      FROM jobs j LEFT JOIN professional_companies c ON c.id=j.company_id WHERE ${like("concat_ws(' ',j.title,c.name,j.company)")}
      ORDER BY j.id DESC`,
    campaigns: `SELECT a.id,a.name,c.name AS company,a.state,a.review_status AS review,a.review_reason AS reason,a.created_at AS "createdAt"
      FROM ad_campaigns a JOIN professional_companies c ON c.id=a.company_id WHERE ${like("concat_ws(' ',a.name,c.name)")}
      ORDER BY a.id DESC`,
    subscriptions: `SELECT b.id,COALESCE(u.name,c.name,'Unknown') AS name,b.plan_id AS plan,b.status,b.live_mode AS live,
      b.period_end AS "periodEnd",b.cancel_at AS "cancelAt"
      FROM billing_accounts b LEFT JOIN "user" u ON u.id=b.member_id LEFT JOIN professional_companies c ON c.id=b.company_id
      WHERE b.subscription_id IS NOT NULL AND ${like("concat_ws(' ',u.name,c.name,b.plan_id,b.status)")} ORDER BY b.period_end DESC NULLS LAST,b.id`,
    learning: `SELECT c.id,c.title,u.name AS "instructorName",c.category,c.published_at AS "publishedAt",c.moderation_hidden_at AS "hiddenAt",
      (SELECT count(*)::int FROM learning_enrollments e WHERE e.course_id=c.id) AS enrollments
      FROM learning_courses c LEFT JOIN "user" u ON u.id=c.instructor_id
      WHERE ${like("concat_ws(' ',c.title,u.name,c.category)")} ORDER BY c.published_at DESC NULLS LAST,c.id DESC`,
    audit: `SELECT a.id,COALESCE(staff.name,'Former staff member') AS actor,a.action,a.target_type AS "targetType",a.target_id AS "targetId",
      member.name AS "targetName",a.reason,a.created_at AS "createdAt"
      FROM platform_audit a LEFT JOIN "user" staff ON staff.id=a.actor_id
      LEFT JOIN "user" member ON a.target_type='member' AND member.id=a.target_id
      WHERE ${like("concat_ws(' ',staff.name,member.name,a.action,a.target_type,a.target_id,a.reason)")} ORDER BY a.id DESC`
  };
  const { rows } = await db.query(tables[tab]+' LIMIT $3 OFFSET $2', [q,(page-1)*size,size+1]);
  const items = rows.slice(0,size);
  return { items: tab==='members' ? items.map(({ emailVerified,learningInstructorAccess,platformStaffAccess,...member }) => ({
    ...member,verified:emailVerified,instructor:isLearningInstructor({ email:member.email,emailVerified,learningInstructorAccess }),
    staffRole:staffRole({ email:member.email,emailVerified,platformStaffAccess })
  })) : items, more: rows.length>size };
}

export const reviewInput = z.object({
  kind: z.enum(['member','job','campaign','report']), target: z.string().trim().min(1).max(128),
  decision: z.enum(['suspend','restore','hide','approve','reject','dismiss','grant-instructor','revoke-instructor']),
  reason: z.string().trim().min(3).max(500)
});
type Review = z.output<typeof reviewInput>;

export async function actOnPlatform(actor: string, review: Review, full: boolean) {
  const effect = await transaction((client) => applyPlatformAction(client,actor,review,full));
  effect?.();
  return { ok: true };
}

export async function applyPlatformAction(client: PoolClient, actor: string, review: Review, full: boolean) {
  const { kind,target,decision,reason } = review;
  const instructorChange = kind==='member' && (decision==='grant-instructor' || decision==='revoke-instructor');
  let changedMember: string | undefined;
  if (kind==='report' && decision==='dismiss') {
    const id = positiveId.safeParse(target);
    if (!id.success || !(await client.query(`UPDATE platform_reports SET reviewed_at=now(),reviewed_by=$2
      WHERE id=$1 AND reviewed_at IS NULL`, [id.data,actor])).rowCount) throw new NotFoundException('This report is unavailable.');
  } else if (instructorChange) {
    if (!full) throw new ForbiddenException('A platform administrator is required to manage instructor access.');
    const { rows:[member] } = await client.query<LearningInstructorAccount>(
      'SELECT email,"emailVerified","learningInstructorAccess" FROM "user" WHERE id=$1 FOR UPDATE',[target]);
    if (!member) throw new NotFoundException('This member is unavailable.');
    const grant = decision==='grant-instructor';
    if (grant) {
      if (!member.emailVerified) throw new BadRequestException('The member must verify their email before receiving instructor access.');
      const suspension = await client.query('SELECT 1 FROM platform_suspensions WHERE member_id=$1',[target]);
      if (suspension.rowCount) throw new BadRequestException('Restore this account before granting instructor access.');
    }
    if (member.learningInstructorAccess===grant) {
      return;
    }
    await client.query('UPDATE "user" SET "learningInstructorAccess"=$2 WHERE id=$1',[target,grant]);
  } else if (kind==='member' && (decision==='suspend' || decision==='restore')) {
    if (!full) throw new ForbiddenException('A platform administrator is required for account restrictions.');
    const { rows: [member] } = await client.query<StaffAccount & { id:string }>(
      'SELECT id,email,"emailVerified","platformStaffAccess" FROM "user" WHERE id=$1 FOR UPDATE', [target]);
    if (!member) throw new NotFoundException('This member is unavailable.');
    if (member.id===actor || staffRole(member)) throw new ForbiddenException('Remove staff access before suspending this member.');
    if (decision==='suspend') {
      const suspended = await client.query(`INSERT INTO platform_suspensions(member_id,moderator_id,reason) VALUES($1,$2,$3)
        ON CONFLICT(member_id) DO NOTHING`, [target,actor,reason]);
      if (!suspended.rowCount) throw new ConflictException('This member is already suspended.');
      await client.query('DELETE FROM "session" WHERE "userId"=$1', [target]);
      await client.query('UPDATE connected_integrations SET revoked_at=now() WHERE owner_id=$1 AND revoked_at IS NULL', [target]);
    } else {
      if (!(await client.query('DELETE FROM platform_suspensions WHERE member_id=$1', [target])).rowCount)
        throw new ConflictException('This member already has access.');
    }
    changedMember = member.id;
  } else if (kind==='job' && (decision==='hide' || decision==='restore')) {
    const id = positiveId.safeParse(target);
    const { rows: [job] } = id.success ? await client.query(`UPDATE jobs SET moderation_hidden_at=CASE WHEN $2 THEN now() END
      WHERE id=$1 AND (moderation_hidden_at IS NULL)=$2 RETURNING owner_id,title`,[id.data,decision==='hide']) : { rows: [] };
    if (!job) throw new NotFoundException('This job is unavailable.');
    await client.query(`INSERT INTO notifications(user_id,message,category,job_id) VALUES($1,$2,'Jobs',$3)`,
      [job.owner_id, `${job.title}: listing ${decision==='hide' ? 'hidden' : 'restored'} by moderation.`,id.data]);
    changedMember = job.owner_id;
  } else if (kind==='campaign' && (decision==='approve' || decision==='reject')) {
    const id = positiveId.safeParse(target);
    const { rows: [campaign] } = id.success ? await client.query(`UPDATE ad_campaigns a SET review_status=$2,review_reason=$3
      FROM professional_companies c WHERE a.id=$1 AND a.company_id=c.id AND a.state IN ('active','paused') AND a.review_status IS DISTINCT FROM $2
      RETURNING c.owner_id,a.name`, [id.data,decision==='approve' ? 'approved' : 'rejected',reason]) : { rows: [] };
    if (!campaign) throw new NotFoundException('This campaign is unavailable for review.');
    await client.query("INSERT INTO notifications(user_id,message,category) VALUES($1,$2,'Campaigns')",
      [campaign.owner_id,`${campaign.name}: campaign ${decision==='approve' ? 'approved' : 'rejected'} by moderation.`]);
    changedMember = campaign.owner_id;
  } else {
    throw new BadRequestException('Choose an available review action.');
  }
  if (!instructorChange && kind!=='report' && decision!=='restore') await client.query(`UPDATE platform_reports SET reviewed_at=now(),reviewed_by=$3
    WHERE kind=$1 AND target_id=$2 AND reviewed_at IS NULL`, [kind,target,actor]);
  await writePlatformAudit(client,actor,decision,kind,target,reason);
  return changedMember ? () => {
    if (kind==='member' && decision==='suspend') disconnectMember(changedMember!);
    else notifyMember(changedMember!);
  } : undefined;
}
