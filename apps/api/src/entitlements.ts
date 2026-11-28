import { ForbiddenException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { liveMode, plans, priceSlots, type PlanId } from './billing-provider.js';
import { managesCompany } from './company-access.js';
import { db } from './database.js';

type MemberPlan = Exclude<PlanId, 'company-page'>;
type MemberFeature = 'extraAi' | 'advancedSearch' | 'premiumCourses' | 'personalHistory' | 'businessHistory' | 'hiringHistory';
const memberPlans: Record<MemberPlan, readonly MemberFeature[]> = {
  career: ['extraAi', 'premiumCourses', 'personalHistory'],
  business: ['extraAi', 'advancedSearch', 'personalHistory', 'businessHistory'],
  'all-in-one': ['extraAi', 'advancedSearch', 'premiumCourses', 'personalHistory', 'businessHistory', 'hiringHistory'],
  sales: ['extraAi', 'advancedSearch', 'businessHistory'],
  'recruiter-lite': ['advancedSearch', 'hiringHistory'],
  recruiter: ['extraAi', 'advancedSearch', 'hiringHistory'],
  learning: ['premiumCourses']
};

function positiveLimit(value: string | undefined, fallback: number) {
  const limit = Number(value);
  return Number.isInteger(limit) && limit > 0 && limit <= 2147483647 ? limit : fallback;
}

const maxAi = positiveLimit(process.env.AI_DAILY_LIMIT, 12);
const freeAi = Math.min(maxAi, positiveLimit(process.env.AI_FREE_DAILY_LIMIT, 3));

// Test subscriptions can grant access on development servers. Production always checks live subscriptions.
const accessLiveMode = process.env.NODE_ENV === 'production' || liveMode;
const activeSubscription = `b.live_mode=$2 AND b.subscription_id IS NOT NULL AND b.status IN ('active','trialing')
  AND b.period_end>now() AND (b.cancel_at IS NULL OR b.cancel_at>now())`;

export function resolvePlan(planId: string | null | undefined, priceId: string | null | undefined, company: boolean) {
  const recorded = plans.find((plan) => plan.id === planId && plan.company === company);
  return recorded ?? priceSlots.find((slot) => slot.id === priceId && slot.plan.company === company)?.plan;
}

export async function backfillSubscriptionPlans() {
  if (!priceSlots.length) return;
  await db.query(`UPDATE billing_accounts b SET plan_id=config.plan_id
    FROM unnest($1::text[],$2::text[],$3::boolean[]) AS config(price_id,plan_id,company)
    WHERE b.live_mode=$4 AND b.plan_id IS NULL AND b.price_id=config.price_id
      AND (b.company_id IS NOT NULL)=config.company`,
  [priceSlots.map((slot) => slot.id), priceSlots.map((slot) => slot.plan.id), priceSlots.map((slot) => slot.plan.company), liveMode]);
}

export async function activePlan(member: string, companyId?: number, client: PoolClient | typeof db = db) {
  const { rows: [account] } = await client.query<{ plan_id: string | null; price_id: string | null }>(
    `SELECT b.plan_id,b.price_id FROM billing_accounts b
     WHERE ${activeSubscription} AND (${companyId === undefined ? 'b.member_id=$1' : 'b.company_id=$1'})`, [companyId ?? member, accessLiveMode]
  );
  return resolvePlan(account?.plan_id, account?.price_id, companyId !== undefined);
}

function featuresFor(plan?: PlanId): readonly MemberFeature[] {
  return plan && plan !== 'company-page' ? memberPlans[plan] : [];
}

const inMailLimits: Partial<Record<PlanId, number>> = { career: 5, business: 10, 'all-in-one': 20, sales: 15, 'recruiter-lite': 15, recruiter: 30 };
const inMailLimit = (plan?: PlanId) => (plan && inMailLimits[plan]) || 0;

export async function memberAccess(member: string, client?: PoolClient) {
  const plan = await activePlan(member, undefined, client);
  const features = featuresFor(plan?.id);
  return {
    planId: plan?.id ?? 'free',
    advancedSearch: features.includes('advancedSearch'),
    premiumCourses: features.includes('premiumCourses'),
    personalHistory: features.includes('personalHistory'),
    businessHistory: features.includes('businessHistory'),
    hiringHistory: features.includes('hiringHistory'),
    inMailLimit: inMailLimit(plan?.id),
    aiDailyLimit: features.includes('extraAi') ? maxAi : freeAi
  };
}

export async function companyHistoryAccess(member: string) {
  const { rows } = await db.query<{ id: number; plan_id: string | null; price_id: string | null }>(
    `SELECT c.id,b.plan_id,b.price_id FROM billing_accounts b JOIN professional_companies c ON c.id=b.company_id
     WHERE ${activeSubscription} AND ${managesCompany('c.id', '$1')} ORDER BY c.id`, [member, accessLiveMode]
  );
  return rows.filter((row) => resolvePlan(row.plan_id, row.price_id, true)?.id === 'company-page').map((row) => row.id);
}

export function planRequired(message: string): never {
  throw new ForbiddenException({ statusCode: 403, code: 'PLAN_REQUIRED', message });
}

export function planComparison(company: boolean) {
  const rows = company ? [
    { id: 'page', name: 'Create a company page and publish updates', free: 'Included' },
    { id: 'reporting', name: 'Reports for this page, its jobs, and its campaigns', free: 'Up to 30 days' }
  ] : [
    { id: 'core', name: 'Profiles, posts, networking, job applications, connection messages, and company pages', free: 'Included' },
    { id: 'ai', name: 'AI requests per day, when configured', free: String(freeAi) },
    { id: 'search', name: 'Lead and company search', free: 'Keyword and location' },
    { id: 'inMail', name: 'New InMail conversations per month', free: '0' },
    { id: 'learning', name: 'Learning catalog', free: 'Free courses' },
    { id: 'personalHistory', name: 'Profile and content reports', free: 'Up to 30 days' },
    { id: 'businessHistory', name: 'Company and campaign reports', free: 'Up to 30 days' },
    { id: 'hiringHistory', name: 'Hiring reports', free: 'Up to 30 days' }
  ];
  return {
    rows,
    values: Object.fromEntries(plans.filter((plan) => plan.company === company).map((plan) => {
      const features = featuresFor(plan.id);
      const values: Record<string, string> = company ? { page: 'Included', reporting: 'Up to 90 days' } : {
        core: 'Included',
        ai: String(features.includes('extraAi') ? maxAi : freeAi),
        search: features.includes('advancedSearch') ? 'Advanced filters' : 'Keyword and location',
        inMail: String(inMailLimit(plan.id)),
        learning: features.includes('premiumCourses') ? 'Free and Premium courses' : 'Free courses',
        personalHistory: features.includes('personalHistory') ? 'Up to 90 days' : 'Up to 30 days',
        businessHistory: features.includes('businessHistory') ? 'Up to 90 days' : 'Up to 30 days',
        hiringHistory: features.includes('hiringHistory') ? 'Up to 90 days' : 'Up to 30 days'
      };
      return [plan.id, values];
    }))
  };
}
