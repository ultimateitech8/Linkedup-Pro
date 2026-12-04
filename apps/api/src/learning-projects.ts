import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { db } from './database.js';
import { canAccessCourse, field, httpsLink, optionalText, requireInstructor, type Member } from './learning.js';
import { planRequired } from './entitlements.js';
import { notifyMember } from './realtime.js';
import { eligibleMember } from './network.js';

const caseStudyInput = z.object({ challenge:field(900),approach:field(1500),outcome:field(1000) });
export const projectInput = z.object({ url:httpsLink, contribution:field(1800), caseStudy:caseStudyInput.optional() });
export const reviewInput = z.object({
  revision:z.number().int().min(1), decision:z.enum(['changes','approved']),
  criteria:z.array(z.boolean()).min(1).max(6), criterionFeedback:z.array(optionalText(700)).max(6).default([]), feedback:field(1800)
}).refine((review) => review.decision!=='approved' || review.criteria.every(Boolean),'Mark all rubric criteria as met to approve a project.')
  .refine((review) => !review.criterionFeedback.length || review.criterionFeedback.length===review.criteria.length,'Include feedback for each rubric row.');
export const reviewedSkills = (course: string) => `ARRAY(SELECT DISTINCT skill
  FROM jsonb_array_elements_text(${course}.project_brief->'criterionSkills') skill WHERE skill<>'')`;
const details = `s.id,s.work_url AS url,s.contribution,s.status,s.revision,s.review,s.reviewed_at AS "reviewedAt",
  s.case_study AS "caseStudy",s.public_share AS "publicShare",s.project_id AS "projectId",p.is_public AS "onProfile",
  reviewer.name AS "reviewerName",
  (SELECT json_agg(json_build_object('revision',r.revision,'url',r.work_url,'contribution',r.contribution,
    'caseStudy',r.case_study,'submittedAt',r.submitted_at,'review',r.review,'decision',r.decision,'reviewedAt',r.reviewed_at)
    ORDER BY r.revision DESC) FROM learning_project_revisions r WHERE r.submission_id=s.id) AS history`;
const joins = `LEFT JOIN projects p ON p.id=s.project_id LEFT JOIN "user" reviewer ON reviewer.id=s.reviewed_by`;

export async function learnerProject(user: Member, course: number) {
  const { rows: [project] } = await db.query(`SELECT ${details} FROM learning_submissions s ${joins}
    WHERE s.user_id=$1 AND s.course_id=$2`,[user.id,course]);
  return project ?? null;
}

export async function submitProject(user: Member, course: number, input: z.output<typeof projectInput>) {
  const { rows:[eligible] } = await db.query(`SELECT c.premium_only,c.instructor_id FROM learning_courses c JOIN learning_enrollments e ON e.course_id=c.id
    WHERE e.user_id=$1 AND c.id=$2 AND e.completed_at IS NOT NULL AND c.project_brief IS NOT NULL AND c.published_at IS NOT NULL`,[user.id,course]);
  if (!eligible) throw new BadRequestException('Complete the course before submitting the project.');
  if (!await canAccessCourse(user.id,eligible.premium_only,eligible.instructor_id)) planRequired('This project requires Premium learning access.');
  if (eligible.instructor_id===user.id) throw new BadRequestException('An instructor cannot submit to their own review queue.');
  const result = await db.query(`WITH submitted AS (
    INSERT INTO learning_submissions(user_id,course_id,work_url,contribution,status,case_study) VALUES($1,$2,$3,$4,'submitted',$5)
    ON CONFLICT(user_id,course_id) DO UPDATE SET work_url=EXCLUDED.work_url,contribution=EXCLUDED.contribution,
      case_study=EXCLUDED.case_study,status='resubmitted',revision=learning_submissions.revision+1,updated_at=now(),
      review=NULL,reviewed_by=NULL,reviewed_at=NULL
    WHERE learning_submissions.status='changes' RETURNING id,revision,work_url,contribution,case_study,updated_at
  ) INSERT INTO learning_project_revisions(submission_id,revision,work_url,contribution,case_study,submitted_at)
    SELECT id,revision,work_url,contribution,case_study,updated_at FROM submitted`,
  [user.id,course,input.url,input.contribution,input.caseStudy ? JSON.stringify(input.caseStudy) : null]);
  if (!result.rowCount) throw new ConflictException('This submission is already in review or approved.');
  return { ok:true };
}

