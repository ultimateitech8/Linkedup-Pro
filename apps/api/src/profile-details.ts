import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { db, emailEnabled } from './database.js';
import { canReadPost, visiblePosts } from './posts.js';
import type { Cover } from './publication-cover.js';

const text = (max: number) => z.string().trim().min(1).max(max);
const line = (max: number) => z.string().trim().max(max).default('');
export const webUrl = z.union([z.literal(''), z.url({ protocol: /^https?$/ }).max(2048).refine((value) => {
  const url = new URL(value);
  return !url.username && !url.password;
}, 'Use a public web address.')]).default('');

export const entryKinds = ['experience', 'education', 'credential', 'volunteering', 'award', 'language', 'career-break', 'featured', 'translation'] as const;
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Enter a month and year.').nullable().default(null);
export const profileEntry = z.object({
  kind: z.enum(entryKinds), title: text(120), organization: line(120), description: line(1600),
  startMonth: month, endMonth: month, current: z.boolean().default(false), url: webUrl
}).superRefine((entry, ctx) => {
  if (['experience', 'education'].includes(entry.kind) && !entry.organization) {
    ctx.addIssue({ code: 'custom', message: 'Enter the company or school name.' });
  }
  if (entry.endMonth && (!entry.startMonth || entry.current || entry.endMonth < entry.startMonth)) {
    ctx.addIssue({ code: 'custom', message: 'The end date must follow the start date and the entry must be finished.' });
  }
  if (entry.kind === 'featured' && !entry.url) ctx.addIssue({ code: 'custom', message: 'Enter a link to feature.' });
  if (entry.kind === 'translation' && !entry.organization && !entry.description) {
    ctx.addIssue({ code: 'custom', message: 'Add a translated headline or About section.' });
  }
});
export const profileMediaKinds = ['photo', 'banner'] as const;
type MediaKind = typeof profileMediaKinds[number];
export const publicProfileSections = ['photo','banner','location','about','skills','projects','career','highlights',
  'contact','status','recommendations','translations','publications'] as const;
export const profileExtras = z.object({
  contactEmail: z.union([z.literal(''), z.email().max(254)]).default(''),
  website: webUrl, careerStatus: z.enum(['','open-to-work','hiring']).default(''),
  publicSlug: z.union([z.literal(''), z.string().trim().toLowerCase()
    .regex(/^[a-z][a-z0-9-]{2,23}$/, 'Use 3 to 24 characters starting with a letter. Use letters, numbers and hyphens.')]).default('')
});

export async function saveProfileEntry(member: string, entry: z.output<typeof profileEntry>, id?: number,
  database: Pick<PoolClient, 'query'> = db) {
  const values = [member, entry.kind, entry.title, entry.organization, entry.description, entry.startMonth, entry.endMonth, entry.current, entry.url];
  const { rows: [saved] } = id === undefined ?
    await database.query<{ id: number }>(`INSERT INTO profile_entries(user_id,kind,title,organization,description,start_month,end_month,current,url)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`, values) :
    await database.query<{ id: number }>(`UPDATE profile_entries SET title=$3,organization=$4,description=$5,start_month=$6,end_month=$7,current=$8,url=$9
      WHERE id=$10 AND user_id=$1 AND kind=$2 RETURNING id`, [...values,id]);
  if (!saved) throw new NotFoundException('This profile entry is unavailable.');
  return saved;
}

export async function deleteProfileEntry(member: string, id: number) {
  if (!(await db.query('DELETE FROM profile_entries WHERE id=$1 AND user_id=$2', [id,member])).rowCount) {
    throw new NotFoundException('This profile entry is unavailable.');
  }
  return { ok: true };
}

export async function updateProfileExtras(member: string, fields: z.output<typeof profileExtras>) {
  try {
    const result = await db.query(`INSERT INTO profiles(user_id,contact_email,website,career_status,public_slug)
      SELECT $1,$2,$3,$4,NULLIF($5,'') WHERE NOT EXISTS(SELECT 1 FROM "user" WHERE id=$5 AND id<>$1)
      ON CONFLICT(user_id) DO UPDATE SET contact_email=EXCLUDED.contact_email,website=EXCLUDED.website,
        career_status=EXCLUDED.career_status,public_slug=EXCLUDED.public_slug`,
    [member,fields.contactEmail,fields.website,fields.careerStatus,fields.publicSlug]);
    if (!result.rowCount) throw new ConflictException('That profile URL is already in use.');
  } catch (error) {
    if ((error as { code?: string }).code === '23505') throw new ConflictException('That profile URL is already in use.');
    throw error;
  }
  return { ok: true };
}

