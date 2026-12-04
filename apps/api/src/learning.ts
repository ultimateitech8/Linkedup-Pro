import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { positiveId } from './access.js';
import { videoUrl } from './article-document.js';
import { db, isLearningInstructor, type LearningInstructorAccount } from './database.js';
import { memberAccess, planRequired } from './entitlements.js';
import { signedPlayback, streamConfigured, validateStreamVideo } from './learning-video.js';

export const field = (max: number) => z.string().trim().min(1).max(max);
export const optionalText = (max: number) => z.string().trim().max(max).default('');
export const httpsLink = z.url({ protocol: /^https$/ }).max(2048).refine((value) => {
  const url = new URL(value);
  return !url.username && !url.password;
}, 'Enter an HTTPS address without embedded credentials.');
const optionalLink = z.union([z.literal(''),httpsLink]).default('');
const categories = ['Technical','Business','Soft skills','Certification prep'] as const;
const levels = ['Beginner','Intermediate','Advanced'] as const;
export const languages = ['English','Hindi','Spanish','French','German','Portuguese','Japanese','Other'] as const;
const quiz = z.object({
  prompt: field(240), choices: z.tuple([field(140),field(140),field(140)]), answer: z.number().int().min(0).max(2),
  explanation: optionalText(800)
}).refine(({ choices }) => new Set(choices.map((choice) => choice.toLowerCase())).size === 3,'Enter three different answers.');
const assessment = z.object({
  passingScore:z.number().int().min(50).max(100),
  questionCount:z.number().int().min(3).max(12),
  questions:z.array(quiz.safeExtend({ skill:field(40),lesson:positiveId })).min(3).max(24)
}).refine((item) => item.questionCount<=item.questions.length &&
  new Set(item.questions.map((question) => question.prompt.toLowerCase())).size===item.questions.length,
  'Use different questions and choose a draw size within the question bank.');
export type Assessment = z.output<typeof assessment>;
export const sampleVideos = ['accessible-ui','react-data','usability-study','prototype-testing','sql-aggregation','decision-dashboard'] as const;
const lesson = z.object({
  title: field(100), minutes: z.number().int().min(1).max(240), notes: optionalText(12000),
  video: optionalText(2048).transform((value) => value ? videoUrl(value) : ''),
  streamId: z.union([z.literal(''),z.string().regex(/^[a-f0-9]{32}$/i,'Enter a Cloudflare Stream video ID.')]).default(''),
  sampleVideo:z.enum(sampleVideos).optional(),
  transcript: optionalText(40000), preview: z.boolean().default(false),
  resources: z.array(z.object({ title: field(100), url: httpsLink })).max(6).default([]),
  exercise: optionalText(1500), quiz: quiz.nullable().default(null)
}).refine(({ notes,video,streamId,sampleVideo }) => Boolean(notes || video || streamId || sampleVideo),'Add lesson notes or a hosted video.')
  .refine(({ video,streamId,sampleVideo }) => [video,streamId,sampleVideo].filter(Boolean).length<=1,'Choose one video source.');
