import { NotFoundException } from '@nestjs/common';
import { db } from './database.js';
import { jobVisibility } from './jobs-query.js';
import { relatedCourses,type Member } from './learning.js';
import { listPaths } from './learning-paths.js';
import { reviewedSkills } from './learning-projects.js';

export async function jobLearning(user:Member,jobId:number) {
  const { rows:[job] } = await db.query<{ required:string[]; listed:string[] }>(`SELECT
      j.required_skills AS required,COALESCE(p.skills,'{}') AS listed
    FROM jobs j LEFT JOIN profiles p ON p.user_id=$1 WHERE j.id=$2 AND (${jobVisibility})`,[user.id,jobId]);
  if (!job) throw new NotFoundException('This job is unavailable.');
  if (!job.required.length) return { skills:[],courses:[],paths:[],projects:[] };
  const evidence = (await db.query<{ title:string; courseId:number; projectId:number | null; skills:string[] }>(`
    SELECT c.id AS "courseId",s.project_id AS "projectId",c.project_brief->>'title' AS title,${reviewedSkills('c')} AS skills
    FROM learning_submissions s JOIN learning_courses c ON c.id=s.course_id WHERE s.user_id=$1 AND s.status='approved'
    ORDER BY s.reviewed_at DESC NULLS LAST,s.id DESC`,[user.id])).rows;
  const skills = job.required.map((name) => {
    const lower = name.toLowerCase();
    const sample = evidence.find((entry) => entry.skills.some((skill) => skill.toLowerCase()===lower));
    return { name,listed:job.listed.some((skill) => skill.toLowerCase()===lower),
      evidence:sample ? { title:sample.title,courseId:sample.courseId,projectId:sample.projectId } : null };
  });
  const missing = skills.filter((item) => !item.listed && !item.evidence).map((item) => item.name);
  const practice = skills.filter((item) => !item.evidence).map((item) => item.name);
  const targets = missing.length ? missing : practice;
  if (!targets.length) return { skills,courses:[],paths:[],projects:[] };
  const [courses,paths,projects] = await Promise.all([
    relatedCourses(targets),listPaths(user,undefined,targets),
    db.query(`SELECT c.id AS "courseId",c.project_brief->>'title' AS title,c.premium_only AS "premiumOnly",
      matches.skills AS "matchingSkills"
      FROM learning_courses c CROSS JOIN LATERAL (
        SELECT array_agg(DISTINCT sought ORDER BY sought) AS skills
        FROM unnest($1::text[]) sought JOIN unnest(${reviewedSkills('c')}) offered ON lower(sought)=lower(offered)
      ) matches
      WHERE c.published_at IS NOT NULL AND c.moderation_hidden_at IS NULL AND matches.skills IS NOT NULL AND
        NOT EXISTS(SELECT 1 FROM learning_courses newer WHERE newer.previous_version_id=c.id AND newer.published_at IS NOT NULL)
      ORDER BY cardinality(matches.skills) DESC,c.premium_only,c.id DESC LIMIT 3`,[targets])
  ]);
  return { skills,courses,paths,projects:projects.rows };
}
