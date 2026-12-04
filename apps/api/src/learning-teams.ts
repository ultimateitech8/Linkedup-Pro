import { BadRequestException, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { positiveId } from './access.js';
import { managesCompany } from './company-access.js';
import { db } from './database.js';
import { notifyMember } from './realtime.js';
import type { Member } from './learning.js';

export const assignmentInput = z.object({
  pathId:positiveId, employeeIds:z.array(z.string().min(1).max(128)).min(1).max(50).transform((ids) => [...new Set(ids)]),
  dueOn:z.iso.date()
});

const employed = (company: string, member: string) => `EXISTS(SELECT 1 FROM company_members m WHERE m.company_id=${company}
  AND m.user_id=${member} AND m.role IN ('employee','admin'))`;
const assignmentDetails = `SELECT a.id,a.company_id AS "companyId",c.name AS company,a.path_id AS "pathId",p.title AS path,
  a.due_on::text AS "dueOn",employee.name,employee.id AS "employeeId",count(pc.course_id)::int AS total,
  count(e.completed_at)::int AS completed,count(e.user_id)::int AS enrolled,
  CASE WHEN count(e.completed_at)=count(pc.course_id) THEN 'Completed'
    WHEN a.due_on<(now() AT TIME ZONE 'UTC')::date THEN 'Overdue'
    WHEN count(e.user_id)>0 THEN 'In progress' ELSE 'Assigned' END AS status
  FROM learning_assignments a JOIN professional_companies c ON c.id=a.company_id JOIN learning_paths p ON p.id=a.path_id
  JOIN "user" employee ON employee.id=a.employee_id JOIN learning_path_courses pc ON pc.path_id=p.id
  LEFT JOIN learning_enrollments e ON e.user_id=a.employee_id AND e.course_id=pc.course_id`;
const groupAssignments = 'GROUP BY a.id,c.name,p.title,employee.id ORDER BY a.due_on,a.id DESC LIMIT 250';

export async function myTraining(user: Member) {
  const { rows: companies } = await db.query(`SELECT c.id,c.name FROM professional_companies c
    WHERE ${managesCompany('c.id','$1')} ORDER BY lower(c.name),c.id`,[user.id]);
  const { rows: assignments } = await db.query(`${assignmentDetails} WHERE a.employee_id=$1 AND ${employed('a.company_id','$1')} ${groupAssignments}`,[user.id]);
  return { companies,assignments };
}

export async function companyTraining(user: Member, company: number) {
  const grant = await db.query(`SELECT ${managesCompany('$2','$1')} AS allowed`,[user.id,company]);
  if (!grant.rows[0].allowed) throw new NotFoundException('This training workspace is unavailable.');
  const [employees,assignments] = await Promise.all([
    db.query(`SELECT u.id,u.name FROM company_members m JOIN "user" u ON u.id=m.user_id
      WHERE m.company_id=$2 AND m.role IN ('employee','admin') AND ${managesCompany('$2','$1')} ORDER BY lower(u.name),u.id`,[user.id,company]),
    db.query(`${assignmentDetails} WHERE a.company_id=$2 AND ${managesCompany('$2','$1')}
      AND ${employed('a.company_id','a.employee_id')} ${groupAssignments}`,[user.id,company])
  ]);
  return { employees:employees.rows,assignments:assignments.rows };
}

export async function assignPath(user: Member, company: number, input: z.output<typeof assignmentInput>) {
  const { rows: [result] } = await db.query(`WITH authorized AS (
      SELECT member FROM unnest($4::text[]) member WHERE ${managesCompany('$2','$1')} AND ${employed('$2','member')}
    ), inserted AS (
      INSERT INTO learning_assignments(company_id,path_id,employee_id,due_on)
      SELECT $2,p.id,member,$5 FROM authorized CROSS JOIN learning_paths p
      WHERE p.id=$3 AND $5 >= (now() AT TIME ZONE 'UTC')::date
        AND (SELECT count(*) FROM authorized)=cardinality($4::text[])
      ON CONFLICT(company_id,path_id,employee_id) DO NOTHING RETURNING employee_id
    ), notified AS (
      INSERT INTO notifications(user_id,category,message)
      SELECT employee_id,'Learning','A company administrator assigned you a learning path.' FROM inserted RETURNING user_id
    ) SELECT count(*)::int AS eligible,ARRAY(SELECT user_id FROM notified) AS notified
    FROM authorized JOIN learning_paths p ON p.id=$3 WHERE $5 >= (now() AT TIME ZONE 'UTC')::date`,
  [user.id,company,input.pathId,input.employeeIds,input.dueOn]);
  if (result.eligible!==input.employeeIds.length) throw new BadRequestException('Choose a learning path, current employees, and a deadline today or later.');
  result.notified.forEach((member: string) => notifyMember(member));
  return { ok:true,assigned:result.notified.length };
}

export async function removeAssignment(user: Member, company: number, assignment: number) {
  const result = await db.query(`DELETE FROM learning_assignments WHERE id=$3 AND company_id=$2 AND ${managesCompany('$2','$1')}`,
  [user.id,company,assignment]);
  if (!result.rowCount) throw new NotFoundException('This learning assignment is unavailable.');
  return { ok:true };
}
