import { Controller, Get, NotFoundException, Param, Query, Req, Res, StreamableFile } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { currentUser, positiveId, read } from './access.js';
import { managesJob } from './company-access.js';
import { companyImage } from './companies.js';
import { verifiedCompany } from './company-verification.js';
import { companyJobProjects, companyPageProjects, companyResponseHistory } from './company-workspace.js';
import { adminDemoMode, db, demoMode, emailEnabled, inviteOnly, isDemoAdmin, loginProviders } from './database.js';
import { hiringListingFields, openJob, publishedJob, similarJobs } from './jobs-query.js';
import { jobEmploymentTypes, jobWorkModes } from './job-skills.js';
import { profileArticles, profileEntries, profileImage, profileMediaKinds, profileRecommendations, profileSkills } from './profile-details.js';

const filters = z.object({
  q: z.string().trim().max(120).default(''),
  location: z.string().trim().max(120).default(''),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(24).default(12)
});
const jobFilters = filters.extend({ workMode: jobWorkModes.optional(), employmentType: jobEmploymentTypes.optional() });

const publicJobFields = `
  j.id,j.title,COALESCE(c.name,j.company) AS company,
  CASE WHEN c.publicly_listed THEN c.id END AS "companyId",
  CASE WHEN c.publicly_listed THEN c.slug END AS "companySlug",
  (c.publicly_listed IS TRUE AND c.logo IS NOT NULL) AS "hasLogo",
  j.location,j.work_mode AS "workMode",j.employment_type AS "employmentType",j.created_at AS "createdAt",
  j.application_deadline::text AS "applicationDeadline"
`;
const publicJobs = 'FROM jobs j LEFT JOIN professional_companies c ON c.id=j.company_id';
const openPublicJobs = `j.publicly_listed AND ${openJob}`;
const companyFields = `
  c.id,c.slug,c.name,c.industry,c.headquarters,c.workplace,c.logo IS NOT NULL AS "hasLogo",${verifiedCompany} AS verified,
  (SELECT count(*)::int FROM jobs j WHERE j.company_id=c.id AND ${openPublicJobs}) AS "openRoles"
`;
const companyKey = z.string().max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const byCompanyKey = '(c.slug=$1 OR c.id::text=$1)';

function pageOf<T>(rows: T[], limit: number) {
  return { items: rows.slice(0, limit), hasMore: rows.length > limit };
}

@Controller('api/public')
export class PublicController {
  @Get('access')
  async access(@Req() request: Request) {
    const user = await currentUser(request);
    const onboardingStatus = user ? (await db.query<{ status: string }>(
      'SELECT "onboardingStatus" AS status FROM "user" WHERE id=$1', [user.id])).rows[0]?.status : undefined;
    return { demoMode, adminDemoMode, emailEnabled, inviteOnly, loginProviders, memberId: user?.id ?? null,
      onboardingStatus, adminOnly:Boolean(user && isDemoAdmin(user)) };
  }

  @Get('jobs')
  async jobs(@Query() query: unknown) {
    const { q, location, workMode, employmentType, page, limit } = read(jobFilters, query);
    const result = await db.query(`
      SELECT ${publicJobFields} ${publicJobs}
      WHERE ${openPublicJobs}
        AND ($1='' OR strpos(lower(concat_ws(' ',j.title,COALESCE(c.name,j.company),array_to_string(j.required_skills,' '))),lower($1))>0)
        AND ($2='' OR strpos(lower(j.location),lower($2))>0)
        AND ($3::text IS NULL OR j.work_mode=$3)
        AND ($4::text IS NULL OR j.employment_type=$4)
      ORDER BY j.created_at DESC,j.id DESC LIMIT $5 OFFSET $6
    `, [q, location, workMode ?? null, employmentType ?? null, limit + 1, (page - 1) * limit]);
    return pageOf(result.rows, limit);
  }

