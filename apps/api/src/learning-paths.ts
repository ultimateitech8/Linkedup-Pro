import { BadRequestException, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { db } from './database.js';
import { pathInput, requireInstructor, type Member } from './learning.js';

export async function refreshPathCertificates(member: string) {
  await db.query(`WITH completed AS (
    SELECT pc.path_id,max(e.completed_at) completed_at FROM learning_path_courses pc
      LEFT JOIN learning_enrollments e ON e.course_id=pc.course_id AND e.user_id=$1
      GROUP BY pc.path_id HAVING count(*)=count(e.completed_at)
  )
  INSERT INTO learning_path_members(user_id,path_id,certificate_id,completed_at)
    SELECT $1,path_id,gen_random_uuid(),completed_at FROM completed
  ON CONFLICT(user_id,path_id) DO UPDATE SET certificate_id=EXCLUDED.certificate_id,completed_at=EXCLUDED.completed_at
    WHERE learning_path_members.certificate_id IS NULL`,[member]);
}

export async function listPaths(user: Member, id?: number, skills?: string[]) {
  await refreshPathCertificates(user.id);
  return (await db.query(`SELECT p.id,p.title,p.description,p.target_role AS "targetRole",p.prerequisites,
    COALESCE(member.followed,false) AS followed,CASE WHEN member.credential_hidden_at IS NULL THEN member.certificate_id END AS "certificateId",
    json_agg(json_build_object('id',c.id,'title',c.title,'completed',e.completed_at IS NOT NULL,'premiumOnly',c.premium_only)
      ORDER BY pc.position) AS courses
    FROM learning_paths p JOIN learning_path_courses pc ON pc.path_id=p.id JOIN learning_courses c ON c.id=pc.course_id
    LEFT JOIN learning_enrollments e ON e.course_id=c.id AND e.user_id=$1
    LEFT JOIN learning_path_members member ON member.path_id=p.id AND member.user_id=$1
    WHERE ($2::int IS NULL OR p.id=$2)
    GROUP BY p.id,member.followed,member.certificate_id,member.credential_hidden_at
    HAVING (bool_and(c.moderation_hidden_at IS NULL) OR COALESCE(member.followed,false) OR member.certificate_id IS NOT NULL)
      AND ($3::text[] IS NULL OR (bool_and(c.moderation_hidden_at IS NULL)
        AND bool_or(EXISTS(SELECT 1 FROM unnest(c.skills) skill JOIN unnest($3) term ON lower(skill)=lower(term)))))
    ORDER BY p.id DESC LIMIT CASE WHEN $3 IS NULL THEN 100 ELSE 3 END`,[user.id,id ?? null,skills ?? null])).rows;
}

export async function followPath(user: Member, path: number, active: boolean) {
  const result = await db.query(`INSERT INTO learning_path_members(user_id,path_id,followed)
    SELECT $1,id,$3 FROM learning_paths p WHERE id=$2 AND (NOT $3 OR NOT EXISTS (
      SELECT 1 FROM learning_path_courses pc JOIN learning_courses c ON c.id=pc.course_id
      WHERE pc.path_id=p.id AND c.moderation_hidden_at IS NOT NULL))
    ON CONFLICT(user_id,path_id) DO UPDATE SET followed=EXCLUDED.followed`,
  [user.id,path,active]);
  if (!result.rowCount) throw new NotFoundException('This learning path is unavailable.');
  return { ok:true };
}

export async function publishPath(user: Member, input: z.output<typeof pathInput>) {
  requireInstructor(user);
  const { rows: [path] } = await db.query(`WITH selected AS (
    SELECT item.course_id,item.position FROM unnest($3::int[]) WITH ORDINALITY item(course_id,position)
    JOIN learning_courses c ON c.id=item.course_id AND c.published_at IS NOT NULL AND c.moderation_hidden_at IS NULL
  ), path AS (
    INSERT INTO learning_paths(title,description,instructor_id,target_role,prerequisites)
    SELECT $1,$2,$4,$5,$6 WHERE (SELECT count(*) FROM selected)=cardinality($3::int[]) RETURNING id
  ) INSERT INTO learning_path_courses(path_id,position,course_id)
  SELECT path.id,selected.position,selected.course_id FROM path CROSS JOIN selected RETURNING path_id AS id`,
  [input.title,input.description,input.courses,user.id,input.targetRole,input.prerequisites]);
  if (!path) throw new BadRequestException('Choose published courses for this path.');
  return { id:path.id };
}

const credentials = `
  SELECT e.certificate_id AS id,e.user_id,e.completed_at AS "completedAt",c.id AS "courseId",NULL::int AS "pathId",c.title,
    learner.name AS recipient,COALESCE(instructor.name,'Linkedup Pro') AS instructor,(e.profile_visible AND e.credential_hidden_at IS NULL) AS "onProfile",(e.public_share AND e.credential_hidden_at IS NULL) AS "publicShare",
    (SELECT json_build_object('score',a.score,'passingScore',(c.assessment->>'passingScore')::int)
      FROM learning_assessment_attempts a WHERE a.course_id=e.course_id AND a.user_id=e.user_id AND a.passed ORDER BY a.id DESC LIMIT 1) AS assessment,e.credential_hidden_at IS NOT NULL AS "moderationHidden"
  FROM learning_enrollments e JOIN learning_courses c ON c.id=e.course_id
    JOIN "user" learner ON learner.id=e.user_id LEFT JOIN "user" instructor ON instructor.id=c.instructor_id
  WHERE e.certificate_id IS NOT NULL
  UNION ALL
  SELECT p.certificate_id,p.user_id,p.completed_at,NULL,l.id,l.title,
    learner.name,COALESCE(instructor.name,'Linkedup Pro'),p.profile_visible AND p.credential_hidden_at IS NULL,p.public_share AND p.credential_hidden_at IS NULL,NULL::json,p.credential_hidden_at IS NOT NULL
  FROM learning_path_members p JOIN learning_paths l ON l.id=p.path_id
    JOIN "user" learner ON learner.id=p.user_id LEFT JOIN "user" instructor ON instructor.id=l.instructor_id
  WHERE p.certificate_id IS NOT NULL`;

export async function visibleCertificates(profileId: string) {
  return (await db.query(`SELECT id,title,"courseId","pathId","completedAt",recipient,instructor,assessment
    FROM (${credentials}) certificate WHERE user_id=$1 AND "onProfile" ORDER BY "completedAt" DESC LIMIT 100`,[profileId])).rows;
}

export async function certificateDetail(user: string | null, id: string) {
  const { rows: [credential] } = await db.query(`SELECT id,title,"courseId","pathId","completedAt",recipient,instructor,assessment,
    COALESCE(user_id=$1,false) AS mine,"moderationHidden",
    CASE WHEN user_id=$1 THEN "onProfile" END AS "onProfile",CASE WHEN user_id=$1 THEN "publicShare" END AS "publicShare"
    FROM (${credentials}) certificate WHERE id=$2 AND
      (($1::text IS NULL AND "publicShare") OR ($1 IS NOT NULL AND (user_id=$1 OR "onProfile" OR "publicShare")))`,[user,id]);
  if (!credential) throw new NotFoundException('This certificate is unavailable.');
  return credential;
}

export async function certificateVisibility(user: string, id: string, input: { active?: boolean; publicShare?: boolean }) {
  const params = [user,id,input.active ?? null,input.publicShare ?? null];
  const result = await db.query(`WITH updated AS (
    UPDATE learning_enrollments SET profile_visible=COALESCE($3,profile_visible),public_share=COALESCE($4,public_share)
    WHERE user_id=$1 AND certificate_id=$2 AND credential_hidden_at IS NULL RETURNING 1
  ), path AS (
    UPDATE learning_path_members SET profile_visible=COALESCE($3,profile_visible),public_share=COALESCE($4,public_share)
    WHERE user_id=$1 AND certificate_id=$2 AND credential_hidden_at IS NULL RETURNING 1
  ) SELECT 1 FROM updated UNION ALL SELECT 1 FROM path`,params);
  if (!result.rowCount) throw new NotFoundException('This certificate is unavailable.');
  return { ok:true };
}
