import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { applyCompanyClaim } from './company-ownership.js';
import { configuredStaffEmails, db, staffRole, type PlatformStaffRole } from './database.js';
import { matchingJobAlerts } from './hiring.js';
import { applyPostReview } from './moderation.js';
import { applyPlatformAction, canManage, writePlatformAudit } from './platform-admin.js';
import { notifyMember } from './realtime.js';
import { transaction } from './transaction.js';

const sources = ['report','post','message','claim','campaign','job','group','discussion','support'] as const;
type Source = typeof sources[number];
const priorities = ['normal','high','urgent'] as const;
type Case = { key:string; source:Source; kind:string; targetId:string; title:string; reporter:string|null;
  reason:string; detail:string; createdAt:Date; active:boolean; reopened:boolean; assigneeId:string|null;
  assignee:string|null; priority:typeof priorities[number]; version:number; status:'open'|'in_review'|'resolved' };
const permit = (role:PlatformStaffRole, source:Source) => source==='claim' ? canManage(role,'companies')
  : source==='support' ? canManage(role,'members') : true;
const rows = `SELECT s.key,s.source,s.kind,s.target_id AS "targetId",s.title,s.reporter,s.reason,s.detail,
  s.created_at AS "createdAt",s.active,COALESCE(c.reopened,false) AS reopened,c.assignee_id AS "assigneeId",u.name AS assignee,
  COALESCE(c.priority,CASE WHEN s.reason='Fraud or impersonation' THEN 'high' ELSE 'normal' END) AS priority,
  COALESCE(c.version,0) AS version,CASE WHEN NOT s.active AND c.reopened IS NOT TRUE THEN 'resolved'
    WHEN c.assignee_id IS NOT NULL THEN 'in_review' ELSE 'open' END AS status
  FROM platform_case_sources s LEFT JOIN platform_cases c ON c.key=s.key LEFT JOIN "user" u ON u.id=c.assignee_id`;

export const caseFilters = z.object({
  source:z.enum(sources).optional(), kind:z.string().max(24).optional(), status:z.enum(['active','open','in_review','resolved','all']).default('active'),
  priority:z.enum(priorities).optional(), age:z.enum(['day','week']).optional(),
  assignee:z.string().trim().min(1).max(128).optional(), sort:z.enum(['priority','oldest']).default('priority'),
  page:z.coerce.number().int().min(1).max(500).default(1)
});
export const caseKey = z.string().regex(/^(report|post|message|claim|campaign|job|group|discussion|support):[1-9]\d{0,9}$/);
const justification = z.string().trim().min(3).max(500);
export const caseChange = z.discriminatedUnion('action',[
  z.object({ action:z.literal('assign'), version:z.number().int().nonnegative(), assignee:z.string().min(1).max(128).nullable() }),
  z.object({ action:z.literal('priority'), version:z.number().int().nonnegative(), priority:z.enum(priorities) }),
  z.object({ action:z.literal('note'), version:z.number().int().nonnegative(), reason:justification }),
  z.object({ action:z.literal('reopen'), version:z.number().int().nonnegative(), reason:justification }),
  z.object({ action:z.literal('resolve'), version:z.number().int().nonnegative(), reason:justification,
    decision:z.enum(['dismiss','hide','restore','suspend','approve','reject','changes','respond','complete']),
    submittedAt:z.iso.datetime().optional() })
]);

async function staffOptions(source?:Source, client:PoolClient | typeof db = db) {
  const { rows: people } = await client.query(`SELECT u.id,u.name,u.email,u."emailVerified",u."platformStaffAccess"
    FROM "user" u WHERE u."emailVerified" AND NOT EXISTS (SELECT 1 FROM platform_suspensions s WHERE s.member_id=u.id)
    AND (u."platformStaffAccess" IS NOT NULL OR lower(u.email)=ANY($1::text[])) ORDER BY lower(u.name),u.id`,[configuredStaffEmails]);
  return people.flatMap((person) => {
    const assigned = staffRole(person);
    return assigned && canManage(assigned,'review') && (!source || permit(assigned,source))
      ? [{ id:person.id,name:person.name }] : [];
  });
}

