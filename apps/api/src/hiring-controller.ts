import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { positiveId, read, requireUser } from './access.js';
import { companyCapability, managesJob } from './company-access.js';
import { transaction } from './transaction.js';
import { db } from './database.js';
import { alertInput, candidateFilters, findCandidates, findJobs, jobFinderInput, jobListingInput, requireHiringJob, saveAlert,
  savedJobs, suggestCandidateFilters } from './hiring.js';
import { inboxMemberId } from './inbox.js';
import { openJob } from './jobs-query.js';

const managedApplication = `SELECT a.id FROM applications a JOIN jobs j ON j.id=a.job_id WHERE a.id=$2 AND ${managesJob('$1')}`;
function applicationHost(url: string | null) {
  return url ? URL.parse(url)?.hostname ?? url : null;
}
const csvCell = (value: unknown) => {
  const text = String(value ?? '');
  const escaped = /^\s*[=+\-@]|^[\t\r\n]/.test(text) ? "'" + text : text;
  return '"' + escaped.replaceAll('"','""') + '"';
};

@Controller('api')
export class HiringController {
  @Get('job-search')
  async search(@Req() request: Request, @Query() query: unknown) {
    const user = await requireUser(request);
    const filter = read(jobFinderInput,query);
    const jobs = await findJobs(user.id,filter);
    await db.query(`INSERT INTO platform_job_search_visits(user_id,day) VALUES($1,(now() AT TIME ZONE 'UTC')::date)
      ON CONFLICT DO NOTHING`,[user.id]);
    return jobs;
  }

  @Get('job-search/companies')
  async searchCompanies(@Req() request: Request, @Query('q') query: unknown) {
    await requireUser(request);
    const name = read(z.string().trim().max(120).default(''),query);
    const { rows } = await db.query(`SELECT c.id,c.name FROM professional_companies c
      WHERE strpos(lower(c.name),lower($1))>0 AND EXISTS(SELECT 1 FROM jobs j WHERE j.company_id=c.id AND ${openJob})
      ORDER BY lower(c.name),c.id LIMIT 20`, [name]);
    return rows;
  }

  @Get('saved-jobs')
  async bookmarks(@Req() request: Request, @Query('after') after: unknown) {
    return savedJobs((await requireUser(request)).id,read(positiveId.optional(),after));
  }

  @Get('job-alerts')
  async alerts(@Req() request: Request) {
    const user = await requireUser(request);
    return (await db.query(`SELECT a.id,a.keyword AS q,a.location,a.work_mode AS mode,a.employment_type AS type,
      a.company_id AS "companyId",c.name AS company FROM job_alerts a LEFT JOIN professional_companies c ON c.id=a.company_id
      WHERE a.user_id=$1 ORDER BY a.id DESC`, [user.id])).rows;
  }

  @Post('job-alerts')
  async alert(@Req() request: Request, @Body() body: unknown) {
    return saveAlert((await requireUser(request)).id,read(alertInput,body));
  }

  @Delete('job-alerts/:id')
  async removeAlert(@Req() request: Request, @Param('id') id: string) {
    if (!(await db.query('DELETE FROM job_alerts WHERE user_id=$1 AND id=$2',[(await requireUser(request)).id,read(positiveId,id)])).rowCount) {
      throw new NotFoundException('This alert is unavailable.');
    }
    return { ok: true };
  }

  @Patch('jobs/:id/listing')
  async editListing(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const user = await requireUser(request);
    const fields = read(jobListingInput,body);
    const jobId = read(positiveId,id);
    return transaction(async (client) => {
      const { rows:[job] } = await client.query(`SELECT j.company_id,j.company,j.apply_url,j.publication_status,
        EXISTS(SELECT 1 FROM applications a WHERE a.job_id=j.id) AS has_applications
        FROM jobs j WHERE j.id=$2 AND ${managesJob('$1')} AND NOT j.closed FOR UPDATE OF j`, [user.id,jobId]);
      if (!job) throw new NotFoundException('This job is unavailable for editing.');
      const companyId = fields.companyId ?? job.company_id;
      const companyChanged = companyId!==job.company_id;
      if (companyChanged && job.has_applications) throw new BadRequestException('Listings with applications must stay with the original employer.');
      const company = companyId ? (await client.query(`SELECT name FROM professional_companies WHERE id=$1
        AND ${companyCapability('$1','$2','hiring')}`, [companyId,user.id])).rows[0]?.name : fields.company;
      if (!company) throw new BadRequestException('Choose a company you can hire for or enter a company name.');
      const requiresReview = companyChanged || (!companyId && company!==job.company)
        || applicationHost(fields.applyUrl || null)!==applicationHost(job.apply_url) || job.publication_status!=='published';
      await client.query(`UPDATE jobs j SET title=$2,company=$3,company_id=$20,
      location=$4,work_mode=$5,employment_type=$6,salary=$7,description=$8,response_date=$9,required_skills=$10,publicly_listed=$11,
      screening_questions=$12,apply_url=$13,experience_level=$14,salary_min=$15,salary_currency=$16,
      application_deadline=CASE WHEN $17::boolean THEN $18::date ELSE j.application_deadline END,
      interview_stages=COALESCE($19,j.interview_stages),listing_updated_at=now(),
      publication_status=CASE WHEN $21 THEN 'pending' ELSE publication_status END,
      publication_note=CASE WHEN $21 THEN 'The updated listing is awaiting staff review.' ELSE publication_note END,
      review_requested_at=CASE WHEN $21 THEN clock_timestamp() ELSE review_requested_at END
      WHERE j.id=$1`,
    [jobId,fields.title,company,fields.location,fields.workMode,fields.employmentType,
      fields.salary,fields.description,fields.responseDate,fields.requiredSkills,fields.publiclyListed,fields.screeningQuestions,
      fields.applyUrl || null,fields.experienceLevel || null,fields.salaryMin,fields.salaryCurrency || null,
      fields.applicationDeadline !== undefined,fields.applicationDeadline || null,fields.interviewStages ?? null,companyId,requiresReview]);
      return { ok: true, publicationStatus: requiresReview ? 'pending' : 'published' };
    });
  }

