import { BadRequestException, Body, Controller, Get, Patch, Query, Req, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { read, requireUser } from './access.js';
import { db, emailEnabled } from './database.js';
import { profileEntry, saveProfileEntry } from './profile-details.js';

const goal = z.enum(['jobs', 'hiring', 'network', 'portfolio']);
const schools = [
  'Anna University', 'Banaras Hindu University', 'Birla Institute of Technology and Science, Pilani',
  'Delhi Technological University', 'Indian Institute of Technology Bombay', 'Indian Institute of Technology Delhi',
  'Indian Institute of Technology Madras', 'Indian Institute of Science', 'Jamia Millia Islamia',
  'Savitribai Phule Pune University', 'University of Calcutta', 'University of Delhi', 'University of Hyderabad',
  'University of Mumbai', 'Massachusetts Institute of Technology', 'Stanford University', 'University of Oxford',
  'University of Toronto'
];
const requiredText = (label: string) => z.string().trim().min(1, `Enter ${label}.`).max(120);
const optionalText = (max: number) => z.string().trim().max(max).default('');
const basics = z.object({
  location: optionalText(100),
  skills: z.array(z.string().trim().min(1).max(50)).max(3, 'Add up to three skills.').default([])
    .transform((skills) => [...new Map(skills.map((skill) => [skill.toLowerCase(), skill])).values()])
});
const professionalDetails = z.discriminatedUnion('status', [
  basics.extend({ status: z.literal('employed'), title: requiredText('your current designation'), company: requiredText('your company'),
    startMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Enter a valid joining month.').nullable().default(null) }),
  basics.extend({ status: z.literal('student'), school: requiredText('your school or university'), course: requiredText('your course'),
    graduationYear: z.number().int().min(1900).max(2100) }),
  basics.extend({ status: z.literal('self-employed'), title: requiredText('your professional title'),
    category: requiredText('your work category'), company: optionalText(120) }),
  basics.extend({ status: z.literal('between-jobs'), targetRole: requiredText('the role you’re looking for'),
    title: optionalText(120), company: optionalText(120) }),
  basics.extend({ status: z.literal('starting-career'), targetRole: requiredText('the role you’re interested in') })
]).superRefine((details, ctx) => {
  if (details.status === 'starting-career' && details.skills.length < 2) {
    ctx.addIssue({ code: 'custom', message: 'Add at least two different skills.' });
  }
  if (details.status === 'between-jobs' && Boolean(details.title) !== Boolean(details.company)) {
    ctx.addIssue({ code: 'custom', message: 'Enter both the previous designation and company, or leave both blank.' });
  }
});
const onboardingUpdate = z.discriminatedUnion('action', [
  z.object({ action: z.literal('details'), details: professionalDetails }),
  z.object({ action: z.literal('finish'), goal }),
  z.object({ action: z.literal('defer') })
]);
type Details = z.output<typeof professionalDetails>;
type Status = 'pending' | 'deferred' | 'complete';
type Progress = { status: Status; details: Details | null; goal: z.output<typeof goal> | null };

function profileFromDetails(details: Details) {
  switch (details.status) {
    case 'employed':
      return { headline: `${details.title} at ${details.company}`, targetRole: details.title, entry: {
        kind: 'experience', title: details.title, organization: details.company, startMonth: details.startMonth, current: true
      } };
    case 'student':
      return { headline: `${details.course} student at ${details.school}`, targetRole: '', entry: {
        kind: 'education', title: details.course, organization: details.school,
        description: `Expected graduation: ${details.graduationYear}`, current: true
      } };
    case 'self-employed':
      return { headline: `${details.title} · ${details.category}`, targetRole: details.title, entry: {
        kind: 'experience', title: details.title, organization: details.company || 'Self-employed',
        description: details.category, current: true
      } };
    case 'between-jobs':
      return { headline: details.title || details.targetRole, targetRole: details.targetRole, entry: details.title ? {
        kind: 'experience', title: details.title, organization: details.company, current: false
      } : null };
    case 'starting-career':
      return { headline: details.targetRole, targetRole: details.targetRole, entry: null };
  }
}

async function applyDetails(client: PoolClient, member: string, details: Details) {
  const { headline, targetRole, entry } = profileFromDetails(details);
  await client.query(`INSERT INTO profiles(user_id,headline,location,skills) VALUES ($1,$2,$3,$4)
    ON CONFLICT(user_id) DO UPDATE SET headline=COALESCE(NULLIF(profiles.headline,''),EXCLUDED.headline),
      location=COALESCE(NULLIF(profiles.location,''),EXCLUDED.location),
      skills=CASE WHEN cardinality(profiles.skills)=0 THEN EXCLUDED.skills ELSE profiles.skills END`,
  [member, headline.slice(0, 140), details.location, details.skills]);

  if (entry) {
    const fields = read(profileEntry, entry);
    const existing = await client.query(`SELECT 1 FROM profile_entries WHERE user_id=$1 AND kind=$2
      AND lower(title)=lower($3) AND lower(organization)=lower($4) LIMIT 1`,
    [member, fields.kind, fields.title, fields.organization]);
    if (!existing.rowCount) await saveProfileEntry(member, fields, undefined, client);
  }
  return targetRole;
}

@Controller('api/onboarding')
export class OnboardingController {
  @Get('schools')
  async schoolSuggestions(@Req() request: Request, @Query('q') rawQuery: unknown) {
    await requireUser(request);
    const query = read(z.string().trim().min(2).max(120), rawQuery);
    const { rows } = await db.query<{ name: string }>(`WITH schools AS (
      SELECT unnest($2::text[]) AS name
      UNION ALL
      SELECT e.organization FROM profile_entries e JOIN profiles p ON p.user_id=e.user_id
      JOIN "user" u ON u.id=p.user_id
      WHERE e.kind='education' AND p.public_profile AND 'career'=ANY(p.public_sections) AND ($3 OR u."emailVerified")
    ) SELECT min(name) AS name FROM schools WHERE strpos(lower(name),lower($1))>0
      GROUP BY lower(name) ORDER BY (strpos(lower(name),lower($1))=1) DESC,lower(name) LIMIT 6`,
    [query, schools, !emailEnabled]);
    return rows.map(({ name }) => name);
  }

  @Get()
  async progress(@Req() request: Request) {
    const { id } = await requireUser(request);
    const { rows: [progress] } = await db.query<Progress>(`SELECT u."onboardingStatus" AS status,s.details,s.goal
      FROM "user" u LEFT JOIN member_onboarding s ON s.user_id=u.id WHERE u.id=$1`, [id]);
    if (!progress) throw new UnauthorizedException('Sign in to continue.');
    return progress;
  }

  @Patch()
  async update(@Req() request: Request, @Body() body: unknown) {
    const { id } = await requireUser(request);
    const update = read(onboardingUpdate, body);
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const { rows: [member] } = await client.query<Pick<Progress, 'status'>>(
        'SELECT "onboardingStatus" AS status FROM "user" WHERE id=$1 FOR UPDATE', [id]);
      if (!member) throw new UnauthorizedException('Sign in to continue.');
      const { rows: [saved] } = await client.query<Pick<Progress, 'details' | 'goal'>>(
        'SELECT details,goal FROM member_onboarding WHERE user_id=$1', [id]);
      let progress: Progress = { status: member.status, details: saved?.details ?? null, goal: saved?.goal ?? null };

      if (member.status !== 'complete') {
        if (update.action === 'details') {
          await client.query(`INSERT INTO member_onboarding(user_id,details) VALUES($1,$2)
            ON CONFLICT(user_id) DO UPDATE SET details=EXCLUDED.details`, [id, JSON.stringify(update.details)]);
          progress = { ...progress, details: update.details };
        } else if (update.action === 'defer') {
          await client.query(`UPDATE "user" SET "onboardingStatus"='deferred' WHERE id=$1`, [id]);
          progress = { ...progress, status: 'deferred' };
        } else {
          if (!progress.details) throw new BadRequestException('Save your professional details before choosing a goal.');
          const targetRole = await applyDetails(client, id, progress.details);
          await client.query(`UPDATE member_onboarding SET details=NULL,goal=$2,professional_status=$3,target_role=$4 WHERE user_id=$1`,
            [id, update.goal, progress.details.status, targetRole]);
          await client.query(`UPDATE "user" SET "onboardingStatus"='complete' WHERE id=$1`, [id]);
          progress = { status: 'complete', details: null, goal: update.goal };
        }
      }
      await client.query('COMMIT');
      return progress;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
