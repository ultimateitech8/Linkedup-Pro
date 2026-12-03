import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Request } from 'express';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { positiveId, requireMemberSession } from './access.js';
import { db, isModerator, isPlatformAdmin } from './database.js';
import { disconnectMember, notifyMember } from './realtime.js';

export const reportKinds = z.enum(['member','job','campaign','company','event']);
type ReportKind = z.output<typeof reportKinds>;
export const reportFields = z.object({
  reason: z.enum(['Spam','Fraud or impersonation','Misleading listing','Harassment','Policy violation','Other']),
  detail: z.string().trim().max(1000).default('')
});

export async function staffSession(request: Request, full = false) {
  const session = await requireMemberSession(request);
  const { user } = session;
  if (!(full ? isPlatformAdmin(user) : isModerator(user))) throw new ForbiddenException('Platform staff access is required.');
  return session;
}

export function staffVerification({ user, session }: Awaited<ReturnType<typeof staffSession>>) {
  if (!user.twoFactorEnabled) return 'setup' as const;
  return session.staffFactorVerified ? 'ready' as const : 'verify' as const;
}

export async function platformStaff(request: Request, full = false) {
  const staff = await staffSession(request,full);
  if (staffVerification(staff) !== 'ready') throw new ForbiddenException({
    code: 'STAFF_2FA_REQUIRED', message: 'Sign in with two-step verification to access administration.'
  });
  return staff.user;
}