export async function listReviews(user: Member, course: number) {
  requireInstructor(user);
  return (await db.query(`SELECT ${details},learner.name AS learner,s.updated_at AS "updatedAt" FROM learning_submissions s
    JOIN learning_courses c ON c.id=s.course_id JOIN "user" learner ON learner.id=s.user_id ${joins}
    WHERE c.id=$2 AND c.instructor_id=$1
    ORDER BY (s.status IN ('submitted','resubmitted')) DESC,s.updated_at DESC,s.id DESC LIMIT 100`,[user.id,course])).rows;
}

export async function reviewProject(user: Member, id: number, input: z.output<typeof reviewInput>) {
  requireInstructor(user);
  const { rows: [result] } = await db.query<{ user_id: string }>(`WITH updated AS (
    UPDATE learning_submissions s SET status=$3,review=$4::jsonb,reviewed_by=$1,reviewed_at=now(),updated_at=now()
    FROM learning_courses c WHERE s.id=$2 AND c.id=s.course_id AND c.instructor_id=$1 AND s.user_id<>$1
      AND s.revision=$5 AND s.status IN ('submitted','resubmitted')
      AND jsonb_array_length(c.project_brief->'criteria')=jsonb_array_length($4::jsonb->'criteria')
    RETURNING s.id,s.revision,s.user_id,c.title
  ), archived AS (
    UPDATE learning_project_revisions revision SET review=$4::jsonb,decision=$3,reviewed_at=now() FROM updated
    WHERE revision.submission_id=updated.id AND revision.revision=updated.revision
  ) INSERT INTO notifications(user_id,category,message)
    SELECT user_id,'Learning',CASE WHEN $3='approved' THEN 'Your project was approved for ' ELSE 'Your instructor requested changes for ' END || title || '.'
    FROM updated RETURNING user_id`,[user.id,id,input.decision,
    JSON.stringify({ criteria:input.criteria,criterionFeedback:input.criterionFeedback,feedback:input.feedback }),input.revision]);
  if (!result) throw new ConflictException('This submission has changed or is unavailable for review.');
  notifyMember(result.user_id);
  return { ok:true };
}

export async function showcaseProject(user: Member, id: number, active: boolean) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const { rows:[submission] } = await client.query(`SELECT s.id,s.project_id,s.work_url,s.contribution,c.project_brief->>'title' AS title
      FROM learning_submissions s JOIN learning_courses c ON c.id=s.course_id WHERE s.id=$1 AND s.user_id=$2 AND s.status='approved'
      FOR UPDATE OF s`,[id,user.id]);
    if (!submission) throw new NotFoundException('An approved project is required.');
    let project = submission.project_id;
    if (active && !project) {
      const { rows:[entry] } = await client.query(`INSERT INTO projects(owner_id,title,contribution,url,is_public)
        VALUES($1,$2,$3,$4,true) RETURNING id`,[user.id,submission.title,submission.contribution,submission.work_url]);
      project = entry.id;
      await client.query('UPDATE learning_submissions SET project_id=$2 WHERE id=$1',[id,project]);
    } else if (project) await client.query('UPDATE projects SET is_public=$3 WHERE id=$1 AND owner_id=$2',[project,user.id,active]);
    if (!active) await client.query('UPDATE learning_submissions SET public_share=false WHERE id=$1',[id]);
    await client.query('COMMIT');
    return { projectId:project,onProfile:active };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

export async function shareCaseStudy(user:Member,id:number,active:boolean) {
  const result = await db.query(`UPDATE learning_submissions s SET public_share=$3 FROM projects p
    WHERE s.id=$1 AND s.user_id=$2 AND s.status='approved' AND s.project_id=p.id AND p.is_public`,[id,user.id,active]);
  if (!result.rowCount) throw new NotFoundException('Add the approved project to Featured work to share it.');
  return { ok:true };
}

export async function caseStudy(member:string | null,id:number) {
  const { rows:[study] } = await db.query(`SELECT p.id,p.title,p.contribution,p.url,s.case_study AS "caseStudy",
    c.id AS "courseId",c.title AS "courseTitle",author.name AS learner,author.id AS "learnerId",reviewer.name AS reviewer,
    s.reviewed_at AS "approvedAt",${reviewedSkills('c')} AS skills,
    c.project_brief->'criteria' AS criteria
    FROM projects p JOIN learning_submissions s ON s.project_id=p.id AND s.status='approved'
    JOIN learning_courses c ON c.id=s.course_id JOIN "user" author ON author.id=s.user_id
    LEFT JOIN "user" reviewer ON reviewer.id=s.reviewed_by
    WHERE p.id=$2 AND ${eligibleMember('author')} AND
      (p.owner_id=$1 OR (p.is_public AND ($1::text IS NOT NULL OR s.public_share)))`,[member,id]);
  if (!study) throw new NotFoundException('This case study is unavailable.');
  return study;
}