export const courseInput = z.object({
  title: field(120), description: field(1000), category: z.enum(categories), level: z.enum(levels),
  premiumOnly: z.boolean().default(false), language: z.enum(languages).default('English'),
  skills: z.array(field(40)).max(8).transform((skills) => [...new Set(skills)]), coverUrl: optionalLink,
  outcomes: z.array(field(160)).max(8).default([]), prerequisites: optionalText(1000),
  project: z.object({ title: field(120), brief: field(2400), criteria: z.array(field(200)).min(1).max(6),
    criterionSkills:z.array(optionalText(40)).max(6).default([]),
    starter:z.object({ title:field(100),url:httpsLink }).optional(),
    example:optionalText(2400), exampleUrl:optionalLink,
    samplePack:z.enum(sampleVideos).optional()
  }).nullable().default(null),
  assessment:assessment.nullable().default(null),
  lessons: z.array(lesson).min(1).max(16)
}).superRefine((course, context) => {
  const includesSkill = (skill:string) => course.skills.some((value) => value.toLowerCase()===skill.toLowerCase());
  if (course.assessment?.questions.some(({ skill,lesson }) => !includesSkill(skill) || lesson>course.lessons.length)) {
    context.addIssue({ code:'custom',path:['assessment'],message:'Each question needs a course skill and an existing practice lesson.' });
  }
  if (course.project?.criterionSkills.length && (course.project.criterionSkills.length!==course.project.criteria.length ||
    course.project.criterionSkills.some((skill) => skill && !includesSkill(skill)))) {
    context.addIssue({ code:'custom',path:['project'],message:'Match each rubric skill to a course skill.' });
  }
});
export const pathInput = z.object({
  title: field(120), description: field(600), targetRole: optionalText(100), prerequisites: optionalText(800),
  courses: z.array(positiveId).min(2).max(8).refine((courses) => new Set(courses).size === courses.length,'Choose each course once.')
});
export const catalogInput = z.object({
  view: z.enum(['explore','mine','saved','studio']).default('explore'), q: optionalText(120),
  skill: optionalText(50), category: optionalText(30), level: optionalText(20), language: optionalText(30),
  duration: z.enum(['','short','medium','long']).default(''), access: z.enum(['','free','premium']).default(''),
  status: z.enum(['','in-progress','completed']).default(''),
  offset: z.coerce.number().int().min(0).max(20000).default(0)
});
type CourseInput = z.output<typeof courseInput>;
export type Lesson = z.output<typeof lesson>;
export type Member = LearningInstructorAccount & { id: string };

export const courseMinutes = "(SELECT sum((item->>'minutes')::int)::int FROM jsonb_array_elements(c.lessons) item)";
const courseFields = `c.id,c.title,c.description,c.category,c.level,c.skills,c.language,c.cover_url AS "coverUrl",
  c.outcomes,c.prerequisites,c.moderation_hidden_at AS "moderationHiddenAt",c.previous_version_id AS "previousVersionId",
  COALESCE(u.name,'Linkedup Pro') AS instructor, c.published_at AS "publishedAt", c.premium_only AS "premiumOnly",
  jsonb_array_length(c.lessons) AS "lessonCount", ${courseMinutes} AS minutes,
  c.assessment IS NOT NULL AS "hasAssessment",
  b.user_id IS NOT NULL AS saved, e.user_id IS NOT NULL AS enrolled, e.completed_lessons AS "completedLessons",
  CASE WHEN e.credential_hidden_at IS NULL THEN e.certificate_id END AS "certificateId",e.profile_visible AND e.credential_hidden_at IS NULL AS "onProfile"`;
const courseSource = `FROM learning_courses c LEFT JOIN "user" u ON u.id=c.instructor_id
  LEFT JOIN learning_bookmarks b ON b.course_id=c.id AND b.user_id=$1
  LEFT JOIN learning_enrollments e ON e.course_id=c.id AND e.user_id=$1`;
const newestVersion = `NOT EXISTS(SELECT 1 FROM learning_courses update_course
  WHERE update_course.previous_version_id=c.id AND update_course.published_at IS NOT NULL AND update_course.moderation_hidden_at IS NULL)`;

export function requireInstructor(user: Member) {
  if (!isLearningInstructor(user)) throw new ForbiddenException('Instructor access is required.');
}

export async function canAccessCourse(member: string, premium: boolean, instructor: string | null) {
  return !premium || instructor === member || (await memberAccess(member)).premiumCourses;
}
function coursePlanRequired(): never {
  return planRequired('This course requires a plan with Premium learning access.');
}