export async function updateProfileMedia(member: string, kind: MediaKind, image?: Cover) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    if (image) await client.query(`INSERT INTO profile_media(user_id,kind,content,content_type) VALUES ($1,$2,$3,$4)
      ON CONFLICT(user_id,kind) DO UPDATE SET content=EXCLUDED.content,content_type=EXCLUDED.content_type`, [member,kind,image.content,image.mime]);
    else await client.query('DELETE FROM profile_media WHERE user_id=$1 AND kind=$2', [member,kind]);
    if (kind === 'photo') await client.query('UPDATE "user" SET image=$2,"updatedAt"=now() WHERE id=$1', [
      member, image ? `/api/profiles/${encodeURIComponent(member)}/media/photo?v=${randomUUID()}` : null
    ]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  return { ok: true };
}

export async function profileImage(member: string, kind: MediaKind, isPublic: boolean) {
  const { rows: [image] } = await db.query<{ content: Buffer; mime: string }>(`
    SELECT m.content,m.content_type AS mime FROM profile_media m JOIN "user" u ON u.id=m.user_id
    LEFT JOIN profiles p ON p.user_id=m.user_id
    WHERE m.user_id=$1 AND m.kind=$2 AND ($3 OR u."emailVerified")
      AND (NOT $4 OR (p.public_profile AND m.kind=ANY(p.public_sections)))`, [member,kind,!emailEnabled,isPublic]);
  if (!image) throw new NotFoundException('This profile image is unavailable.');
  return image;
}

export async function profileEntries(member: string, publicView = false) {
  return (await db.query<{ id: number; kind: typeof entryKinds[number]; title: string; organization: string;
    description: string; startMonth: string | null; endMonth: string | null; current: boolean; url: string }>(`
    SELECT e.id,e.kind,e.title,e.organization,e.description,e.start_month AS "startMonth",
      e.end_month AS "endMonth",e.current,e.url FROM profile_entries e LEFT JOIN profiles p ON p.user_id=e.user_id
      WHERE e.user_id=$1 AND (NOT $2 OR (p.public_profile AND (
        CASE WHEN e.kind IN ('experience','education','career-break') THEN 'career'
          WHEN e.kind='translation' THEN 'translations' ELSE 'highlights' END)=ANY(p.public_sections)))
      ORDER BY e.current DESC, e.start_month DESC NULLS LAST,e.id DESC LIMIT 300`, [member,publicView])).rows;
}

export async function profileSkills(member: string, viewer: string | null, publicView = false) {
  return (await db.query(`SELECT entry.name AS skill,count(e.endorser_id)::int AS count,
    COALESCE(bool_or(e.endorser_id=$2),false) AS endorsed
    FROM profiles p CROSS JOIN LATERAL unnest(p.skills) WITH ORDINALITY AS entry(name,position)
    LEFT JOIN profile_endorsements e ON e.subject_id=p.user_id AND e.skill=lower(entry.name)
    WHERE p.user_id=$1 AND (NOT $3 OR (p.public_profile AND 'skills'=ANY(p.public_sections)))
    GROUP BY entry.name,entry.position ORDER BY entry.position`, [member,viewer,publicView])).rows;
}

export async function endorseSkill(viewer: string, member: string, skill: string, active: boolean) {
  if (active) {
    const result = await db.query(`WITH eligible AS MATERIALIZED (
      SELECT p.user_id,lower(item) AS skill FROM profiles p JOIN "user" u ON u.id=p.user_id
      CROSS JOIN LATERAL unnest(p.skills) item
      WHERE p.user_id=$2 AND p.user_id<>$1 AND lower(item)=lower($3) AND ($4 OR u."emailVerified")
        AND EXISTS(SELECT 1 FROM connections c WHERE c.accepted
          AND least(c.sender,c.recipient)=least($1::text,$2::text) AND greatest(c.sender,c.recipient)=greatest($1::text,$2::text))
      LIMIT 1 FOR SHARE OF p
    )
    INSERT INTO profile_endorsements(subject_id,skill,endorser_id) SELECT user_id,skill,$1 FROM eligible
    ON CONFLICT(subject_id,skill,endorser_id) DO UPDATE SET skill=EXCLUDED.skill`, [viewer,member,skill,!emailEnabled]);
    if (!result.rowCount) throw new ForbiddenException('Endorsements require a listed skill and an accepted connection.');
  } else await db.query('DELETE FROM profile_endorsements WHERE endorser_id=$1 AND subject_id=$2 AND skill=lower($3)', [viewer,member,skill]);
  return { ok: true };
}

export async function profileRecommendations(member: string, viewer: string | null, publicView = false) {
  return (await db.query(`SELECT r.author_id AS "authorId",u.name,r.body,r.visible
    FROM profile_recommendations r JOIN "user" u ON u.id=r.author_id
    LEFT JOIN profiles p ON p.user_id=r.subject_id
    WHERE r.subject_id=$1 AND ($4 OR u."emailVerified") AND
      (CASE WHEN $3 THEN r.visible AND p.public_profile AND 'recommendations'=ANY(p.public_sections)
        ELSE r.visible OR r.subject_id=$2 OR r.author_id=$2 END)
    ORDER BY r.created_at DESC LIMIT 50`, [member,viewer,publicView,!emailEnabled])).rows;
}