  @Patch('profile/hiring-discoverability')
  async discoverability(@Req() request: Request, @Body() body: unknown) {
    const user = await requireUser(request);
    const { enabled } = read(z.object({ enabled: z.boolean() }),body);
    await db.query(`INSERT INTO profiles(user_id,discoverable_for_hiring) VALUES($1,$2) ON CONFLICT(user_id)
      DO UPDATE SET discoverable_for_hiring=EXCLUDED.discoverable_for_hiring`, [user.id,enabled]);
    return { ok: true };
  }

  @Get('hiring/jobs/:id/candidates')
  async candidates(@Req() request: Request, @Param('id') id: string, @Query() query: unknown) {
    return findCandidates((await requireUser(request)).id,read(positiveId,id),read(candidateFilters,query));
  }

  @Post('hiring/jobs/:id/search-suggestions')
  async suggestions(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const user = await requireUser(request);
    const { brief } = read(z.object({ brief: z.string().trim().min(5).max(500) }),body);
    return suggestCandidateFilters(user.id,read(positiveId,id),brief);
  }

  @Patch('hiring/jobs/:id/talent')
  async talent(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const user = await requireUser(request);
    const job = read(positiveId,id);
    const fields = read(z.object({ member: inboxMemberId, saved: z.boolean() }),body);
    await requireHiringJob(user.id,job);
    if (fields.saved) {
      const add = await db.query(`INSERT INTO hiring_talent(job_id,member_id)
        SELECT j.id,p.user_id FROM jobs j JOIN profiles p ON p.user_id=$3
        WHERE j.id=$2 AND ${managesJob('$1')} AND p.discoverable_for_hiring AND p.user_id<>$1
        ON CONFLICT(job_id,member_id) DO UPDATE SET member_id=EXCLUDED.member_id`, [user.id,job,fields.member]);
      if (!add.rowCount) throw new NotFoundException('This candidate is unavailable.');
    } else {
      await db.query(`DELETE FROM hiring_talent s USING jobs j WHERE j.id=$2 AND s.job_id=j.id AND s.member_id=$3 AND ${managesJob('$1')}`,
        [user.id,job,fields.member]);
    }
    return { ok: true };
  }

  @Get('hiring/applications/:id/notes')
  async notes(@Req() request: Request, @Param('id') id: string) {
    const user = await requireUser(request);
    const application = read(positiveId,id);
    const { rows: [result] } = await db.query(`SELECT COALESCE((
      SELECT json_agg(json_build_object('id',n.id,'author',u.name,'body',n.body,'createdAt',n.created_at) ORDER BY n.id DESC)
      FROM (SELECT * FROM hiring_candidate_notes WHERE application_id=a.id ORDER BY id DESC LIMIT 100) n
      LEFT JOIN "user" u ON u.id=n.author_id
    ),'[]') AS notes FROM (${managedApplication}) a`, [user.id,application]);
    if (!result) throw new NotFoundException('This application is unavailable.');
    return result.notes;
  }

  @Post('hiring/applications/:id/notes')
  async note(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const user = await requireUser(request);
    const { text } = read(z.object({ text: z.string().trim().min(1).max(1600) }),body);
    if (!(await db.query(`INSERT INTO hiring_candidate_notes(application_id,author_id,body)
      SELECT a.id,$1,$3 FROM (${managedApplication}) a`, [user.id,read(positiveId,id),text])).rowCount) {
      throw new NotFoundException('This application is unavailable.');
    }
    return { ok: true };
  }

  @Get('hiring/jobs/:id/export')
  async export(@Req() request: Request, @Param('id') raw: string, @Res() response: Response) {
    const user = await requireUser(request);
    const job = read(positiveId,raw);
    await requireHiringJob(user.id,job);
    const { rows: [result] } = await db.query(`SELECT (
      SELECT COALESCE(json_agg(application ORDER BY application.id),'[]') FROM (
        SELECT a.id,u.name,u.email,a.note,a.screening_answers AS answers,a.created_at::text AS submitted,
          COALESCE((SELECT status FROM application_events WHERE application_id=a.id ORDER BY id DESC LIMIT 1),'Submitted') AS status
        FROM applications a JOIN "user" u ON u.id=a.user_id WHERE a.job_id=j.id ORDER BY a.id LIMIT 10000
      ) application
    ) AS applications FROM jobs j WHERE j.id=$2 AND ${managesJob('$1')}`, [user.id,job]);
    if (!result) throw new NotFoundException('This hiring workspace is unavailable.');
    const headings = ['Application ID','Name','Email','Status','Submitted at','Candidate note','Screening answers'];
    const lines = [headings.map(csvCell).join(',')];
    for (const applicant of result.applications) {
      lines.push([applicant.id,applicant.name,applicant.email,applicant.status,applicant.submitted,applicant.note,
        applicant.answers.map((answer: { question: string; answer: string }) => answer.question + ': ' + answer.answer).join('\n')
      ].map(csvCell).join(','));
    }
    response.setHeader('X-Content-Type-Options','nosniff');
    response.setHeader('Content-Disposition',`attachment; filename="job-${job}-applicants.csv"`);
    response.type('text/csv').send(lines.join('\r\n'));
  }
}
