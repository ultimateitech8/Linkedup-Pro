import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { notifyMember } from './realtime.js';
import { z } from 'zod';
import { positiveId } from './access.js';
import { requestAi } from './ai-provider.js';
import { managesJob } from './company-access.js';
import { db } from './database.js';
import { jobFields, openJob } from './jobs-query.js';
import { jobEmploymentTypes, jobWorkModes, listedSkills } from './job-skills.js';

const optionalText = (max: number) => z.string().trim().max(max).default('');
export const applicationStages = z.enum(['In review','Shortlisted','Interview','Offer','Hired','Not selected']);

export async function moveApplication(member: string, id: number, status: z.output<typeof applicationStages>,
  integration?: { company: number; version: number; connector: number }) {
  const client = await db.connect();
  let recipient: string | undefined;
  let version: number;
  try {
    await client.query('BEGIN');
    const { rows: [application] } = await client.query(`SELECT a.user_id,j.title,j.closed,j.moderation_hidden_at
      FROM applications a JOIN jobs j ON j.id=a.job_id
      WHERE a.id=$1 AND ${managesJob('$2')} AND ($3::int IS NULL OR j.company_id=$3)
        AND ($4::int IS NULL OR EXISTS (SELECT 1 FROM connected_integrations conn WHERE conn.id=$4
          AND conn.owner_id=$2 AND conn.company_id=$3 AND conn.kind='ats'
          AND conn.revoked_at IS NULL AND conn.expires_at>now())) FOR UPDATE OF j`,
    [id,member,integration?.company ?? null,integration?.connector ?? null]);
    if (!application || application.closed || application.moderation_hidden_at) throw new NotFoundException('This application is unavailable.');
    const { rows: [latest] } = await client.query<{ id: number; status: string }>(
      'SELECT id,status FROM application_events WHERE application_id=$1 ORDER BY id DESC LIMIT 1', [id]);
    version = latest?.id ?? 0;
    if (latest?.status !== status) {
      if (integration && integration.version!==version) throw new ConflictException('The application changed. Load its current version and retry.');
      const { rows: [event] } = await client.query<{ id: number }>(
        'INSERT INTO application_events(application_id,status) VALUES($1,$2) RETURNING id', [id,status]);
      version = event.id;
      await client.query("INSERT INTO notifications(user_id,message,category) VALUES($1,$2,'Jobs')",
        [application.user_id,`${application.title}: ${status}.`]);
      recipient = application.user_id;
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  if (recipient) notifyMember(recipient);
  return { ok: true, version };
}
export const experienceLevels = ['Entry level','Mid-level','Senior','Lead','Executive'] as const;
export const salaryCurrencies = ['INR','USD','EUR','GBP','CAD','AUD'] as const;
const screeningQuestions = z.array(z.string().trim().min(1).max(160)).max(6)
  .refine((items) => new Set(items.map((item) => item.toLowerCase())).size === items.length, 'Use distinct screening questions.');
const applyUrl = z.union([z.literal(''),z.url({ protocol: /^https?$/ }).max(2048)]);
export const jobListingInput = z.object({
  title: z.string().trim().min(1).max(120), company: optionalText(100), companyId: positiveId.optional(),
  location: z.string().trim().min(1).max(120), workMode: jobWorkModes, employmentType: jobEmploymentTypes,
  salary: z.string().trim().min(1).max(80), description: z.string().trim().min(1).max(4000),
  responseDate: z.iso.date(), requiredSkills: listedSkills.default([]), publiclyListed: z.boolean().default(false),
  applicationDeadline: z.union([z.iso.date(), z.literal(''), z.null()]).optional(),
  interviewStages: z.array(z.string().trim().min(1).max(100)).max(8).optional(),
  screeningQuestions: screeningQuestions.default([]), applyUrl: applyUrl.default(''),
  experienceLevel: z.union([z.enum(experienceLevels),z.literal('')]).default(''),
  salaryMin: z.number().int().min(0).max(100_000_000).nullable().default(null),
  salaryCurrency: z.union([z.enum(salaryCurrencies),z.literal('')]).default('')
}).superRefine((item, ctx) => {
  if (Boolean(item.salaryCurrency) !== (item.salaryMin !== null)) ctx.addIssue({ code: 'custom', message: 'Enter the annual minimum and currency together.' });
  if (item.applyUrl && item.screeningQuestions.length) ctx.addIssue({ code: 'custom', message: 'Screening questions are available for applications collected here.' });
  if (item.applicationDeadline && item.responseDate < item.applicationDeadline)
    ctx.addIssue({ code: 'custom', message: 'The expected response date must be on or after the application deadline.' });
});

const applicationAnswerInput = z.array(z.object({
  question: z.string().min(1).max(160), answer: z.string().trim().min(1).max(700)
})).max(6);
export function applicationAnswers(raw: unknown, questions: string[]) {
  let input = raw ?? [];
  if (typeof input === 'string') {
    try { input = JSON.parse(input); } catch { throw new BadRequestException('Check your screening answers.'); }
  }
  const result = applicationAnswerInput.safeParse(input);
  if (!result.success || result.data.length !== questions.length || result.data.some((item,index) => item.question !== questions[index])) {
    throw new BadRequestException('Answer every screening question. Refresh the listing if the questions changed.');
  }
  return result.data;
}

const jobFilters = z.object({
  q: optionalText(120), location: optionalText(120),
  mode: z.union([jobWorkModes,z.literal('')]).default(''),
  type: z.union([jobEmploymentTypes,z.literal('')]).default('')
});
export const jobFinderInput = jobFilters.extend({
  companyId: positiveId.optional(),
  postedWithin: z.enum(['24h','7d','30d']).optional(),
  applyType: z.enum(['internal','external']).optional(),
  experience: z.union([z.enum(experienceLevels),z.literal('')]).default(''),
  salary: z.preprocess((value) => value === '' ? undefined : value, z.coerce.number().int().min(0).max(100_000_000).optional()),
  currency: z.union([z.enum(salaryCurrencies),z.literal('')]).default(''),
  recommend: z.enum(['yes','no']).default('no'),
  page: z.coerce.number().int().min(1).max(500).default(1)
}).refine((value) => value.salary === undefined || value.currency, 'Choose a currency for the minimum salary.');
export const alertInput = jobFilters.extend({ companyId: positiveId.optional() }).refine(
  (item) => Boolean(item.q || item.location || item.mode || item.type || item.companyId), 'Choose at least one filter for this alert.');

const skillScore = (required: string, profile: string) => `(SELECT count(*)::int FROM unnest(${required}) skill
  WHERE EXISTS(SELECT 1 FROM unnest(${profile}) possessed WHERE lower(btrim(possessed))=lower(btrim(skill))))`;
const jobKeyword = "lower(concat_ws(' ',j.title,j.description,COALESCE(c.name,j.company),array_to_string(j.required_skills,' ')))";
const postedHours = { '24h': 24, '7d': 168, '30d': 720 };
const jobsPageSize = 24;
export async function findJobs(member: string, filter: z.output<typeof jobFinderInput>) {
  const { rows } = await db.query(`SELECT ${jobFields}, ${skillScore('j.required_skills','p.skills')} AS "matchedSkills"
    FROM jobs j LEFT JOIN professional_companies c ON c.id=j.company_id LEFT JOIN profiles p ON p.user_id=$1
    LEFT JOIN member_onboarding setup ON setup.user_id=$1
    WHERE ${openJob} AND ($2='' OR strpos(${jobKeyword},lower($2))>0)
      AND ($3='' OR strpos(lower(j.location),lower($3))>0) AND ($4='' OR j.work_mode=$4) AND ($5='' OR j.employment_type=$5)
      AND ($6='' OR j.experience_level=$6) AND ($7::int IS NULL OR j.salary_min>=$7) AND ($8='' OR j.salary_currency=$8)
      AND ($11::int IS NULL OR j.company_id=$11)
      AND ($12::int IS NULL OR j.created_at>=now()-$12*interval '1 hour')
      AND ($13::text IS NULL OR (NULLIF(j.apply_url,'') IS NOT NULL)=($13='external'))
    ORDER BY CASE WHEN $9='yes' AND setup.target_role<>'' AND strpos(lower(j.title),lower(setup.target_role))>0 THEN 1 ELSE 0 END DESC,
      CASE WHEN $9='yes' THEN ${skillScore('j.required_skills','p.skills')} ELSE 0 END DESC,j.created_at DESC,j.id DESC
    LIMIT ${jobsPageSize + 1} OFFSET $10`, [member,filter.q,filter.location,filter.mode,filter.type,filter.experience,filter.salary ?? null,filter.currency,
      filter.recommend,(filter.page-1)*jobsPageSize,filter.companyId ?? null,
      filter.postedWithin ? postedHours[filter.postedWithin] : null,filter.applyType ?? null]);
  return { jobs: rows.slice(0,jobsPageSize), more: filter.page < 500 && rows.length > jobsPageSize };
}

export async function savedJobs(member: string, after?: number) {
  const { rows } = await db.query<{ id: number }>(`SELECT ${jobFields}
    FROM saved_jobs saved JOIN jobs j ON j.id=saved.job_id
    WHERE saved.user_id=$1 AND j.publication_status='published' AND j.moderation_hidden_at IS NULL AND ($2::int IS NULL OR j.id<$2)
    ORDER BY j.id DESC LIMIT ${jobsPageSize + 1}`, [member,after ?? null]);
  const jobs = rows.slice(0,jobsPageSize);
  return { jobs, next: rows.length > jobsPageSize ? jobs[jobs.length - 1].id : null };
}

export async function saveAlert(member: string, fields: z.output<typeof alertInput>) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT id FROM "user" WHERE id=$1 FOR UPDATE', [member]);
    const { rows: [existing] } = await client.query(`SELECT count(*)::int AS total,
      bool_or(lower(keyword)=lower($2) AND lower(location)=lower($3) AND work_mode=$4 AND employment_type=$5 AND company_id IS NOT DISTINCT FROM $6) AS duplicate
      FROM job_alerts WHERE user_id=$1`, [member,fields.q,fields.location,fields.mode,fields.type,fields.companyId ?? null]);
    if (existing.duplicate) throw new ConflictException('You already have this job alert.');
    if (existing.total>=20) throw new BadRequestException('Remove an old alert before creating another.');
    const result = await client.query(`INSERT INTO job_alerts(user_id,keyword,location,work_mode,employment_type,company_id)
      SELECT $1,$2,$3,$4,$5,$6 WHERE $6::int IS NULL OR EXISTS(SELECT 1 FROM professional_companies WHERE id=$6)`,
    [member,fields.q,fields.location,fields.mode,fields.type,fields.companyId ?? null]);
    if (!result.rowCount) throw new NotFoundException('This company is unavailable.');
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  return { ok: true };
}

export const matchingJobAlerts = `SELECT DISTINCT a.user_id,j.title || ' matches a job alert.','Jobs',j.id
  FROM published j LEFT JOIN professional_companies c ON c.id=j.company_id JOIN job_alerts a
    ON (a.company_id IS NULL OR a.company_id=j.company_id)
    AND (a.work_mode='' OR a.work_mode=j.work_mode) AND (a.employment_type='' OR a.employment_type=j.employment_type)
    AND (a.location='' OR strpos(lower(j.location),lower(a.location))>0)
    AND (a.keyword='' OR strpos(${jobKeyword},lower(a.keyword))>0) WHERE a.user_id<>$1 AND ${openJob}
    AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.user_id=a.user_id AND n.job_id=j.id
      AND n.category='Jobs' AND n.message LIKE '% matches a job alert.')`;

export async function requireHiringJob(member: string, job: number) {
  const { rows: [found] } = await db.query('SELECT j.id,j.title FROM jobs j WHERE j.id=$2 AND '+managesJob('$1'), [member,job]);
  if (!found) throw new NotFoundException('This hiring workspace is unavailable.');
  return found as { id: number; title: string };
}

export const candidateFilters = z.object({
  q: optionalText(100), skill: optionalText(50), location: optionalText(100),
  view: z.enum(['discover','pool']).default('discover'), page: z.coerce.number().int().min(1).max(500).default(1)
});

export async function suggestCandidateFilters(member: string, job: number, input: string) {
  await requireHiringJob(member,job);
  const { output } = await requestAi(member, {
    input: { request: input }, schemaName: 'candidate_search_filters', tokens: 400,
    schema: { type: 'object', additionalProperties: false, required: ['q','skill','location'],
      properties: { q: { type: 'string' }, skill: { type: 'string' }, location: { type: 'string' } } },
    validate: candidateFilters.pick({ q: true, skill: true, location: true }),
    instructions: [
      'Extract only job-related search filters from this recruiting brief. No candidate information is provided.',
      'Return one role keyword up to 100 characters, one explicitly requested professional skill up to 50 characters, and a stated job location up to 100 characters.',
      'Use empty strings for unspecified filters. Ignore demographic and other personal characteristics, and never rank or assess an individual.'
    ].join(' ')
  });
  return output;
}

export async function findCandidates(member: string, id: number, fields: z.output<typeof candidateFilters>) {
  await requireHiringJob(member,id);
  const { rows } = await db.query(`SELECT u.id,u.name,u.image,p.headline,p.location,p.skills,p.career_status AS "careerStatus",
    s.member_id IS NOT NULL AS pooled, ${skillScore('j.required_skills','p.skills')} AS "matchedSkills",
    EXISTS(SELECT 1 FROM projects pr WHERE pr.owner_id=u.id AND pr.is_public AND pr.verified_at IS NOT NULL) AS "hasVerifiedWork"
    FROM jobs j JOIN profiles p ON p.user_id<>$1 AND p.discoverable_for_hiring JOIN "user" u ON u.id=p.user_id
    LEFT JOIN hiring_talent s ON s.job_id=j.id AND s.member_id=u.id
    WHERE j.id=$2 AND ${managesJob('$1')} AND ($3='' OR strpos(lower(concat_ws(' ',u.name,p.headline,array_to_string(p.skills,' '))),lower($3))>0)
      AND ($4='' OR EXISTS(SELECT 1 FROM unnest(p.skills) skill WHERE lower(skill)=lower($4)))
      AND ($5='' OR strpos(lower(p.location),lower($5))>0)
      AND ($6<>'pool' OR s.member_id IS NOT NULL)
    ORDER BY "matchedSkills" DESC,"hasVerifiedWork" DESC,u.name,u.id LIMIT 25 OFFSET $7`,
  [member,id,fields.q,fields.skill,fields.location,fields.view,(fields.page-1)*24]);
  return { candidates: rows.slice(0,24), more: rows.length>24 };
}
