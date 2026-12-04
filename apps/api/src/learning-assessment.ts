import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { randomInt, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from './database.js';
import { planRequired } from './entitlements.js';
import { canAccessCourse, requireInstructor, type Assessment, type Lesson, type Member } from './learning.js';

export const assessmentAnswers = z.object({ answers:z.array(z.number().int().min(0).max(2)).min(3).max(12) });

type Attempt = { id:number; question_indices:number[]; score:number | null; passed:boolean | null; result:MarkedAnswer[] | null };
type MarkedAnswer = { question:number; choice:number; correct:boolean };

async function findAssessment(user:Member,course:number) {
  const { rows:[entry] } = await db.query<{ assessment:Assessment; premium:boolean; instructor:string | null; ready:boolean }>(`
    SELECT c.assessment,c.premium_only AS premium,c.instructor_id AS instructor,
      cardinality(e.completed_lessons)=jsonb_array_length(c.lessons) AS ready
    FROM learning_courses c JOIN learning_enrollments e ON e.course_id=c.id AND e.user_id=$1
    WHERE c.id=$2 AND c.published_at IS NOT NULL AND c.assessment IS NOT NULL`,[user.id,course]);
  if (!entry) throw new NotFoundException('Enroll in this course to access its assessment.');
  if (!await canAccessCourse(user.id,entry.premium,entry.instructor)) planRequired('This assessment requires Premium learning access.');
  return entry;
}

function resultFor(bank:Assessment,attempt?:Attempt) {
  if (!attempt || attempt.score===null || !attempt.result) return null;
  const skills = new Map<string,{ skill:string; correct:number; total:number }>();
  const practice = new Map<number,Set<string>>();
  for (const mark of attempt.result) {
    const question = bank.questions[mark.question];
    const key = question.skill.toLowerCase();
    const skill = skills.get(key) ?? { skill:question.skill,correct:0,total:0 };
    skill.total++;
    if (mark.correct) skill.correct++;
    else {
      const topics = practice.get(question.lesson) ?? new Set<string>();
      topics.add(question.skill);
      practice.set(question.lesson,topics);
    }
    skills.set(key,skill);
  }
  return { id:attempt.id,score:attempt.score,passed:attempt.passed,skills:[...skills.values()],
    practice:[...practice].map(([lesson,topics]) => ({ lesson,skills:[...topics] })),
    review:attempt.passed ? attempt.result.map((mark) => {
      const question = bank.questions[mark.question];
      return { prompt:question.prompt,answer:question.choices[question.answer],explanation:question.explanation };
    }) : [] };
}

function openAttempt(bank:Assessment,attempt?:Attempt) {
  if (!attempt) return null;
  return { id:attempt.id,questions:attempt.question_indices.map((index) => {
    const { prompt,choices } = bank.questions[index];
    return { prompt,choices };
  }) };
}

export async function assessmentStatus(user:Member,course:number) {
  const { assessment:bank,ready } = await findAssessment(user,course);
  const { rows } = await db.query<Attempt>(`SELECT id,question_indices,score,passed,result
    FROM learning_assessment_attempts WHERE user_id=$1 AND course_id=$2 ORDER BY id DESC LIMIT 2`,[user.id,course]);
  return { ready,passingScore:bank.passingScore,questionCount:bank.questionCount,
    active:openAttempt(bank,rows.find((row) => row.score===null)),latest:resultFor(bank,rows.find((row) => row.score!==null)) };
}

export async function startAssessment(user:Member,course:number) {
  const { assessment:bank,ready } = await findAssessment(user,course);
  if (!ready) throw new BadRequestException('Finish every lesson before starting the assessment.');
  const sequence = bank.questions.map((_,index) => index);
  for (let index=sequence.length-1;index>0;index--) {
    const other = randomInt(index+1);
    [sequence[index],sequence[other]] = [sequence[other],sequence[index]];
  }
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const enrollment = await client.query('SELECT certificate_id FROM learning_enrollments WHERE user_id=$1 AND course_id=$2 FOR UPDATE',[user.id,course]);
    if (enrollment.rows[0]?.certificate_id) throw new ConflictException('You have already passed this assessment.');
    const { rows:[attempt] } = await client.query<Attempt>(`INSERT INTO learning_assessment_attempts(user_id,course_id,question_indices)
      VALUES($1,$2,$3) ON CONFLICT(user_id,course_id) WHERE finished_at IS NULL DO UPDATE
      SET question_indices=learning_assessment_attempts.question_indices RETURNING id,question_indices`,[user.id,course,sequence.slice(0,bank.questionCount)]);
    await client.query('COMMIT');
    return openAttempt(bank,attempt);
  } catch (failure) {
    await client.query('ROLLBACK');
    throw failure;
  } finally { client.release(); }
}