export async function learningCatalog(user: Member, filters: z.output<typeof catalogInput>) {
  const view = {
    explore: `c.published_at IS NOT NULL AND c.moderation_hidden_at IS NULL AND ${newestVersion}`,
    mine: 'c.published_at IS NOT NULL AND e.user_id IS NOT NULL',
    saved: 'c.published_at IS NOT NULL AND c.moderation_hidden_at IS NULL AND b.user_id IS NOT NULL',
    studio: 'c.instructor_id=$1'
  }[filters.view];
  if (filters.view === 'studio') requireInstructor(user);
  const size = 16;
  const { rows } = await db.query(`WITH preferences AS (
      SELECT COALESCE((SELECT career_goal FROM learning_preferences WHERE user_id=$1),'') goal,
        COALESCE((SELECT skills FROM profiles WHERE user_id=$1),'{}') skills
    ), catalog AS (
      SELECT ${courseFields},e.completed_at AS "completedAt",resume.lesson AS "resumeLesson",
        CASE WHEN preferences.goal<>'' AND EXISTS (SELECT 1 FROM learning_path_courses pc JOIN learning_paths p ON p.id=pc.path_id
          WHERE pc.course_id=c.id AND lower(p.target_role)=lower(preferences.goal)) THEN 'Part of your ' || preferences.goal || ' path'
          WHEN shared.skills IS NOT NULL THEN 'Build on ' || shared.skills END AS recommendation,
        resume.opened_at
      ${courseSource} CROSS JOIN preferences LEFT JOIN LATERAL (
        SELECT progress.lesson,progress.opened_at FROM learning_lesson_progress progress
        WHERE progress.user_id=$1 AND progress.course_id=c.id AND progress.opened_at IS NOT NULL
        ORDER BY progress.opened_at DESC,progress.lesson DESC LIMIT 1
      ) resume ON true CROSS JOIN LATERAL (
        SELECT string_agg(DISTINCT s,', ' ORDER BY s) AS skills FROM unnest(c.skills) s
        JOIN unnest(preferences.skills) own ON lower(s)=lower(own)
      ) shared
      WHERE ${view} AND ($2='' OR strpos(lower(concat_ws(' ',c.title,c.description,c.category,u.name,array_to_string(c.skills,' '))),lower($2))>0)
        AND ($3='' OR EXISTS(SELECT 1 FROM unnest(c.skills) skill WHERE lower(skill)=lower($3)))
        AND ($4='' OR c.category=$4) AND ($5='' OR c.level=$5) AND ($6='' OR c.language=$6)
        AND ($7='' OR c.premium_only=($7='premium'))
        AND ($11='' OR ($11='in-progress' AND e.completed_at IS NULL) OR ($11='completed' AND e.completed_at IS NOT NULL))
    ) SELECT * FROM catalog WHERE $8='' OR ($8='short' AND minutes<=30)
       OR ($8='medium' AND minutes BETWEEN 31 AND 90) OR ($8='long' AND minutes>90)
    ORDER BY CASE WHEN $9='explore' AND $2='' THEN recommendation IS NULL ELSE true END,
      CASE WHEN $9='mine' THEN opened_at END DESC NULLS LAST,
      "publishedAt" DESC NULLS FIRST,id DESC LIMIT ${size + 1} OFFSET $10`,
  [user.id,filters.q,filters.skill,filters.category,filters.level,filters.language,filters.access,filters.duration,filters.view,filters.offset,filters.status]);
  return { courses: rows.slice(0,size), next: rows.length > size ? filters.offset + size : null };
}

export async function searchCourses(query: string) {
  if (!query) return [];
  return (await db.query(`SELECT c.id,c.title,c.category FROM learning_courses c WHERE c.published_at IS NOT NULL AND c.moderation_hidden_at IS NULL AND ${newestVersion}
    AND strpos(lower(concat_ws(' ',c.title,c.description,c.category,array_to_string(c.skills,' '))),lower($1))>0
    ORDER BY (strpos(lower(c.title),lower($1))>0) DESC,c.published_at DESC,c.id DESC LIMIT 4`, [query])).rows;
}

export async function pathOptions(user: Member) {
  requireInstructor(user);
  return (await db.query(`SELECT c.id,c.title FROM learning_courses c WHERE c.published_at IS NOT NULL AND c.moderation_hidden_at IS NULL AND ${newestVersion}
    ORDER BY lower(c.title),c.id`)).rows;
}

export async function relatedCourses(skills: string[]) {
  return (await db.query(`SELECT c.id,c.title,c.level,c.premium_only AS "premiumOnly",c.skills,relevance.skills AS "matchingSkills"
    FROM learning_courses c CROSS JOIN LATERAL (
      SELECT count(DISTINCT lower(skill)) AS matches,ARRAY_AGG(DISTINCT sought ORDER BY sought) AS skills
      FROM unnest(c.skills) skill JOIN unnest($1::text[]) sought ON lower(skill)=lower(sought)
    ) relevance
    WHERE c.published_at IS NOT NULL AND c.moderation_hidden_at IS NULL AND ${newestVersion} AND matches>0
    ORDER BY matches DESC,c.premium_only,c.published_at DESC,c.id DESC LIMIT 3`, [skills])).rows;
}

