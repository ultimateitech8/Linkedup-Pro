import { BadRequestException, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { positiveId } from './access.js';
import { db } from './database.js';

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().max(max).default('');
export const serviceCategory = z.enum(['Design', 'Development', 'Marketing', 'Writing', 'Business consulting', 'Career coaching', 'Other']);
export const serviceCurrency = z.enum(['USD', 'INR', 'EUR', 'GBP', 'CAD', 'AUD']);
const price = z.number().int().positive().max(100_000_000);
export const providerInput = z.object({
  headline: text(120), about: text(1800), workMode: z.enum(['Remote', 'On-site', 'Both']),
  location: optionalText(120), accepting: z.boolean()
}).refine((value) => value.workMode === 'Remote' || value.location, 'Enter a location for on-site services.');
export const offeringInput = z.object({
  title: text(100), description: text(1200), category: serviceCategory, pricingNote: optionalText(100), active: z.boolean(),
  location: z.string().trim().max(120).optional(),
  startingPrice: price.nullable().optional(), priceCurrency: serviceCurrency.nullable().optional(),
  deliveryDays: z.number().int().min(1).max(365).nullable().optional()
}).refine((value) => Boolean(value.startingPrice) === Boolean(value.priceCurrency), 'Choose a currency for the starting price.');
export const directoryInput = z.object({
  q: optionalText(120), category: serviceCategory.optional(), mode: z.enum(['Remote', 'On-site']).optional(), after: positiveId.optional(),
  location: optionalText(120), availability: z.enum(['all', 'available', 'paused']).default('all'),
  maxPrice: z.coerce.number().int().positive().max(100_000_000).optional(), currency: serviceCurrency.optional(),
  maxDays: z.coerce.number().int().min(1).max(365).optional(), rating: z.coerce.number().min(1).max(5).optional(),
  view: z.enum(['discover','saved']).default('discover')
}).refine((value) => !value.maxPrice || value.currency, 'Choose a currency for the budget filter.');

export const caseStudyInput = z.object({
  title: text(120), summary: text(1800), outcome: optionalText(800),
  sampleUrl: z.url({ protocol: /^https$/ }).max(2048).nullable().optional(),
  offeringId: positiveId.nullable().optional(), projectId: positiveId.nullable().optional()
});

const offeringFields = `o.id,o.title,o.description,o.category,o.pricing_note AS "pricingNote",o.active,
  o.starting_price AS "startingPrice",o.price_currency AS "priceCurrency",o.delivery_days AS "deliveryDays"`;
const listingLocation = `COALESCE(NULLIF(o.location,''),p.location)`;
const listingFields = `${offeringFields},p.id AS "providerId",p.work_mode AS "workMode",${listingLocation} AS location,p.accepting,
  u.id AS "memberId",u.name,u.image,p.headline,feedback.rating,feedback.count AS "reviewCount",(saved.user_id IS NOT NULL) AS saved`;
const listingSource = `FROM service_offerings o JOIN service_providers p ON p.id=o.provider_id JOIN "user" u ON u.id=p.owner_id
  LEFT JOIN saved_service_offerings saved ON saved.offering_id=o.id AND saved.user_id=$1
  LEFT JOIN LATERAL (
    SELECT round(avg(v.rating),1)::float8 AS rating,count(*)::int AS count
    FROM service_reviews v JOIN service_requests r ON r.id=v.request_id WHERE r.provider_id=p.id
  ) feedback ON true`;

export async function serviceDirectory(member: string, filters: z.output<typeof directoryInput>, size = 24) {
  const { rows } = await db.query(`SELECT ${listingFields} ${listingSource}
    WHERE o.active AND ($2='' OR strpos(lower(concat_ws(' ',o.title,o.description,o.category,u.name,p.headline,${listingLocation})),lower($2))>0)
      AND ($3::text IS NULL OR o.category=$3) AND ($4::text IS NULL OR p.work_mode IN ($4,'Both'))
      AND ($5::int IS NULL OR o.id<$5) AND ($6='' OR strpos(lower(${listingLocation}),lower($6))>0)
      AND ($7='all' OR p.accepting=($7='available'))
      AND ($8::int IS NULL OR (o.starting_price<=$8 AND o.price_currency=$9))
      AND ($10::int IS NULL OR o.delivery_days<=$10)
      AND ($11::float8 IS NULL OR feedback.rating>=$11)
      AND ($12='discover' OR saved.user_id IS NOT NULL)
    ORDER BY o.id DESC LIMIT $13`, [member, filters.q, filters.category, filters.mode, filters.after, filters.location,
    filters.availability, filters.maxPrice, filters.currency, filters.maxDays, filters.rating, filters.view, size + 1]);
  const offerings = rows.slice(0, size);
  return { offerings, next: rows.length > size ? offerings.at(-1)?.id ?? null : null };
}

export async function serviceSearch(query: string, member: string) {
  if (!query) return [];
  const { offerings } = await serviceDirectory(member, directoryInput.parse({ q: query, availability: 'available' }), 4);
  return offerings.map(({ id, title, category, providerId, name }) => ({ id, title, category, providerId, name }));
}

export async function compareServices(member: string, ids: number[]) {
  const { rows } = await db.query(`SELECT ${listingFields} ${listingSource}
    WHERE o.active AND o.id=ANY($2::int[]) ORDER BY array_position($2::int[],o.id)`, [member, ids]);
  return { offerings: rows };
}

export async function setServiceSaved(member: string, id: number, saved: boolean) {
  if (saved) {
    const result = await db.query(`INSERT INTO saved_service_offerings(user_id,offering_id)
      SELECT $1,id FROM service_offerings WHERE id=$2 AND active
      ON CONFLICT (user_id,offering_id) DO UPDATE SET offering_id=EXCLUDED.offering_id RETURNING offering_id`, [member, id]);
    if (!result.rowCount) throw new NotFoundException('This service listing is unavailable.');
  } else await db.query(`DELETE FROM saved_service_offerings WHERE user_id=$1 AND offering_id=$2`, [member, id]);
  return { saved };
}

export async function memberServicePage(memberId: string) {
  const { rows: [provider] } = await db.query(`SELECT id,headline FROM service_providers WHERE owner_id=$1
    AND EXISTS (SELECT 1 FROM service_offerings WHERE provider_id=service_providers.id AND active)`, [memberId]);
  return provider ?? null;
}

export async function providerDetail(memberId: string, id?: number) {
  const { rows: [provider] } = await db.query(`SELECT p.id,p.owner_id AS "memberId", u.name,u.image,p.headline,p.about,
    p.work_mode AS "workMode",p.location,p.accepting,p.owner_id=$1 AS mine,
    (SELECT count(*)::int FROM service_requests WHERE provider_id=p.id AND status IN ('requested','quoted')) AS leads
    FROM service_providers p JOIN "user" u ON u.id=p.owner_id
    WHERE ($2::int IS NULL AND p.owner_id=$1) OR p.id=$2`, [memberId, id ?? null]);
  if (!provider) {
    if (id) throw new NotFoundException('This service page is unavailable.');
    return null;
  }
  const [offerings, reviews, portfolio, projects] = await Promise.all([
    db.query(`SELECT ${offeringFields},o.location,(saved.user_id IS NOT NULL) AS saved FROM service_offerings o
      LEFT JOIN saved_service_offerings saved ON saved.offering_id=o.id AND saved.user_id=$3
      WHERE o.provider_id=$1 AND ($2 OR o.active) ORDER BY o.id DESC`, [provider.id, provider.mine, memberId]),
    db.query(`SELECT v.request_id AS id,v.rating,v.body,v.created_at AS "createdAt",r.offering_id AS "offeringId",r.offering_title AS "offeringTitle",u.name,u.image,
      round(avg(v.rating) OVER (),1)::float8 AS average,count(*) OVER ()::int AS total
      FROM service_reviews v JOIN service_requests r ON r.id=v.request_id JOIN "user" u ON u.id=r.client_id
      WHERE r.provider_id=$1 ORDER BY v.created_at DESC,v.request_id DESC LIMIT 30`, [provider.id]),
    db.query(`SELECT c.id,c.title,c.summary,c.outcome,c.sample_url AS "sampleUrl",c.offering_id AS "offeringId",o.title AS "offeringTitle",
      CASE WHEN project.id IS NOT NULL THEN json_build_object('id',project.id,'title',project.title,'url',project.url) END AS project
      FROM service_case_studies c LEFT JOIN service_offerings o ON o.id=c.offering_id
      LEFT JOIN projects project ON project.id=c.project_id AND project.owner_id=$3 AND project.is_public AND project.verified_at IS NOT NULL
      WHERE c.provider_id=$1 AND ($2 OR c.offering_id IS NULL OR o.active) ORDER BY c.id DESC`, [provider.id, provider.mine, provider.memberId]),
    provider.mine ? db.query(`SELECT id,title FROM projects WHERE owner_id=$1 AND is_public AND verified_at IS NOT NULL ORDER BY id DESC`, [memberId]) : null
  ]);
  const { leads, ...publicFields } = provider;
  return {
    ...publicFields, ...(provider.mine ? { leads, projects: projects?.rows ?? [] } : {}), offerings: offerings.rows, portfolio: portfolio.rows,
    rating: reviews.rows[0]?.average ?? null, reviewCount: reviews.rows[0]?.total ?? 0,
    reviews: reviews.rows.map(({ average: _average, total: _total, ...entry }) => entry)
  };
}

export async function writeCaseStudy(member: string, value: z.output<typeof caseStudyInput>, id?: number) {
  const values = [member, value.title, value.summary, value.outcome, value.sampleUrl ?? null, value.offeringId ?? null, value.projectId ?? null];
  const allowed = `p.owner_id=$1 AND ($6::int IS NULL OR EXISTS(SELECT 1 FROM service_offerings o WHERE o.id=$6 AND o.provider_id=p.id))
    AND ($7::int IS NULL OR EXISTS(SELECT 1 FROM projects project WHERE project.id=$7 AND project.owner_id=$1 AND project.is_public AND project.verified_at IS NOT NULL))`;
  const { rows: [item] } = id === undefined
    ? await db.query(`INSERT INTO service_case_studies(provider_id,title,summary,outcome,sample_url,offering_id,project_id)
      SELECT p.id,$2,$3,$4,$5,$6,$7 FROM service_providers p WHERE ${allowed} RETURNING id`, values)
    : await db.query(`UPDATE service_case_studies c SET title=$2,summary=$3,outcome=$4,sample_url=$5,offering_id=$6,project_id=$7
      FROM service_providers p WHERE c.provider_id=p.id AND c.id=$8 AND ${allowed} RETURNING c.id`, [...values,id]);
  if (!item) throw new BadRequestException('Use a case study or service listing from your own service page and a public verified project from your profile.');
  return item;
}

export async function removeCaseStudy(member: string, id: number) {
  const result = await db.query(`DELETE FROM service_case_studies c USING service_providers p
    WHERE c.id=$2 AND c.provider_id=p.id AND p.owner_id=$1`, [member,id]);
  if (!result.rowCount) throw new NotFoundException('This case study is unavailable.');
  return { ok: true };
}

export async function saveProvider(memberId: string, input: z.output<typeof providerInput>) {
  const { rows: [provider] } = await db.query(`INSERT INTO service_providers(owner_id,headline,about,work_mode,location,accepting)
    VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT (owner_id) DO UPDATE SET headline=EXCLUDED.headline,about=EXCLUDED.about,
    work_mode=EXCLUDED.work_mode,location=EXCLUDED.location,accepting=EXCLUDED.accepting RETURNING id`,
  [memberId, input.headline, input.about, input.workMode, input.location, input.accepting]);
  return provider;
}

export async function saveOffering(memberId: string, input: z.output<typeof offeringInput>, id?: number) {
  const params = [memberId, input.title, input.description, input.category, input.pricingNote, input.active,
    input.startingPrice ?? null, input.priceCurrency ?? null, input.deliveryDays ?? null, input.location ?? null];
  const { rows: [offering] } = id
    ? await db.query(`UPDATE service_offerings o SET title=$2,description=$3,category=$4,pricing_note=$5,active=$6,
        starting_price=$7,price_currency=$8,delivery_days=$9,location=COALESCE($10,o.location)
        FROM service_providers p WHERE o.provider_id=p.id AND p.owner_id=$1 AND o.id=$11 RETURNING o.id`, [...params, id])
    : await db.query(`INSERT INTO service_offerings(provider_id,title,description,category,pricing_note,active,starting_price,price_currency,delivery_days,location)
        SELECT id,$2,$3,$4,$5,$6,$7,$8,$9,COALESCE($10,'') FROM service_providers WHERE owner_id=$1 RETURNING id`, params);
  if (!offering) throw new NotFoundException(id ? 'This listing is unavailable.' : 'Create your service page first.');
  return offering;
}