const jobState = "(j.closed OR j.moderation_hidden_at IS NOT NULL)";
const availableTargets: Record<ReportKind,string> = {
  member: 'SELECT u.id FROM "user" u WHERE u.id=$2 AND u.id<>$1',
  company: 'SELECT c.id::text FROM professional_companies c WHERE c.id::text=$2 AND c.owner_id<>$1',
  job: `SELECT j.id::text FROM jobs j WHERE j.id::text=$2 AND NOT ${jobState}`,
  campaign: `SELECT a.id::text FROM ad_campaigns a WHERE a.id::text=$2 AND
    EXISTS(SELECT 1 FROM ad_deliveries d WHERE d.campaign_id=a.id AND d.viewer_id=$1)`,
  event: `SELECT e.id::text FROM professional_events e WHERE e.id::text=$2 AND e.host_id<>$1`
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
  const { rows: [result] } = await db.query(`SELECT
    (SELECT count(*)::int FROM "user") AS members,
    (SELECT count(*)::int FROM platform_suspensions) AS suspended,
    (SELECT count(*)::int FROM jobs j WHERE NOT ${jobState}) AS "openJobs",
    (SELECT count(*)::int FROM ad_campaigns WHERE review_status='pending' AND state='active') AS "queuedAds",
    ((SELECT count(*) FROM platform_reports WHERE reviewed_at IS NULL)
      +(SELECT count(*) FROM post_reports WHERE reviewed_at IS NULL)
      +(SELECT count(*) FROM message_reports WHERE reviewed_at IS NULL))::int AS reports,
    (SELECT count(*)::int FROM billing_accounts WHERE status IN ('active','trialing') AND period_end>now()) AS subscriptions,
    (SELECT count(*)::int FROM connected_integrations WHERE revoked_at IS NULL AND expires_at>now()) AS integrations,
    now() AS "databaseTime"`);
  return { ...result, uptime: Math.floor(process.uptime()) };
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
export async function platformDirectory(tab: 'members'|'jobs'|'campaigns'|'subscriptions'|'audit', q: string, page: number) {
  const tables = {
    members: `SELECT u.id,u.name,u.email,u."emailVerified" AS verified,u."createdAt" AS "createdAt",
      s.created_at AS "suspendedAt",s.reason FROM "user" u LEFT JOIN platform_suspensions s ON s.member_id=u.id
      WHERE ${like("concat_ws(' ',u.name,u.email)")} ORDER BY u."createdAt" DESC,u.id`,
    jobs: `SELECT j.id,j.title,COALESCE(c.name,j.company) AS company,j.closed,j.moderation_hidden_at AS "hiddenAt",j.created_at AS "createdAt"
      FROM jobs j LEFT JOIN professional_companies c ON c.id=j.company_id WHERE ${like("concat_ws(' ',j.title,c.name,j.company)")}
      ORDER BY j.id DESC`,
    campaigns: `SELECT a.id,a.name,c.name AS company,a.state,a.review_status AS review,a.review_reason AS reason,a.created_at AS "createdAt"
      FROM ad_campaigns a JOIN professional_companies c ON c.id=a.company_id WHERE ${like("concat_ws(' ',a.name,c.name)")}
      ORDER BY a.id DESC`,
    subscriptions: `SELECT b.id,COALESCE(u.name,c.name,'Unknown') AS name,b.plan_id AS plan,b.status,b.live_mode AS live,
      b.period_end AS "periodEnd",b.cancel_at AS "cancelAt"
      FROM billing_accounts b LEFT JOIN "user" u ON u.id=b.member_id LEFT JOIN professional_companies c ON c.id=b.company_id
      WHERE b.subscription_id IS NOT NULL AND ${like("concat_ws(' ',u.name,c.name,b.plan_id,b.status)")} ORDER BY b.period_end DESC NULLS LAST,b.id`,
    audit: `SELECT a.id,COALESCE(u.name,'Former staff member') AS actor,a.action,a.target_type AS "targetType",a.target_id AS "targetId",
      a.reason,a.created_at AS "createdAt" FROM platform_audit a LEFT JOIN "user" u ON u.id=a.actor_id
      WHERE ${like("concat_ws(' ',u.name,a.action,a.target_type,a.target_id,a.reason)")} ORDER BY a.id DESC`
  };
  const { rows } = await db.query(tables[tab]+' LIMIT 31 OFFSET $2', [q,(page-1)*30]);
  return { items: rows.slice(0,30), more: rows.length>30 };
}

export const reviewInput = z.object({
  kind: z.enum(['member','job','campaign','report']), target: z.string().trim().min(1).max(128),
  decision: z.enum(['suspend','restore','hide','approve','reject','dismiss']),
  reason: z.string().trim().min(3).max(500)
});
type Review = z.output<typeof reviewInput>;

export async function actOnPlatform(actor: string, review: Review, full: boolean) {
  const { kind,target,decision,reason } = review;
  const client = await db.connect();
  let changedMember: string | undefined;
  try {
    await client.query('BEGIN');
    if (kind==='report' && decision==='dismiss') {
      const id = positiveId.safeParse(target);
      if (!id.success || !(await client.query(`UPDATE platform_reports SET reviewed_at=now(),reviewed_by=$2
        WHERE id=$1 AND reviewed_at IS NULL`, [id.data,actor])).rowCount) throw new NotFoundException('This report is unavailable.');
    } else if (kind==='member' && (decision==='suspend' || decision==='restore')) {
      if (!full) throw new ForbiddenException('A platform administrator is required for account restrictions.');
      const { rows: [member] } = await client.query('SELECT id,email,"emailVerified" FROM "user" WHERE id=$1 FOR UPDATE', [target]);
      if (!member) throw new NotFoundException('This member is unavailable.');
      if (member.id===actor || isPlatformAdmin(member)) throw new ForbiddenException('Platform administrators cannot be suspended here.');
      if (decision==='suspend') {
        await client.query(`INSERT INTO platform_suspensions(member_id,moderator_id,reason) VALUES($1,$2,$3)
          ON CONFLICT(member_id) DO UPDATE SET moderator_id=EXCLUDED.moderator_id,reason=EXCLUDED.reason`, [target,actor,reason]);
        await client.query('DELETE FROM "session" WHERE "userId"=$1', [target]);
        await client.query('UPDATE connected_integrations SET revoked_at=now() WHERE owner_id=$1 AND revoked_at IS NULL', [target]);
      } else {
        await client.query('DELETE FROM platform_suspensions WHERE member_id=$1', [target]);
      }
      changedMember = member.id;
    } else if (kind==='job' && (decision==='hide' || decision==='restore')) {
      const id = positiveId.safeParse(target);
      const { rows: [job] } = id.success ? await client.query(`UPDATE jobs SET moderation_hidden_at=CASE WHEN $2 THEN now() END
        WHERE id=$1 RETURNING owner_id,title`,[id.data,decision==='hide']) : { rows: [] };
      if (!job) throw new NotFoundException('This job is unavailable.');
      await client.query(`INSERT INTO notifications(user_id,message,category,job_id) VALUES($1,$2,'Jobs',$3)`,
        [job.owner_id, `${job.title}: listing ${decision==='hide' ? 'hidden' : 'restored'} by moderation.`,id.data]);
      changedMember = job.owner_id;
    } else if (kind==='campaign' && (decision==='approve' || decision==='reject')) {
      const id = positiveId.safeParse(target);
      const { rows: [campaign] } = id.success ? await client.query(`UPDATE ad_campaigns a SET review_status=$2,review_reason=$3
        FROM professional_companies c WHERE a.id=$1 AND a.company_id=c.id AND a.state IN ('active','paused')
        RETURNING c.owner_id,a.name`, [id.data,decision==='approve' ? 'approved' : 'rejected',reason]) : { rows: [] };
      if (!campaign) throw new NotFoundException('This campaign is unavailable for review.');
      await client.query("INSERT INTO notifications(user_id,message,category) VALUES($1,$2,'Campaigns')",
        [campaign.owner_id,`${campaign.name}: campaign ${decision==='approve' ? 'approved' : 'rejected'} by moderation.`]);
      changedMember = campaign.owner_id;
    } else {
      throw new BadRequestException('Choose an available review action.');
    }
    if (kind!=='report' && decision!=='restore') await client.query(`UPDATE platform_reports SET reviewed_at=now(),reviewed_by=$3
      WHERE kind=$1 AND target_id=$2 AND reviewed_at IS NULL`, [kind,target,actor]);
    await writePlatformAudit(client,actor,decision,kind,target,reason);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  if (changedMember) {
    if (kind==='member' && decision==='suspend') disconnectMember(changedMember);
    else notifyMember(changedMember);
  }
  return { ok: true };
}
