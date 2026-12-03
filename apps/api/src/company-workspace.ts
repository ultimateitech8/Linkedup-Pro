import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { companyCapability } from './company-access.js';
import { jobDeadlineReached, openJob } from './jobs-query.js';
import { db } from './database.js';
import { eligibleMember } from './network.js';
import type { Cover } from './publication-cover.js';
import { notifyMember } from './realtime.js';

const companyProjectFields = `p.id,p.title,p.contribution,p.url,u.id AS "memberId",u.name,v.name AS verifier,
  open_job.id AS "jobId",open_job.title AS "jobTitle"`;
const companyProjectTables = (publicOnly = false) => `FROM company_projects link JOIN projects p ON p.id=link.project_id
  JOIN "user" u ON u.id=p.owner_id JOIN "user" v ON v.id=p.verifier_id
  LEFT JOIN jobs open_job ON open_job.id=link.job_id AND open_job.company_id=link.company_id AND NOT open_job.closed
    AND open_job.moderation_hidden_at IS NULL AND NOT COALESCE(${jobDeadlineReached('open_job')},false)${publicOnly ? ' AND open_job.publicly_listed' : ''}`;
const visibleCompanyProject = `link.approved AND p.is_public AND p.verified_at IS NOT NULL AND ${eligibleMember('u')} AND ${eligibleMember('v')}`;
const publicCompanyOnly = `EXISTS(SELECT 1 FROM professional_companies c WHERE c.id=link.company_id AND c.publicly_listed)`;

export async function companyPageProjects(id: number, publicOnly = false) {
  return (await db.query(`SELECT ${companyProjectFields} ${companyProjectTables(publicOnly)}
    WHERE link.company_id=$1 AND ${visibleCompanyProject} AND (NOT $2 OR ${publicCompanyOnly})
    ORDER BY p.verified_at DESC,p.id DESC LIMIT 24`, [id,publicOnly])).rows;
}

export async function companyJobProjects(jobId: number, publicOnly = false) {
  return (await db.query(`SELECT ${companyProjectFields} ${companyProjectTables(publicOnly)}
    JOIN jobs listing ON listing.id=link.job_id AND listing.company_id=link.company_id
    WHERE link.job_id=$1 AND ${visibleCompanyProject} AND (NOT $2 OR (open_job.id IS NOT NULL AND ${publicCompanyOnly}))
    ORDER BY p.verified_at DESC,p.id DESC LIMIT 6`, [jobId,publicOnly])).rows;
}

export async function companyResponseHistory(id: number) {
  const { rows: [history] } = await db.query<{ sampleSize: number; responseRate: number; medianHours: number | null }>(`WITH first_response AS (
      SELECT a.created_at,(SELECT min(e.created_at) FROM application_events e WHERE e.application_id=a.id
        AND e.status NOT IN ('Submitted','Role closed')) AS responded
      FROM applications a JOIN jobs j ON j.id=a.job_id
      WHERE j.company_id=$1 AND j.moderation_hidden_at IS NULL AND a.created_at BETWEEN now()-interval '90 days' AND now()-interval '14 days'
    )
    SELECT count(*)::int AS "sampleSize",round(100.0*count(responded)/NULLIF(count(*),0))::int AS "responseRate",
      CASE WHEN count(responded)>=5 THEN round((percentile_cont(.5) WITHIN GROUP
        (ORDER BY EXTRACT(epoch FROM responded-created_at)/3600))::numeric)::int END AS "medianHours"
    FROM first_response HAVING count(*)>=10`,[id]);
  return history ?? null;
}

export async function companyExtras(id: number, member: string) {
  const [life, photos, projects, interest, response] = await Promise.all([
    db.query(`SELECT benefits,work_policy AS "workPolicy",hiring_process AS "hiringProcess",employee_stories AS "employeeStories",
      pinned_post_id AS "pinnedPostId" FROM professional_companies WHERE id=$1`,[id]),
    db.query('SELECT id,alt FROM company_life_photos WHERE company_id=$1 ORDER BY id DESC',[id]),
    companyPageProjects(id),
    db.query('SELECT 1 FROM company_interest WHERE company_id=$1 AND user_id=$2',[id,member]),
    companyResponseHistory(id)
  ]);
  return { life: life.rows[0], photos: photos.rows, teamProjects: projects, interested: !!interest.rowCount, response };
}

export async function editCompanyLife(id: number, member: string, fields: string[]) {
  const result = await db.query(`UPDATE professional_companies c SET benefits=$3,work_policy=$4,hiring_process=$5,employee_stories=$6
    WHERE c.id=$1 AND ${companyCapability('c.id','$2','content')}`,[id,member,...fields]);
  if (!result.rowCount) throw new ForbiddenException('Company content access is required.');
}