export async function listCases(role:PlatformStaffRole, filters:z.output<typeof caseFilters>) {
  const allowed = sources.filter((source) => permit(role,source));
  const [result,assignees] = await Promise.all([
    db.query<Pick<Case,'key'|'source'|'kind'|'targetId'|'title'|'reason'|'createdAt'|'assignee'|'priority'|'status'|'version'>>(
      `SELECT key,source,kind,"targetId",title,reason,"createdAt",assignee,priority,status,version
      FROM (${rows} WHERE s.source=ANY($1) AND (s.active OR c.key IS NOT NULL)) queue
      WHERE ($2::text IS NULL OR source=$2) AND ($3::text IS NULL OR kind=$3)
        AND ($4='all' OR ($4='active' AND status<>'resolved') OR status=$4)
        AND ($5::text IS NULL OR priority=$5) AND ($6::int IS NULL OR "createdAt"<=now()-make_interval(days=>$6))
        AND ($7::text IS NULL OR ($7='unassigned' AND "assigneeId" IS NULL) OR "assigneeId"=$7)
      ORDER BY CASE WHEN $9='oldest' THEN 0 WHEN priority='urgent' THEN 1 WHEN priority='high' THEN 2 ELSE 3 END,"createdAt",key
      LIMIT 31 OFFSET $8`,
    [allowed,filters.source ?? null,filters.kind ?? null,filters.status,filters.priority ?? null,
      filters.age==='day' ? 1 : filters.age==='week' ? 7 : null,filters.assignee ?? null,(filters.page-1)*30,filters.sort]),
    staffOptions()
  ]);
  return { items:result.rows.slice(0,30),more:result.rows.length>30,assignees,sources:allowed };
}

export async function queueSummary() {
  const { rows:[summary] } = await db.query(`SELECT count(*) FILTER (WHERE "assigneeId" IS NULL)::int AS unassigned,
    min("createdAt") AS oldest, count(*) FILTER (WHERE source='job')::int AS jobs,
    count(*) FILTER (WHERE source='support')::int AS support,
    count(*) FILTER (WHERE source='post')::int AS posts,count(*) FILTER (WHERE source='message')::int AS messages
    FROM (${rows} WHERE s.active OR c.reopened IS TRUE) queue`);
  return summary;
}

async function findCase(client:PoolClient | typeof db, role:PlatformStaffRole, key:string) {
  const { rows:[item] } = await client.query<Case>(`${rows} WHERE s.key=$1`,[key]);
  if (!item || !permit(role,item.source)) throw new NotFoundException('This case is unavailable.');
  return item;
}

function decisions(role:PlatformStaffRole, item:Case) {
  if (item.status==='resolved') return [];
  if (!item.active) {
    if (item.source==='post' || item.source==='discussion' || (item.source==='report' && item.kind==='job')) return ['complete','restore'];
    if (item.source==='report' && item.kind==='member' && canManage(role,'members')) return ['complete','restore'];
    if (item.source==='report' && ['course','credential'].includes(item.kind) && canManage(role,'learning')) return ['complete','restore'];
    return ['complete'];
  }
  switch (item.source) {
    case 'post': return ['dismiss','hide'];
    case 'message': return ['dismiss'];
    case 'claim':
    case 'campaign': return ['approve','reject'];
    case 'job': return ['approve','changes'];
    case 'discussion': return ['dismiss','hide'];
    case 'support': return ['respond'];
    case 'report':
      if (item.kind==='job') return ['dismiss','hide'];
      if (item.kind==='campaign') return ['dismiss','reject'];
      if (item.kind==='member' && canManage(role,'members')) return ['dismiss','suspend'];
      if (['course','credential'].includes(item.kind) && canManage(role,'learning')) return ['dismiss','hide'];
      return ['dismiss'];
    default: return ['dismiss'];
  }
}

export async function caseDetails(role:PlatformStaffRole, key:string) {
  const item = await findCase(db,role,key);
  const [history,assignees,campaign] = await Promise.all([
    db.query(`SELECT a.id,a.action,a.reason,a.created_at AS "createdAt",u.name AS actor FROM platform_audit a
      LEFT JOIN "user" u ON u.id=a.actor_id WHERE a.target_type='case' AND a.target_id=$1 ORDER BY a.id DESC LIMIT 100`,[key]),
    staffOptions(item.source),
    item.kind==='campaign' && canManage(role,'campaigns') ? db.query(`SELECT id,objective,destination,image IS NOT NULL AS "hasImage"
      FROM ad_campaigns WHERE id::text=$1 AND state<>'draft'`,[item.targetId]) : null
  ]);
  return { item,history:history.rows,assignees,campaign:campaign?.rows[0] ?? null,decisions:decisions(role,item) };
}

