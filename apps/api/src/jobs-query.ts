import { managesJob } from './company-access.js';
import { verifiedCompany } from './company-verification.js';
import { db } from './database.js';
import { jobDeadlineReached, openJob } from './job-visibility.js';

export { jobDeadlineReached, openJob, publishedJob } from './job-visibility.js';
export const hiringListingFields = `j.application_deadline::text AS "applicationDeadline",j.interview_stages AS "interviewStages",
  COALESCE(j.listing_updated_at,j.created_at) AS "listingUpdatedAt",COALESCE(${jobDeadlineReached()},false) AS "deadlinePassed"`;

// Jobs are aliased as j and the viewer is the first query parameter.
export const jobFields = `
  j.id,j.title,COALESCE((SELECT name FROM professional_companies c WHERE c.id=j.company_id),j.company) AS company,
  EXISTS(SELECT 1 FROM professional_companies c WHERE c.id=j.company_id AND ${verifiedCompany}) AS "companyVerified",
  j.company_id AS "companyId",(SELECT slug FROM professional_companies c WHERE c.id=j.company_id) AS "companySlug",
  j.location,j.work_mode AS "workMode",j.employment_type AS "employmentType",
  j.salary,j.description,j.required_skills AS "requiredSkills",j.response_date::text AS "responseDate",j.color,
  ${hiringListingFields},
  (j.closed OR j.moderation_hidden_at IS NOT NULL) AS closed,(j.moderation_hidden_at IS NOT NULL) AS "hiddenByModeration",j.owner_id AS "ownerId",
  j.created_at AS "createdAt",j.publicly_listed AS "publiclyListed",${managesJob('$1')} AS "canManage",
  j.publication_status AS "publicationStatus",
  CASE WHEN ${managesJob('$1')} THEN j.publication_note END AS "publicationNote",
  j.screening_questions AS "screeningQuestions",j.apply_url AS "applyUrl",j.experience_level AS "experienceLevel",
  j.salary_min AS "salaryMin",j.salary_currency AS "salaryCurrency",
  EXISTS(SELECT 1 FROM saved_jobs s WHERE s.job_id=j.id AND s.user_id=$1) AS saved
`;

export const jobVisibility = `(${openJob}) OR ${managesJob('$1')}
  OR (j.publication_status='published' AND (EXISTS(SELECT 1 FROM applications a WHERE a.job_id=j.id AND a.user_id=$1)
  OR (j.moderation_hidden_at IS NULL AND EXISTS(SELECT 1 FROM saved_jobs s WHERE s.job_id=j.id AND s.user_id=$1))))`;

export async function similarJobs(id: number, publicOnly: boolean) {
  const { rows } = await db.query(`SELECT j.id,j.title,COALESCE(c.name,j.company) AS company,
    CASE WHEN NOT $2 OR c.publicly_listed THEN c.id END AS "companyId",
    (c.logo IS NOT NULL AND (NOT $2 OR c.publicly_listed IS TRUE)) AS "hasLogo",
    j.location,j.work_mode AS "workMode",j.employment_type AS "employmentType",j.salary,
    CASE WHEN related.skills>0 THEN 'Shared skills' WHEN related.title_terms>0 THEN 'Similar role'
      WHEN related.same_company THEN 'Same company' END AS reason
    FROM jobs source CROSS JOIN jobs j LEFT JOIN professional_companies c ON c.id=j.company_id
    CROSS JOIN LATERAL (SELECT
      (SELECT count(*) FROM (SELECT lower(btrim(skill)) FROM unnest(source.required_skills) AS skill
        INTERSECT SELECT lower(btrim(skill)) FROM unnest(j.required_skills) AS skill) AS matching_skills) AS skills,
      (SELECT count(*) FROM (SELECT word FROM regexp_split_to_table(lower(source.title),'[^[:alnum:]]+') AS word
        WHERE length(word)>=3 AND word NOT IN ('senior','junior','lead','principal','associate','assistant','staff','the','and')
        INTERSECT SELECT word FROM regexp_split_to_table(lower(j.title),'[^[:alnum:]]+') AS word) AS matching_terms) AS title_terms,
      ((source.company_id IS NOT NULL AND source.company_id=j.company_id) OR
        (source.company_id IS NULL AND j.company_id IS NULL AND lower(btrim(source.company))=lower(btrim(j.company)))) AS same_company
    ) related
    WHERE source.id=$1 AND j.id<>source.id AND ${openJob} AND (NOT $2 OR j.publicly_listed)
      AND (related.skills>0 OR related.title_terms>0 OR related.same_company)
    ORDER BY related.skills DESC,related.title_terms DESC,related.same_company DESC NULLS LAST,
      (j.work_mode=source.work_mode) DESC,(lower(j.location)=lower(source.location)) DESC,j.created_at DESC,j.id DESC LIMIT 6`, [id,publicOnly]);
  return rows;
}