  @Get('jobs/:id')
  async job(@Req() request: Request, @Param('id') id: string) {
    const jobId = read(positiveId, id);
    const member = await currentUser(request);
    const result = await db.query(`
      SELECT ${publicJobFields}, j.description,j.salary,j.required_skills AS "requiredSkills",j.response_date::text AS "responseDate",
        ${hiringListingFields},
        ${verifiedCompany} AS "companyVerified",
        j.apply_url AS "applyUrl",j.screening_questions AS "screeningQuestions",j.experience_level AS "experienceLevel",
        COALESCE(${managesJob('$2')},false) AS "canManage",
        EXISTS(SELECT 1 FROM saved_jobs s WHERE s.job_id=j.id AND s.user_id=$2) AS saved,
        EXISTS(SELECT 1 FROM applications a WHERE a.job_id=j.id AND a.user_id=$2) AS applied
      ${publicJobs} WHERE j.id=$1 AND j.publicly_listed AND ${publishedJob}
    `, [jobId, member?.id ?? null]);
    if (!result.rows[0]) throw new NotFoundException('This public listing is unavailable.');
    const job = result.rows[0];
    const [suggestions, teamProjects, companyResponse] = await Promise.all([similarJobs(jobId,true),
      companyJobProjects(jobId,true), job.companyId ? companyResponseHistory(job.companyId) : null]);
    return { ...job, similarJobs: suggestions, teamProjects, companyResponse };
  }

  @Get('companies')
  async companies(@Query() query: unknown) {
    const { q, location, page, limit } = read(filters, query);
    const result = await db.query(`
      SELECT ${companyFields} FROM professional_companies c WHERE c.publicly_listed
        AND ($1='' OR strpos(lower(concat_ws(' ',c.name,c.industry)),lower($1))>0)
        AND ($2='' OR strpos(lower(concat_ws(' ',c.headquarters,array_to_string(c.locations,' '))),lower($2))>0)
      ORDER BY lower(c.name),c.id LIMIT $3 OFFSET $4
    `, [q, location, limit + 1, (page - 1) * limit]);
    return pageOf(result.rows, limit);
  }

  @Get('companies/:id/route')
  async companyRoute(@Req() request: Request, @Param('id') id: string) {
    const member = await currentUser(request);
    const { rows: [company] } = await db.query<{ id: number; slug: string }>(`SELECT c.id,c.slug FROM professional_companies c
      WHERE ${byCompanyKey} AND (c.publicly_listed OR $2::boolean)`, [read(companyKey,id), Boolean(member)]);
    if (!company) throw new NotFoundException('This company page is unavailable.');
    return company;
  }

  @Get('companies/:id')
  async company(@Req() request: Request, @Param('id') id: string) {
    const member = await currentUser(request);
    const result = await db.query<{ id: number }>(`
      SELECT ${companyFields},c.tagline,c.description,c.size,c.locations,c.website,c.culture,
        c.banner IS NOT NULL AS "hasBanner",c.banner_alt AS "bannerAlt",
        EXISTS(SELECT 1 FROM company_followers f WHERE f.company_id=c.id AND f.user_id=$2) AS following
      FROM professional_companies c WHERE ${byCompanyKey} AND c.publicly_listed
    `, [read(companyKey, id), member?.id ?? null]);
    const company = result.rows[0];
    if (!company) throw new NotFoundException('This public company page is unavailable.');
    const companyId = company.id;
    const [jobs, teamProjects, companyResponse] = await Promise.all([db.query(`
      SELECT ${publicJobFields} ${publicJobs}
      WHERE c.id=$1 AND c.publicly_listed AND ${openPublicJobs}
      ORDER BY j.created_at DESC,j.id DESC LIMIT 100
    `, [companyId]), companyPageProjects(companyId,true), companyResponseHistory(companyId)]);
    return { company: result.rows[0], jobs: jobs.rows, teamProjects, companyResponse };
  }