async function jobReview(client:PoolClient, actor:string, item:Case, approve:boolean, reason:string, submittedAt?:string) {
  const id = Number(item.targetId);
  const { rows:[job] } = await client.query(`SELECT owner_id,title,review_requested_at FROM jobs
    WHERE id=$1 AND publication_status='pending' AND NOT closed FOR UPDATE`,[id]);
  if (!job || !submittedAt || job.review_requested_at.toISOString()!==submittedAt)
    throw new ConflictException('The listing changed. Refresh the case before reviewing it.');
  const { rows: alerts } = await client.query<{user_id:string}>(`WITH published AS (
    UPDATE jobs SET publication_status=$2,publication_note=$3 WHERE id=$4 RETURNING *
  ) INSERT INTO notifications(user_id,message,category,job_id) ${matchingJobAlerts} RETURNING user_id`,
  [job.owner_id,approve ? 'published' : 'changes_requested',approve ? null : reason,id]);
  await client.query(`INSERT INTO notifications(user_id,message,category,job_id) VALUES($1,$2,'Jobs',$3)`,
    [job.owner_id,approve ? `${job.title} was approved for publication.` : `Changes requested for ${job.title}: ${reason}`,id]);
  await writePlatformAudit(client,actor,approve ? 'publish-job' : 'request-job-changes','job',item.targetId,reason);
  return () => new Set([job.owner_id,...alerts.map(({ user_id }) => user_id)]).forEach(notifyMember);
}

async function resolve(client:PoolClient, role:PlatformStaffRole, actor:string, item:Case,
  change:Extract<z.output<typeof caseChange>,{action:'resolve'}>):Promise<(() => void) | undefined> {
  const { decision,reason } = change;
  if (!decisions(role,item).includes(decision)) throw new BadRequestException('Choose an available decision.');
  const id = Number(item.targetId);
  if (decision==='complete') return;
  if (item.source==='job') return jobReview(client,actor,item,decision==='approve',reason,change.submittedAt);
  if (item.source==='claim') {
    const recipients = await applyCompanyClaim(client,actor,id,decision==='approve',reason);
    return () => recipients.forEach(notifyMember);
  }
  if (item.source==='post') {
    await applyPostReview(client,id,actor,decision as 'dismiss'|'hide'|'restore',reason);
    const { rows:[post] } = await client.query('SELECT author_id FROM posts WHERE id=$1',[id]);
    return decision==='hide' ? memberNotice(client,post?.author_id,'A post was hidden. Review the decision in Support.') : undefined;
  }
  if (item.source==='discussion' && decision==='restore') {
    const { rows:[entry] } = await client.query(`UPDATE learning_discussions SET hidden_at=NULL
      WHERE id=$1 AND hidden_at IS NOT NULL RETURNING author_id`,[id]);
    if (!entry) throw new ConflictException('The discussion entry is already visible.');
    await writePlatformAudit(client,actor,'restore','discussion',item.targetId,reason);
    return memberNotice(client,entry.author_id,'Your learning discussion entry was restored.');
  }
  if (item.source==='campaign') return applyPlatformAction(client,actor,
    { kind:'campaign',target:item.targetId,decision:decision as 'approve'|'reject',reason },false);
  if (item.source==='report') {
    if (decision==='dismiss') return applyPlatformAction(client,actor,{ kind:'report',target:item.key.split(':')[1],decision,reason },false);
    if (item.kind==='course' || item.kind==='credential') return reviewLearningItem(client,actor,item,decision==='hide',reason);
    if (item.kind==='campaign') return applyPlatformAction(client,actor,{ kind:'campaign',target:item.targetId,decision:'reject',reason },false);
    return applyPlatformAction(client,actor,{ kind:item.kind==='member' ? 'member' : 'job',target:item.targetId,
      decision:decision as 'hide'|'suspend'|'restore',reason },canManage(role,'members'));
  }
  if (item.source==='support') {
    const { rows:[ticket] } = await client.query(`UPDATE platform_support_requests SET resolved_at=now(),response=$2
      WHERE id=$1 AND resolved_at IS NULL RETURNING member_id,subject`,[id,reason]);
    if (!ticket) throw new ConflictException('The request was already answered.');
    await client.query(`INSERT INTO notifications(user_id,message,category) VALUES($1,$2,'Support')`,
      [ticket.member_id,`You have a response to your request: ${ticket.subject}`]);
    return () => notifyMember(ticket.member_id);
  }
  const reviewed = item.source==='message'
    ? await client.query(`UPDATE message_reports SET reviewed_at=now() WHERE id=$1 AND reviewed_at IS NULL`,[id])
    : item.source==='group'
      ? await client.query(`UPDATE group_reports SET reviewed_at=now() WHERE group_id=$1 AND reviewed_at IS NULL`,[id])
      : await client.query(`UPDATE learning_discussion_reports SET reviewed_at=now() WHERE entry_id=$1 AND reviewed_at IS NULL`,[id]);
  if (!reviewed.rowCount) throw new ConflictException('The report was already reviewed.');
  if (decision==='hide') {
    const { rows:[entry] } = await client.query(`UPDATE learning_discussions SET hidden_at=now() WHERE id=$1 RETURNING author_id`,[id]);
    await writePlatformAudit(client,actor,'hide','discussion',item.targetId,reason);
    return memberNotice(client,entry?.author_id,'A learning discussion entry was hidden. Review the decision in Support.');
  }
}