export async function courseDetail(user: Member, id: number) {
  const { rows: [course] } = await db.query(`SELECT ${courseFields},c.lessons,c.instructor_id,c.project_brief AS project,c.assessment,
      e.completed_at AS "completedAt", (SELECT json_agg(json_build_object('lesson',p.lesson,'seconds',p.seconds) ORDER BY p.opened_at DESC NULLS LAST)
      FROM learning_lesson_progress p WHERE p.user_id=$1 AND p.course_id=c.id) AS progress,
      (SELECT p.lesson FROM learning_lesson_progress p WHERE p.user_id=$1 AND p.course_id=c.id AND p.opened_at IS NOT NULL
        ORDER BY p.opened_at DESC,p.lesson DESC LIMIT 1) AS "resumeLesson",
      (SELECT max(newer.id) FROM learning_courses newer WHERE newer.previous_version_id=c.id AND newer.published_at IS NOT NULL AND newer.moderation_hidden_at IS NULL) AS "newerVersionId",
      (SELECT json_build_object('average',round(avg(r.stars),1)::float8,'count',count(*)::int,
        'mine',max(r.stars) FILTER (WHERE r.user_id=$1)) FROM learning_ratings r WHERE r.course_id=c.id) AS rating
    ${courseSource} WHERE c.id=$2 AND ((c.published_at IS NOT NULL AND (c.moderation_hidden_at IS NULL OR e.user_id IS NOT NULL)) OR ($3 AND c.instructor_id=$1))`,
  [user.id,id,isLearningInstructor(user)]);
  if (!course) throw new NotFoundException('This course is unavailable.');
  const { lessons,instructor_id,assessment: bank,...summary } = course;
  const canManage = instructor_id === user.id && isLearningInstructor(user);
  const locked = !await canAccessCourse(user.id,course.premiumOnly,instructor_id);
  return {
    ...summary, locked, canManage, hostedVideoAvailable: streamConfigured,
    assessment:bank ? { questionCount:bank.questionCount,passingScore:bank.passingScore } : null,
    lessons: (lessons as Lesson[]).map(({ title,minutes,notes,video,streamId,sampleVideo,exercise,quiz,preview,transcript,resources },index) => ({
      number: index+1,title,minutes,preview: Boolean(preview),hasVideo: Boolean(video || streamId || sampleVideo),
      ...(canManage || (course.enrolled && !locked) || (course.publishedAt && preview) ? {
        notes,video,sampleVideo,protectedVideo: Boolean(streamId),exercise,transcript,resources: resources ?? [],
        quiz: quiz && { prompt: quiz.prompt,choices: quiz.choices }
      } : {})
    })),
    ...(!course.publishedAt && canManage ? { draftLessons: lessons,draftAssessment:bank } : {})
  };
}

export async function saveCourse(user: Member, input: CourseInput, id?: number) {
  requireInstructor(user);
  const fields = [user.id,input.title,input.description,input.category,input.level,input.skills,JSON.stringify(input.lessons),
    input.premiumOnly,input.language,input.coverUrl,input.outcomes,input.prerequisites,input.project && JSON.stringify(input.project),
    input.assessment && JSON.stringify(input.assessment)];
  if (!id) {
    const { rows: [course] } = await db.query(`INSERT INTO learning_courses
      (instructor_id,title,description,category,level,skills,lessons,premium_only,language,cover_url,outcomes,prerequisites,project_brief,assessment)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`, fields);
    return course;
  }
  const { rowCount } = await db.query(`UPDATE learning_courses SET title=$2,description=$3,category=$4,level=$5,skills=$6,lessons=$7,
    premium_only=$8,language=$9,cover_url=$10,outcomes=$11,prerequisites=$12,project_brief=$13,assessment=$14
    WHERE instructor_id=$1 AND id=$15 AND published_at IS NULL`, [...fields,id]);
  if (!rowCount) throw new ConflictException('This draft is unavailable for editing.');
  return { id };
}