  @Get('companies/:id/media/:kind')
  async media(@Param('id') id: string, @Param('kind') kind: string, @Res({ passthrough: true }) response: Response) {
    const file = await companyImage(read(positiveId, id), read(z.enum(['logo', 'banner']), kind), true);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(file.content, { type: file.mime });
  }

  @Get('profiles/:id')
  async profile(@Req() request: Request, @Param('id') rawId: string) {
    const id = read(z.string().regex(/^[\w-]{1,128}$/), rawId);
    const member = await currentUser(request);
    const { rows: [profile] } = await db.query<{
      id: string; name: string; headline: string; image: string | null; location: string | null;
      about: string | null; skills: string[] | null; showProjects: boolean; connected: boolean;
      publicSlug: string | null; hasBanner: boolean; contactEmail: string | null; website: string | null; careerStatus: string | null;
    }>(`
      SELECT u.id,u.name,p.headline,p.public_slug AS "publicSlug",
        CASE WHEN 'photo'=ANY(p.public_sections) THEN
          CASE WHEN EXISTS(SELECT 1 FROM profile_media m WHERE m.user_id=u.id AND m.kind='photo')
            THEN '/api/public/profiles/' || u.id || '/media/photo' ELSE u.image END
        END AS image,
        ('banner'=ANY(p.public_sections) AND EXISTS(SELECT 1 FROM profile_media m WHERE m.user_id=u.id AND m.kind='banner')) AS "hasBanner",
        CASE WHEN 'location'=ANY(p.public_sections) THEN p.location END AS location,
        CASE WHEN 'about'=ANY(p.public_sections) THEN p.about END AS about,
        CASE WHEN 'skills'=ANY(p.public_sections) THEN p.skills END AS skills,
        CASE WHEN 'contact'=ANY(p.public_sections) THEN p.contact_email END AS "contactEmail",
        CASE WHEN 'contact'=ANY(p.public_sections) THEN p.website END AS website,
        CASE WHEN 'status'=ANY(p.public_sections) THEN p.career_status END AS "careerStatus",
        'projects'=ANY(p.public_sections) AS "showProjects",
        EXISTS(SELECT 1 FROM connections c WHERE c.accepted AND
          ((c.sender=u.id AND c.recipient=$2) OR (c.recipient=u.id AND c.sender=$2))) AS connected
      FROM profiles p JOIN "user" u ON u.id=p.user_id
      WHERE (u.id=$1 OR p.public_slug=$1) AND p.public_profile AND ($3 OR u."emailVerified")
      ORDER BY (u.id=$1) DESC LIMIT 1
    `, [id, member?.id ?? null, !emailEnabled]);
    if (!profile) throw new NotFoundException('This public profile is unavailable.');
    const projects = profile.showProjects ? (await db.query(`
      SELECT pr.id,pr.title,pr.contribution,pr.url FROM projects pr JOIN profiles p ON p.user_id=pr.owner_id
      WHERE pr.owner_id=$1 AND p.public_profile AND 'projects'=ANY(p.public_sections) AND pr.is_public AND pr.verified_at IS NOT NULL
      ORDER BY pr.id DESC LIMIT 30
    `, [profile.id])).rows : [];
    const [entries, endorsements, recommendations, articles] = await Promise.all([
      profileEntries(profile.id, true), profileSkills(profile.id, null, true), profileRecommendations(profile.id, null, true), profileArticles(profile.id, true)
    ]);
    return { ...profile, projects, entries, endorsements, recommendations, articles };
  }

  @Get('profiles/:id/media/:kind')
  async profileAsset(@Param('id') id: string, @Param('kind') kind: string, @Res({ passthrough: true }) response: Response) {
    const image = await profileImage(read(z.string().regex(/^[\w-]{1,128}$/), id), read(z.enum(profileMediaKinds), kind), true);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(image.content, { type: image.mime });
  }
}