async function reviewLearningItem(client:PoolClient,actor:string,item:Case,hide:boolean,reason:string) {
  const course = item.kind==='course';
  const query = course ? `UPDATE learning_courses SET moderation_hidden_at=CASE WHEN $2 THEN now() END
    WHERE id::text=$1 AND (moderation_hidden_at IS NULL)=$2 RETURNING instructor_id AS member`
    : `WITH course AS (UPDATE learning_enrollments SET credential_hidden_at=CASE WHEN $2 THEN now() END
        WHERE certificate_id::text=$1 AND (credential_hidden_at IS NULL)=$2 RETURNING user_id AS member),
      path AS (UPDATE learning_path_members SET credential_hidden_at=CASE WHEN $2 THEN now() END
        WHERE certificate_id::text=$1 AND (credential_hidden_at IS NULL)=$2 RETURNING user_id AS member)
      SELECT member FROM course UNION ALL SELECT member FROM path`;
  const { rows:[target] } = await client.query(query,[item.targetId,hide]);
  if (!target) throw new ConflictException('The learning item already has this visibility or is unavailable.');
  await client.query(`UPDATE platform_reports SET reviewed_at=now(),reviewed_by=$3 WHERE kind=$1 AND target_id=$2 AND reviewed_at IS NULL`,
    [item.kind,item.targetId,actor]);
  await writePlatformAudit(client,actor,hide ? 'hide' : 'restore',item.kind,item.targetId,reason);
  return memberNotice(client,target.member,
    hide ? `Your ${item.kind} was hidden. Review the decision in Support.` : `Your ${item.kind} was restored.`);
}

export async function memberNotice(client:PoolClient, member:string | null | undefined, message:string) {
  if (!member) return;
  await client.query(`INSERT INTO notifications(user_id,message,category) VALUES($1,$2,'Support')`,[member,message]);
  return () => notifyMember(member);
}

export async function updateCase(role:PlatformStaffRole, actor:string, key:string, change:z.output<typeof caseChange>) {
  try {
    const effect = await transaction(async (client) => {
      const initial = await findCase(client,role,key);
      await client.query('INSERT INTO platform_cases(key,priority) VALUES($1,$2) ON CONFLICT DO NOTHING',[key,initial.priority]);
      await client.query('SELECT key FROM platform_cases WHERE key=$1 FOR UPDATE',[key]);
      const item = await findCase(client,role,key);
      if (item.version!==change.version) throw new ConflictException('Another staff member changed the case. Refresh and try again.');
      if (change.action==='reopen' ? item.status!=='resolved' : item.status==='resolved' && change.action!=='note')
        throw new ConflictException('The case status changed. Refresh before continuing.');
      let afterCommit:(() => void) | undefined;
      let reason = 'reason' in change ? change.reason : '';
      if (change.action==='assign') {
        const person = change.assignee ? (await staffOptions(item.source,client)).find(({id}) => id===change.assignee) : undefined;
        if (change.assignee && !person) throw new ForbiddenException('Choose a staff member who can review this case.');
        await client.query('UPDATE platform_cases SET assignee_id=$2 WHERE key=$1',[key,person?.id ?? null]);
        reason = person ? `Assigned to ${person.name}` : 'Assignment removed';
      }
      if (change.action==='priority') {
        await client.query('UPDATE platform_cases SET priority=$2 WHERE key=$1',[key,change.priority]);
        reason = `Priority set to ${change.priority}`;
      }
      if (change.action==='reopen') await client.query('UPDATE platform_cases SET reopened=true WHERE key=$1',[key]);
      if (change.action==='resolve') {
        afterCommit = await resolve(client,role,actor,item,change);
        await client.query('UPDATE platform_cases SET reopened=false WHERE key=$1',[key]);
      }
      await client.query('UPDATE platform_cases SET version=version+1 WHERE key=$1',[key]);
      await writePlatformAudit(client,actor,change.action==='resolve' ? change.decision : change.action,'case',key,reason);
      return afterCommit;
    });
    effect?.();
    return { ok:true };
  } catch (error) {
    if ((error as {code?:string}).code==='23505') throw new ConflictException('The decision conflicts with a record that already exists.');
    throw error;
  }
}