export async function publishCourse(user: Member, id: number) {
  requireInstructor(user);
  const { rows: [course] } = await db.query<{ published_at: string | null; lessons: Lesson[]; premium_only: boolean }>(
    'SELECT published_at,lessons,premium_only FROM learning_courses WHERE id=$1 AND instructor_id=$2',[id,user.id]);
  if (!course) throw new NotFoundException('This course is unavailable.');
  if (course.published_at) return { ok: true };
  if (course.premium_only && course.lessons.some((entry) => (entry.video || entry.sampleVideo) && !entry.preview)) {
    throw new BadRequestException('Use protected hosted video for Premium lessons. Public videos can be used for previews.');
  }
  await Promise.all([...new Set(course.lessons.map((entry) => entry.streamId).filter(Boolean))].map(validateStreamVideo));
  const result = await db.query(`UPDATE learning_courses c SET published_at=now()
    WHERE c.id=$1 AND c.instructor_id=$2 AND c.published_at IS NULL AND c.lessons=$3::jsonb AND c.premium_only=$4
    AND NOT EXISTS(SELECT 1 FROM learning_courses prior WHERE prior.id=c.previous_version_id AND prior.moderation_hidden_at IS NOT NULL)`,
  [id,user.id,JSON.stringify(course.lessons),course.premium_only]);
  if (!result.rowCount) throw new ConflictException('The course changed. Reload the draft before publishing.');
  return { ok: true };
}