export async function profileArticles(member: string, publicView = false) {
  return (await db.query(`SELECT pa.id,pa.title,pa.excerpt FROM publication_articles pa LEFT JOIN profiles p ON p.user_id=pa.author_id
    WHERE pa.author_id=$1 AND pa.published_at IS NOT NULL AND (NOT $2 OR (p.public_profile AND 'publications'=ANY(p.public_sections)))
    ORDER BY pa.published_at DESC,pa.id DESC LIMIT 20`, [member,publicView])).rows;
}

export async function recommendProfile(viewer: string, member: string, body: string) {
  const result = await db.query(`INSERT INTO profile_recommendations(subject_id,author_id,body)
    SELECT u.id,$1,$3 FROM "user" u WHERE u.id=$2 AND ($4 OR u."emailVerified")
      AND EXISTS(SELECT 1 FROM connections c WHERE c.accepted
        AND least(c.sender,c.recipient)=least($1::text,$2::text) AND greatest(c.sender,c.recipient)=greatest($1::text,$2::text))
    ON CONFLICT(subject_id,author_id) DO UPDATE SET body=EXCLUDED.body,visible=false,created_at=now()`, [viewer,member,body,!emailEnabled]);
  if (!result.rowCount) throw new ForbiddenException('You can only recommend an accepted connection with a profile.');
  return { ok: true };
}

export async function setRecommendationVisibility(member: string, author: string, visible: boolean) {
  if (!(await db.query('UPDATE profile_recommendations SET visible=$3 WHERE subject_id=$1 AND author_id=$2', [member,author,visible])).rowCount) {
    throw new NotFoundException('This recommendation is unavailable.');
  }
  return { ok: true };
}

export async function getProfileDetails(member: string, viewer: string) {
  const result = await db.query(`SELECT COALESCE(p.headline,'') AS headline,COALESCE(p.contact_email,'') AS "contactEmail",COALESCE(p.website,'') AS website,
    COALESCE(p.career_status,'') AS "careerStatus",p.public_slug AS "publicSlug",
    COALESCE(p.public_profile,false) AS "publicProfile",
    COALESCE(p.public_profile AND 'contact'=ANY(p.public_sections),false) AS "contactVisible",
    EXISTS(SELECT 1 FROM profile_media m WHERE m.user_id=u.id AND m.kind='banner') AS "hasBanner"
    FROM "user" u LEFT JOIN profiles p ON p.user_id=u.id WHERE u.id=$1 AND (u.id=$2 OR $3 OR u."emailVerified")`, [member,viewer,!emailEnabled]);
  if (!result.rows[0]) throw new NotFoundException('This profile is unavailable.');
  const [entries,skills,recommendations,articles] = await Promise.all([
    profileEntries(member),profileSkills(member,viewer),profileRecommendations(member,viewer),profileArticles(member)
  ]);
  const { headline, contactEmail, website, ...details } = result.rows[0];
  const experience = entries.find((entry) => entry.kind === 'experience' && entry.current);
  const education = entries.find((entry) => entry.kind === 'education' && entry.current);
  const legacy = /^(.+?)\s+at\s+([\p{Lu}\p{N}].*)$/u.exec(headline.trim());
  const current = experience ?? education;
  const role = headline && !legacy ? headline : current?.title || legacy?.[1] || '';
  const position = current?.title || legacy?.[1] || headline || '';
  const organization = current?.organization || legacy?.[2] || '';
  let companyId: number | null = null;
  if (organization && current?.kind !== 'education') {
    const { rows: [first, second] } = await db.query<{ id: number; approved: boolean }>(`
      SELECT company.id,(company.owner_id=$2 OR COALESCE(m.role IN ('employee','admin'),false)) AS approved
      FROM professional_companies company
      LEFT JOIN company_members m ON m.company_id=company.id AND m.user_id=$2
      WHERE lower(btrim(company.name))=lower(btrim($1))
      ORDER BY approved DESC,company.id LIMIT 2`, [organization,member]);
    if (first && (!second || (first.approved && !second.approved))) companyId = first.id;
  }
  const canSeeContact = details.contactVisible || member === viewer;
  return { ...details, contactEmail: canSeeContact ? contactEmail : '', website: canSeeContact ? website : '',
    intro: { role, position, organization, companyId }, entries, skills, recommendations, articles };
}

export async function memberProfileActivity(viewer: string, member: string) {
  return (await db.query(`SELECT post.id, left(post.body,360) AS body,post.created_at AS "createdAt"
    FROM posts post JOIN "user" author ON author.id=post.author_id
    WHERE post.author_id=$2 AND post.company_id IS NULL AND post.group_id IS NULL AND post.event_id IS NULL
      AND ($3 OR author."emailVerified") AND ${visiblePosts} AND ${canReadPost}
      AND ($1<>$2 OR post.audience='members')
      AND NOT EXISTS(SELECT 1 FROM platform_suspensions suspended WHERE suspended.member_id=author.id)
    ORDER BY post.created_at DESC,post.id DESC LIMIT 3`, [viewer,member,!emailEnabled])).rows;
}