export async function uploadCompanyPhoto(id: number, member: string, photo: Cover, alt: string) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const access = await client.query(`SELECT id FROM professional_companies c WHERE c.id=$1
      AND ${companyCapability('c.id','$2','content')} FOR UPDATE`,[id,member]);
    if (!access.rowCount) throw new ForbiddenException('Company content access is required.');
    const saved = await client.query(`INSERT INTO company_life_photos(company_id,content,mime,alt)
      SELECT $1,$2,$3,$4 WHERE (SELECT count(*) FROM company_life_photos WHERE company_id=$1)<8`,[id,photo.content,photo.mime,alt]);
    if (!saved.rowCount) throw new BadRequestException('The company gallery can hold up to eight photos.');
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

export async function companyPhoto(id: number, photo: number) {
  const { rows: [image] } = await db.query<{ content: Buffer; mime: string }>(
    'SELECT content,mime FROM company_life_photos WHERE company_id=$1 AND id=$2',[id,photo]);
  if (!image) throw new NotFoundException('This photo is unavailable.');
  return image;
}

export async function removeCompanyPhoto(id: number, photo: number, member: string) {
  const result = await db.query(`DELETE FROM company_life_photos photo WHERE company_id=$1 AND id=$2
    AND ${companyCapability('photo.company_id','$3','content')}`,[id,photo,member]);
  if (!result.rowCount) throw new NotFoundException('This photo is unavailable.');
}

export async function pinCompanyUpdate(id: number, member: string, post: number | null) {
  const result = await db.query(`UPDATE professional_companies c SET pinned_post_id=$3 WHERE c.id=$1
    AND ${companyCapability('c.id','$2','content')} AND ($3::int IS NULL OR EXISTS(SELECT 1 FROM posts p
      WHERE p.id=$3 AND p.company_id=c.id AND p.hidden_at IS NULL AND p.company_hidden_at IS NULL))`,[id,member,post]);
  if (!result.rowCount) throw new NotFoundException('This update is unavailable.');
}

export async function setCompanyInterest(id: number, member: string, active: boolean) {
  if (!active) {
    await db.query('DELETE FROM company_interest WHERE company_id=$1 AND user_id=$2',[id,member]);
    return;
  }
  const result = await db.query(`INSERT INTO company_interest(company_id,user_id) SELECT id,$2 FROM professional_companies c
    WHERE id=$1 AND NOT ${companyCapability('c.id','$2','hiring')} ON CONFLICT DO NOTHING`,[id,member]);
  if (!result.rowCount && !(await db.query('SELECT 1 FROM company_interest WHERE company_id=$1 AND user_id=$2',[id,member])).rowCount)
    throw new NotFoundException('This company is unavailable for expressing interest.');
}

export async function companyInterestedMembers(id: number, viewer: string) {
  const { rows } = await db.query(`SELECT u.id,u.name,u.image,COALESCE(p.headline,'') AS headline,i.created_at AS "interestedAt"
    FROM company_interest i JOIN "user" u ON u.id=i.user_id LEFT JOIN profiles p ON p.user_id=u.id
    WHERE i.company_id=$1 AND ${companyCapability('i.company_id','$2','hiring')} AND ${eligibleMember('u')}
    ORDER BY i.created_at DESC,u.id LIMIT 100`,[id,viewer]);
  return rows;
}

export async function submitCompanyProject(id: number, project: number, member: string) {
  const result = await db.query(`INSERT INTO company_projects(company_id,project_id)
    SELECT c.id,p.id FROM projects p JOIN professional_companies c ON c.id=$1
    LEFT JOIN company_members m ON m.company_id=c.id AND m.user_id=p.owner_id
    WHERE p.id=$2 AND p.owner_id=$3 AND (c.owner_id=p.owner_id OR m.role IN ('employee','admin')) AND p.is_public
      AND p.verified_at IS NOT NULL AND p.verifier_id IS NOT NULL ON CONFLICT DO NOTHING`,[id,project,member]);
  if (!result.rowCount) throw new BadRequestException('Choose a public verified project you haven’t submitted to this company.');
}

export async function companyProjectQueue(id: number, viewer: string) {
  return (await db.query(`SELECT ${companyProjectFields},link.approved ${companyProjectTables()} WHERE link.company_id=$1
    AND ${companyCapability('link.company_id','$2','content')} AND p.is_public AND p.verified_at IS NOT NULL
    ORDER BY link.approved,p.id DESC LIMIT 50`,[id,viewer])).rows;
}