export async function gradeAssessment(user:Member,course:number,id:number,answers:number[]) {
  const { assessment:bank } = await findAssessment(user,course);
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT 1 FROM learning_enrollments WHERE user_id=$1 AND course_id=$2 FOR UPDATE',[user.id,course]);
    const { rows:[attempt] } = await client.query<Attempt>(`SELECT id,question_indices,score,passed,result
      FROM learning_assessment_attempts WHERE user_id=$1 AND course_id=$2 AND id=$3 FOR UPDATE`,[user.id,course,id]);
    if (!attempt) throw new NotFoundException('This assessment attempt is unavailable.');
    if (attempt.score!==null) {
      await client.query('COMMIT');
      return resultFor(bank,attempt);
    }
    if (answers.length!==attempt.question_indices.length) throw new BadRequestException('Answer every question before submitting.');
    const result = attempt.question_indices.map((question,index) => ({
      question,choice:answers[index],correct:bank.questions[question].answer===answers[index]
    }));
    const score = Math.floor(100*result.filter((item) => item.correct).length/result.length);
    const passed = score>=bank.passingScore;
    await client.query(`UPDATE learning_assessment_attempts SET score=$2,passed=$3,result=$4,finished_at=now() WHERE id=$1`,
      [id,score,passed,JSON.stringify(result)]);
    if (passed) await client.query(`UPDATE learning_enrollments SET completed_at=now(),certificate_id=$3
      WHERE user_id=$1 AND course_id=$2 AND certificate_id IS NULL`,[user.id,course,randomUUID()]);
    await client.query('COMMIT');
    return resultFor(bank,{ ...attempt,score,passed,result });
  } catch (failure) {
    await client.query('ROLLBACK');
    throw failure;
  } finally { client.release(); }
}

export async function courseAnalytics(user:Member,course:number) {
  requireInstructor(user);
  const { rows:[content] } = await db.query<{ lessons:Lesson[]; assessment:Assessment | null }>(
    'SELECT lessons,assessment FROM learning_courses WHERE id=$1 AND instructor_id=$2',[course,user.id]);
  if (!content) throw new NotFoundException('This course is unavailable.');
  const [totals,progress,wrong,assessmentWrong] = await Promise.all([
    db.query(`SELECT
      (SELECT count(*)::int FROM learning_enrollments WHERE course_id=$1) AS enrolled,
      (SELECT count(*)::int FROM learning_enrollments WHERE course_id=$1 AND completed_at IS NOT NULL) AS completed,
      (SELECT count(*)::int FROM learning_submissions WHERE course_id=$1 AND status IN ('submitted','resubmitted')) AS pending,
      (SELECT count(*)::int FROM learning_assessment_attempts WHERE course_id=$1 AND finished_at IS NOT NULL) AS attempts,
      (SELECT count(*)::int FROM learning_assessment_attempts WHERE course_id=$1 AND passed) AS passed`,[course]),
    db.query<{ lesson:number; started:number; finished:number; inactive:number }>(`SELECT milestone.lesson,
      count(*) FILTER (WHERE milestone.opened_at IS NOT NULL OR milestone.finished)::int AS started,
      count(*) FILTER (WHERE milestone.finished)::int AS finished,
      count(*) FILTER (WHERE NOT milestone.finished AND milestone.opened_at<now()-interval '7 days')::int AS inactive
      FROM (
        SELECT COALESCE(l.lesson,legacy.lesson) AS lesson,l.opened_at,l.completed_at IS NOT NULL OR legacy.lesson IS NOT NULL AS finished
        FROM (SELECT * FROM learning_lesson_progress WHERE course_id=$1) l
        FULL JOIN (
          SELECT e.user_id,completed.lesson FROM learning_enrollments e
          CROSS JOIN unnest(e.completed_lessons) AS completed(lesson)
          WHERE e.course_id=$1
        ) legacy ON legacy.user_id=l.user_id AND legacy.lesson=l.lesson
      ) milestone GROUP BY milestone.lesson`,[course]),
    db.query<{ lesson:number; choice:number; count:number }>(`SELECT lesson,choice,sum(attempts)::int AS count
      FROM learning_lesson_answers WHERE course_id=$1 GROUP BY lesson,choice`,[course]),
    db.query<{ question:number; count:number }>(`SELECT (answer->>'question')::int AS question,count(*)::int AS count
      FROM learning_assessment_attempts a CROSS JOIN jsonb_array_elements(a.result) answer
      WHERE a.course_id=$1 AND NOT (answer->>'correct')::boolean
      GROUP BY 1 ORDER BY 2 DESC,1 LIMIT 5`,[course])
  ]);
  return { ...totals.rows[0],
    lessons:content.lessons.map((lesson,index) => {
      const number = index+1;
      const stats = progress.rows.find((row) => row.lesson===number);
      const misses = wrong.rows.filter((row) => row.lesson===number && row.choice!==lesson.quiz?.answer)
        .sort((left,right) => right.count-left.count);
      return { number,title:lesson.title,started:stats?.started ?? 0,finished:stats?.finished ?? 0,inactive:stats?.inactive ?? 0,
        commonWrong:misses.length && lesson.quiz ? { choice:lesson.quiz.choices[misses[0].choice],count:misses[0].count } : null };
    }),
    assessmentQuestions:assessmentWrong.rows.map(({ question,count }) => ({ prompt:content.assessment?.questions[question]?.prompt,count }))
  };
}