export async function draftVersion(user: Member, id: number) {
  requireInstructor(user);
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const source = await client.query(`SELECT 1 FROM learning_courses
      WHERE id=$1 AND instructor_id=$2 AND published_at IS NOT NULL AND moderation_hidden_at IS NULL FOR UPDATE`,[id,user.id]);
    if (!source.rowCount) throw new NotFoundException('This published course is unavailable.');
    const { rows:[existing] } = await client.query<{ id:number; published_at:string | null }>(`SELECT id,published_at FROM learning_courses
      WHERE previous_version_id=$1 ORDER BY (published_at IS NOT NULL) DESC,id DESC LIMIT 1`,[id]);
    if (existing?.published_at) throw new ConflictException('Open the latest published version to start a new draft.');
    const draft = existing ?? (await client.query<{ id:number }>(`WITH version AS (INSERT INTO learning_courses
      (instructor_id,title,description,category,level,skills,lessons,premium_only,language,cover_url,outcomes,prerequisites,project_brief,assessment,previous_version_id)
      SELECT instructor_id,title,description,category,level,skills,lessons,premium_only,language,cover_url,outcomes,prerequisites,project_brief,assessment,id
      FROM learning_courses WHERE id=$1 RETURNING id
    ), copied AS (
      INSERT INTO learning_exercise_files(course_id,filename,content,mime)
      SELECT version.id,f.filename,f.content,f.mime FROM version CROSS JOIN learning_exercise_files f WHERE f.course_id=$1
    ) SELECT id FROM version`,[id])).rows[0];
    await client.query('COMMIT');
    return { id:draft.id };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

export async function readLesson(user: Member, courseId: number, number: number, access: 'enrolled' | 'playback' = 'enrolled') {
  const { rows: [entry] } = await db.query<{ lesson: Lesson | null; total: number; premium: boolean; instructor: string | null;
    enrolled: boolean; published: boolean; held: boolean; title: string; has_assessment: boolean }>(`SELECT c.lessons->($3::int-1) AS lesson, jsonb_array_length(c.lessons) AS total,
      c.assessment IS NOT NULL AS has_assessment,
      c.premium_only AS premium,c.instructor_id AS instructor,c.published_at IS NOT NULL AS published,c.moderation_hidden_at IS NOT NULL AS held,c.title,e.user_id IS NOT NULL AS enrolled
    FROM learning_courses c LEFT JOIN learning_enrollments e ON e.course_id=c.id AND e.user_id=$1 WHERE c.id=$2`,
  [user.id,courseId,number]);
  if (!entry?.lesson) throw new NotFoundException('This lesson is unavailable.');
  if (access==='playback' && ((entry.instructor===user.id && isLearningInstructor(user)) || (entry.published && !entry.held && entry.lesson.preview))) {
    return { ...entry,lesson:entry.lesson };
  }
  if (!entry.published || !entry.enrolled) throw new NotFoundException('Join the course to open this lesson.');
  if (!await canAccessCourse(user.id,entry.premium,entry.instructor)) coursePlanRequired();
  return { ...entry,lesson:entry.lesson };
}

export async function playback(user: Member, id: number, number: number) {
  const { lesson: entry } = await readLesson(user,id,number,'playback');
  if (!entry.streamId || !/^[a-f0-9]{32}$/i.test(entry.streamId)) throw new NotFoundException('This lesson has no protected video.');
  return signedPlayback(entry.streamId);
}

export async function enroll(userId: string, courseId: number) {
  const { rows: [course] } = await db.query<{ premium_only: boolean; instructor_id: string | null }>(
    'SELECT premium_only,instructor_id FROM learning_courses WHERE id=$1 AND published_at IS NOT NULL AND moderation_hidden_at IS NULL',[courseId]);
  if (!course) throw new NotFoundException('This course is unavailable.');
  if (!await canAccessCourse(userId,course.premium_only,course.instructor_id)) coursePlanRequired();
  const result = await db.query(`INSERT INTO learning_enrollments(user_id,course_id)
    SELECT $1,id FROM learning_courses WHERE id=$2 AND moderation_hidden_at IS NULL FOR SHARE
    ON CONFLICT(user_id,course_id) DO UPDATE SET course_id=EXCLUDED.course_id`,[userId,courseId]);
  if (!result.rowCount) throw new NotFoundException('This course is unavailable.');
  return { ok: true };
}

export async function bookmarkCourse(userId: string, courseId: number, active: boolean) {
  if (active) {
    const { rowCount } = await db.query(`INSERT INTO learning_bookmarks(user_id,course_id)
      SELECT $1,id FROM learning_courses WHERE id=$2 AND published_at IS NOT NULL AND moderation_hidden_at IS NULL
      ON CONFLICT (user_id,course_id) DO UPDATE SET course_id=EXCLUDED.course_id`, [userId,courseId]);
    if (!rowCount) throw new NotFoundException('This course is unavailable.');
  } else await db.query('DELETE FROM learning_bookmarks WHERE user_id=$1 AND course_id=$2',[userId,courseId]);
  return { ok: true };
}

export async function completeLesson(user: Member, courseId: number, number: number, answer?: number) {
  const entry = await readLesson(user,courseId,number);
  const { quiz } = entry.lesson;
  if (quiz && answer!==undefined) {
    await db.query(`INSERT INTO learning_lesson_answers(user_id,course_id,lesson,choice) VALUES($1,$2,$3,$4)
      ON CONFLICT(user_id,course_id,lesson,choice) DO UPDATE SET attempts=learning_lesson_answers.attempts+1`,[user.id,courseId,number,answer]);
  }
  if (quiz && answer !== quiz.answer) return { passed: false };
  await db.query(`WITH completed AS (
    UPDATE learning_enrollments SET completed_lessons=array_append(completed_lessons,$3),
      completed_at=CASE WHEN cardinality(completed_lessons)+1=$4 AND NOT $6 THEN now() ELSE completed_at END,
      certificate_id=CASE WHEN cardinality(completed_lessons)+1=$4 AND NOT $6 THEN $5 ELSE certificate_id END
    WHERE user_id=$1 AND course_id=$2 AND NOT ($3=ANY(completed_lessons)) RETURNING user_id,course_id
  ) INSERT INTO learning_lesson_progress(user_id,course_id,lesson,completed_at)
    SELECT user_id,course_id,$3,now() FROM completed ON CONFLICT(user_id,course_id,lesson)
    DO UPDATE SET completed_at=COALESCE(learning_lesson_progress.completed_at,EXCLUDED.completed_at)`,
  [user.id,courseId,number,entry.total,randomUUID(),entry.has_assessment]);
  return { passed:true,explanation:quiz?.explanation || '' };
}
