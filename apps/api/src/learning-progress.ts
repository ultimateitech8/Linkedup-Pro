import { monitorOperation } from './platform-health.js';
import { NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { db } from './database.js';
import { memberAccess } from './entitlements.js';
import { field, optionalText, readLesson, type Member } from './learning.js';
import { notifyMember } from './realtime.js';

const week = "(date_trunc('week',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')";
export const goalInput = z.object({
  careerGoal: optionalText(100), weeklyMinutes: z.number().int().min(15).max(600), remind: z.boolean()
});
export const positionInput = z.object({
  opened: z.boolean().default(false), seconds: z.number().int().min(0).max(14400).optional()
}).refine(({ opened,seconds }) => opened || seconds !== undefined,'Choose a lesson or supply a playback position.');
export const noteInput = z.object({
  lesson: z.number().int().min(1).max(16), seconds: z.number().int().min(0).max(14400).default(0), body: field(3000)
});

export async function learningHome(user: Member) {
  const access = await memberAccess(user.id);
  const { rows: [summary] } = await db.query(`SELECT
    COALESCE(p.career_goal,'') AS "careerGoal",COALESCE(p.weekly_minutes,60) AS "weeklyMinutes",COALESCE(p.remind,false) AS remind,
    COALESCE((SELECT sum((c.lessons->(l.lesson-1)->>'minutes')::int)::int FROM learning_lesson_progress l
      JOIN learning_courses c ON c.id=l.course_id WHERE l.user_id=$1 AND l.completed_at>=${week}),0) AS "minutesThisWeek",
    (SELECT json_build_object('courseId',c.id,'title',c.title,'lesson',last.lesson,'lessonTitle',c.lessons->(last.lesson-1)->>'title',
        'assessment',cardinality(e.completed_lessons)=jsonb_array_length(c.lessons) AND c.assessment IS NOT NULL,
        'completed',cardinality(e.completed_lessons),'total',jsonb_array_length(c.lessons))
      FROM learning_enrollments e JOIN learning_courses c ON c.id=e.course_id
      LEFT JOIN LATERAL(SELECT opened_at,lesson FROM learning_lesson_progress p WHERE p.user_id=$1 AND p.course_id=c.id
        AND opened_at IS NOT NULL ORDER BY opened_at DESC,lesson DESC LIMIT 1) last ON true
      WHERE e.user_id=$1 AND e.completed_at IS NULL AND c.published_at IS NOT NULL
        AND (NOT c.premium_only OR $2 OR c.instructor_id=$1) ORDER BY last.opened_at DESC NULLS LAST,c.id DESC LIMIT 1) AS resume,
    (SELECT json_build_object('id',lp.id,'title',lp.title,'courseId',next.id,'courseTitle',next.title,
        'completed',next.completed,'total',next.total,'followed',COALESCE(m.followed,false))
      FROM learning_paths lp LEFT JOIN learning_path_members m ON m.path_id=lp.id AND m.user_id=$1
      CROSS JOIN LATERAL (
        SELECT c.id,c.title,count(*) FILTER (WHERE e.completed_at IS NOT NULL) OVER ()::int AS completed,
          count(*) OVER ()::int AS total,e.completed_at,pc.position
        FROM learning_path_courses pc JOIN learning_courses c ON c.id=pc.course_id
        LEFT JOIN learning_enrollments e ON e.course_id=c.id AND e.user_id=$1 WHERE pc.path_id=lp.id
      ) next
      WHERE next.completed_at IS NULL AND (m.followed OR (p.career_goal<>'' AND lower(lp.target_role)=lower(p.career_goal)))
      ORDER BY COALESCE(m.followed,false) DESC,lp.id DESC,next.position LIMIT 1) AS "pathMilestone"
    FROM "user" u LEFT JOIN learning_preferences p ON p.user_id=u.id WHERE u.id=$1`,[user.id,access.premiumCourses]);
  return { ...summary,continueCourse:summary?.resume?.courseId ?? null };
}

export async function saveLearningGoal(user: Member, input: z.output<typeof goalInput>) {
  await db.query(`INSERT INTO learning_preferences(user_id,career_goal,weekly_minutes,remind) VALUES($1,$2,$3,$4)
    ON CONFLICT(user_id) DO UPDATE SET career_goal=EXCLUDED.career_goal,weekly_minutes=EXCLUDED.weekly_minutes,remind=EXCLUDED.remind`,
  [user.id,input.careerGoal,input.weeklyMinutes,input.remind]);
  return { ok:true };
}

export async function savePosition(user: Member, course: number, lesson: number, input: z.output<typeof positionInput>) {
  await readLesson(user,course,lesson);
  await db.query(`INSERT INTO learning_lesson_progress(user_id,course_id,lesson,seconds,opened_at)
    VALUES($1,$2,$3,COALESCE($4,0),CASE WHEN $5 THEN now() END)
    ON CONFLICT(user_id,course_id,lesson) DO UPDATE SET seconds=COALESCE($4,learning_lesson_progress.seconds),
      opened_at=COALESCE(EXCLUDED.opened_at,learning_lesson_progress.opened_at)`,
  [user.id,course,lesson,input.seconds ?? null,input.opened]);
  return { ok:true };
}

export async function learningNotes(user: Member, course: number) {
  return (await db.query(`SELECT id,lesson,seconds,body,updated_at AS "updatedAt" FROM learning_notes
    WHERE user_id=$1 AND course_id=$2 ORDER BY lesson,seconds,id LIMIT 250`,[user.id,course])).rows;
}

export async function saveLearningNote(user: Member, course: number, input: z.output<typeof noteInput>, id?: number) {
  if (id) {
    const result = await db.query(`UPDATE learning_notes SET body=$4,updated_at=now() WHERE user_id=$1 AND course_id=$2 AND id=$3 RETURNING id`,
      [user.id,course,id,input.body]);
    if (!result.rowCount) throw new NotFoundException('This note is unavailable.');
    return result.rows[0];
  }
  await readLesson(user,course,input.lesson);
  const { rows: [note] } = await db.query(`INSERT INTO learning_notes(user_id,course_id,lesson,seconds,body) VALUES($1,$2,$3,$4,$5) RETURNING id`,
    [user.id,course,input.lesson,input.seconds,input.body]);
  return note;
}

export async function deleteLearningNote(user: Member, course: number, id: number) {
  const result = await db.query('DELETE FROM learning_notes WHERE user_id=$1 AND course_id=$2 AND id=$3',[user.id,course,id]);
  if (!result.rowCount) throw new NotFoundException('This note is unavailable.');
  return { ok:true };
}

async function remindLearners() {
  const { rows } = await db.query<{ user_id: string }>(`WITH due AS (
    SELECT p.user_id FROM learning_preferences p WHERE p.remind AND extract(isodow from now() AT TIME ZONE 'UTC')>=4
      AND p.reminded_week IS DISTINCT FROM (${week} AT TIME ZONE 'UTC')::date
      AND NOT EXISTS(SELECT 1 FROM platform_suspensions s WHERE s.member_id=p.user_id)
      AND p.weekly_minutes > COALESCE((SELECT sum((c.lessons->(l.lesson-1)->>'minutes')::int)
        FROM learning_lesson_progress l JOIN learning_courses c ON c.id=l.course_id
        WHERE l.user_id=p.user_id AND l.completed_at>=${week}),0)
    ORDER BY p.user_id LIMIT 100 FOR UPDATE OF p SKIP LOCKED
  ), sent AS (
    UPDATE learning_preferences p SET reminded_week=(${week} AT TIME ZONE 'UTC')::date FROM due
    WHERE p.user_id=due.user_id RETURNING p.user_id
  ) INSERT INTO notifications(user_id,category,message)
    SELECT user_id,'Learning','There’s still time to work toward your weekly learning goal.' FROM sent RETURNING user_id`);
  rows.forEach(({ user_id }) => notifyMember(user_id));
}

export function startLearningReminders() {
  const check = () => { void monitorOperation('Learning reminders','',remindLearners).catch((error) => console.error('Learning reminders:',error)); };
  check();
  setInterval(check,15 * 60 * 1000).unref();
}