export async function reviewCompanyProject(id: number, project: number, viewer: string, approve: boolean, job: number | null) {
  const result = approve ? await db.query(`UPDATE company_projects link SET approved=true,job_id=$4
    WHERE link.company_id=$1 AND link.project_id=$2 AND ${companyCapability('link.company_id','$3','content')}
    AND ($4::int IS NULL OR EXISTS(SELECT 1 FROM jobs j WHERE j.id=$4 AND j.company_id=link.company_id
      AND ${openJob}))`,[id,project,viewer,job])
    : await db.query(`DELETE FROM company_projects link WHERE link.company_id=$1 AND link.project_id=$2
      AND (${companyCapability('link.company_id','$3','content')} OR EXISTS(SELECT 1 FROM projects p WHERE p.id=link.project_id AND p.owner_id=$3))`,[id,project,viewer]);
  if (!result.rowCount) throw new NotFoundException('This project or listing is unavailable.');
}

const inboxPermission = `((thread.topic='Careers' AND ${companyCapability('thread.company_id','$2','hiring')})
  OR (thread.topic='Business' AND ${companyCapability('thread.company_id','$2','content')}))`;

export async function companyThreads(id: number, member: string, scope?: 'personal' | 'company') {
  return (await db.query(`SELECT thread.id,thread.topic,u.name AS member,(thread.member_id=$2) AS own,
      last_message.body AS preview,last_message.created_at AS "updatedAt"
    FROM company_threads thread JOIN "user" u ON u.id=thread.member_id
    JOIN LATERAL (SELECT body,created_at FROM company_messages WHERE thread_id=thread.id ORDER BY id DESC LIMIT 1) last_message ON true
    WHERE thread.company_id=$1 AND ((thread.member_id=$2 AND $3 IS DISTINCT FROM 'company')
      OR (thread.member_id<>$2 AND $3 IS DISTINCT FROM 'personal' AND ${inboxPermission}))
    ORDER BY last_message.created_at DESC,thread.id DESC LIMIT 100`,[id,member,scope ?? null])).rows;
}

export async function companyMessages(id: number, member: string, thread: number) {
  const { rows: [result] } = await db.query(`SELECT (thread.member_id=$2) AS own,thread.topic,u.name AS member,
    COALESCE((SELECT json_agg(message ORDER BY message.id) FROM (SELECT id,body,as_company AS "asCompany",created_at AS "createdAt"
       FROM company_messages WHERE thread_id=thread.id ORDER BY id DESC LIMIT 120) message),'[]') AS messages
    FROM company_threads thread JOIN "user" u ON u.id=thread.member_id
    WHERE thread.company_id=$1 AND thread.id=$3 AND (thread.member_id=$2 OR ${inboxPermission})`,[id,member,thread]);
  if (!result) throw new NotFoundException('This conversation is unavailable.');
  return result;
}

export async function sendCompanyMessage(id: number, member: string, topic: string | null, thread: number | null, body: string) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const selected = thread ?? (await client.query<{ id: number }>(`INSERT INTO company_threads(company_id, member_id, topic)
      SELECT id,$2,$3 FROM professional_companies WHERE id=$1
      ON CONFLICT(company_id,member_id,topic) DO UPDATE SET topic=EXCLUDED.topic RETURNING id`,[id,member,topic])).rows[0]?.id;
    if (!selected) throw new NotFoundException('This company is unavailable.');
    const { rows: [target] } = await client.query<{ memberId: string; topic: 'Careers'|'Business'; own: boolean }>(`SELECT thread.member_id AS "memberId",
      thread.topic,(thread.member_id=$2) AS own FROM company_threads thread WHERE thread.company_id=$1 AND thread.id=$3
      AND (thread.member_id=$2 OR ${inboxPermission}) FOR UPDATE`,[id,member,selected]);
    if (!target) throw new NotFoundException('This conversation is unavailable.');
    await client.query('INSERT INTO company_messages(thread_id,author_id,as_company,body) VALUES($1,$2,$3,$4)',[selected,member,!target.own,body]);
    const notices = await client.query<{user_id: string}>(`INSERT INTO notifications(user_id,message,category,company_id)
      SELECT u.id,CASE WHEN $3 THEN 'New ' || lower($5) || ' enquiry for ' || c.name ELSE c.name || ' replied to your enquiry' END,
        CASE WHEN $3 THEN 'Company inbox' ELSE 'Company message' END,c.id
      FROM professional_companies c JOIN "user" u ON ($3 AND u.id<>$2 AND ${companyCapability('c.id','u.id',target.topic === 'Careers' ? 'hiring' : 'content')})
        OR (NOT $3 AND u.id=$4) WHERE c.id=$1 RETURNING user_id`,[id,member,target.own,target.memberId,target.topic]);
    await client.query('COMMIT');
    notices.rows.forEach(({user_id}) => notifyMember(user_id));
    return { id: selected };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}
