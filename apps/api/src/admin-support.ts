import { ConflictException, ForbiddenException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { positiveId } from './access.js';
import { appOrigin, db, sendAccountLink } from './database.js';
import { transaction } from './transaction.js';

export const supportInput = z.object({
  subject:z.string().trim().min(3).max(120),body:z.string().trim().min(10).max(2000),appeal:positiveId.optional()
});

const decisionQuery = `SELECT a.id,a.action,a.target_type AS "targetType",a.reason,a.created_at AS "createdAt"
  FROM platform_audit a WHERE (
    (a.target_type='member' AND a.target_id=$1 AND a.action='suspend') OR
    (a.target_type='job' AND a.action IN ('hide','request-job-changes') AND EXISTS
      (SELECT 1 FROM jobs j WHERE j.id::text=a.target_id AND j.owner_id=$1)) OR
    (a.target_type='post' AND a.action='hide' AND EXISTS (SELECT 1 FROM posts p WHERE p.id::text=a.target_id AND p.author_id=$1)) OR
    (a.target_type='discussion' AND a.action='hide' AND EXISTS
      (SELECT 1 FROM learning_discussions d WHERE d.id::text=a.target_id AND d.author_id=$1)) OR
    (a.target_type='course' AND a.action='hide' AND EXISTS
      (SELECT 1 FROM learning_courses c WHERE c.id::text=a.target_id AND c.instructor_id=$1)) OR
    (a.target_type='credential' AND a.action='hide' AND (
      EXISTS(SELECT 1 FROM learning_enrollments e WHERE e.certificate_id::text=a.target_id AND e.user_id=$1) OR
      EXISTS(SELECT 1 FROM learning_path_members p WHERE p.certificate_id::text=a.target_id AND p.user_id=$1)))
  )`;

export async function memberSupport(member:string) {
  const [tickets,decisions] = await Promise.all([
    db.query(`SELECT id,subject,body,appeal_audit_id AS appeal,created_at AS "createdAt",resolved_at AS "resolvedAt",response
      FROM platform_support_requests WHERE member_id=$1 ORDER BY id DESC LIMIT 100`,[member]),
    db.query(decisionQuery+' ORDER BY a.id DESC LIMIT 100',[member])
  ]);
  return { tickets:tickets.rows,decisions:decisions.rows };
}

export async function submitSupport(member:string,input:z.output<typeof supportInput>) {
  await transaction(async (client) => {
    await client.query('SELECT id FROM "user" WHERE id=$1 FOR UPDATE',[member]);
    if (input.appeal && !(await client.query(decisionQuery+' AND a.id=$2',[member,input.appeal])).rowCount)
      throw new NotFoundException('This decision is unavailable for appeal.');
    const { rows:[usage] } = await client.query(`SELECT count(*)::int AS count FROM platform_support_requests
      WHERE member_id=$1 AND created_at>now()-interval '1 day'`,[member]);
    if (usage.count>=5) throw new ConflictException('You can submit up to five support requests per day.');
    const submitted = await client.query(`INSERT INTO platform_support_requests(member_id,subject,body,appeal_audit_id)
      VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`,[member,input.subject,input.body,input.appeal ?? null]);
    if (!submitted.rowCount) throw new ConflictException('You already submitted an appeal for this decision.');
  });
  return { ok:true };
}

const digest = (token:string) => createHash('sha256').update(token).digest('hex');
export const appealToken = z.string().regex(/^[a-f0-9]{64}$/);
const suspensionDecision = `SELECT a.id FROM platform_audit a JOIN platform_suspensions s ON s.member_id=a.target_id
  WHERE a.target_type='member' AND a.target_id=$1 AND a.action='suspend' ORDER BY a.id DESC LIMIT 1`;

export function checkSupportOrigin(origin:string | undefined) {
  if (origin && origin!==appOrigin) throw new ForbiddenException('This request came from a different site.');
}

export async function requestSuspensionAppeal(email:string) {
  if (!sendAccountLink) throw new ServiceUnavailableException('Email verification is unavailable in this environment.');
  const token = randomBytes(32).toString('hex');
  const { rows:[recipient] } = await db.query(`WITH issued AS (
    INSERT INTO platform_appeal_links(member_id,token_hash,expires_at)
    SELECT u.id,$2,now()+interval '1 hour' FROM "user" u JOIN platform_suspensions s ON s.member_id=u.id
    WHERE lower(u.email)=$1 AND u."emailVerified"
    ON CONFLICT(member_id) DO UPDATE SET token_hash=$2,expires_at=EXCLUDED.expires_at,sent_at=now()
    WHERE platform_appeal_links.sent_at<now()-interval '5 minutes' RETURNING member_id
  ) SELECT u.email FROM issued JOIN "user" u ON u.id=issued.member_id`,[email.toLowerCase(),digest(token)]);
  if (recipient) void sendAccountLink(recipient.email,'Appeal your Linkedup Pro account suspension',
    'Use this link to send an appeal or check the response to a previous appeal.',
    new URL('/support/appeal#'+token,appOrigin).href);
  return { ok:true };
}

async function suspensionAppealRecord(token:string) {
  const { rows:[record] } = await db.query(`SELECT l.member_id,decision.id AS appeal,t.resolved_at AS "resolvedAt",t.response,
    t.id IS NOT NULL AS submitted FROM platform_appeal_links l
    JOIN LATERAL (${suspensionDecision.replace('a.target_id=$1','a.target_id=l.member_id')}) decision ON true
    LEFT JOIN platform_support_requests t ON t.member_id=l.member_id AND t.appeal_audit_id=decision.id
    WHERE l.token_hash=$1 AND l.expires_at>now()`,[digest(token)]);
  if (!record) throw new NotFoundException('This appeal link is invalid or expired.');
  return record;
}

export async function suspensionAppealStatus(token:string) {
  const { submitted,response,resolvedAt } = await suspensionAppealRecord(token);
  return { submitted,response,resolvedAt };
}

export async function submitSuspensionAppeal(token:string,body:string) {
  const record = await suspensionAppealRecord(token);
  return submitSupport(record.member_id,{ subject:'Account suspension appeal',body,appeal:record.appeal });
}
