import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { db } from './database.js';
import { canAccessCourse, requireInstructor, type Member } from './learning.js';
import { planRequired } from './entitlements.js';
import { validatePdf, type ResumeUpload } from './resume.js';

async function exerciseAccess(user: Member, course: number) {
  const { rows:[entry] } = await db.query(`SELECT c.instructor_id,c.published_at,c.premium_only,e.user_id IS NOT NULL AS enrolled
    FROM learning_courses c LEFT JOIN learning_enrollments e ON e.course_id=c.id AND e.user_id=$1 WHERE c.id=$2`,[user.id,course]);
  if (entry?.instructor_id===user.id) { requireInstructor(user); return; }
  if (!entry?.published_at || !entry.enrolled) throw new NotFoundException('Enroll to access exercise files.');
  if (!await canAccessCourse(user.id,entry.premium_only,entry.instructor_id)) planRequired('These exercise files require Premium learning access.');
}

export async function listExerciseFiles(user: Member,course: number) {
  await exerciseAccess(user,course);
  return (await db.query(`SELECT id,filename,octet_length(content) AS size FROM learning_exercise_files WHERE course_id=$1 ORDER BY id`,[course])).rows;
}

export async function exerciseFile(user: Member,course: number,id: number) {
  await exerciseAccess(user,course);
  const { rows:[file] } = await db.query<{ filename:string;mime:string;content:Buffer }>(
    'SELECT filename,mime,content FROM learning_exercise_files WHERE course_id=$1 AND id=$2',[course,id]);
  if (!file) throw new NotFoundException('This exercise file is unavailable.');
  return file;
}

export async function uploadExerciseFile(user: Member,course: number,upload?: ResumeUpload) {
  requireInstructor(user);
  if (!upload) throw new BadRequestException('Choose a PDF exercise file.');
  const file = validatePdf(upload,'exercise file');
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const draft = await client.query('SELECT 1 FROM learning_courses WHERE id=$1 AND instructor_id=$2 AND published_at IS NULL FOR UPDATE',[course,user.id]);
    if (!draft.rowCount) throw new NotFoundException('Choose one of your course drafts.');
    const result = await client.query(`INSERT INTO learning_exercise_files(course_id,filename,content,mime)
      SELECT $1,$2,$3,'application/pdf' WHERE (SELECT count(*) FROM learning_exercise_files WHERE course_id=$1)<12 RETURNING id`,
    [course,file.filename,file.content]);
    if (!result.rowCount) throw new ConflictException('A course can contain up to 12 exercise files.');
    await client.query('COMMIT');
    return result.rows[0];
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

export async function deleteExerciseFile(user: Member,course: number,id: number) {
  requireInstructor(user);
  const result = await db.query(`WITH draft AS MATERIALIZED (
    SELECT id FROM learning_courses WHERE id=$1 AND instructor_id=$2 AND published_at IS NULL FOR UPDATE
  ) DELETE FROM learning_exercise_files f USING draft WHERE f.course_id=draft.id AND f.id=$3`,[course,user.id,id]);
  if (!result.rowCount) throw new NotFoundException('This exercise file is unavailable for editing.');
  return { ok:true };
}
