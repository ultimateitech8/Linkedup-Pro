import { Logger, ServiceUnavailableException } from '@nestjs/common';
import Stripe from 'stripe';
import './database.js';

export const plans = [
  { id: 'career', name: 'Premium Career', description: 'For professionals preparing for their next role.', company: false },
  { id: 'business', name: 'Premium Business', description: 'For professionals growing their network and business.', company: false },
  { id: 'all-in-one', name: 'Premium All-in-One', description: 'For small businesses combining marketing, sales and hiring.', company: false },
  { id: 'sales', name: 'Sales Navigator', description: 'For sales professionals and teams building a prospect pipeline.', company: false },
  { id: 'recruiter-lite', name: 'Recruiter Lite', description: 'For individuals with occasional hiring needs.', company: false },
  { id: 'recruiter', name: 'Recruiter', description: 'For recruiters managing an ongoing hiring pipeline.', company: false },
  { id: 'learning', name: 'Learning', description: 'For professionals building skills through courses and learning paths.', company: false },
  { id: 'company-page', name: 'Premium Company Page', description: 'For Page owners building their brand and reaching customers.', company: true }
] as const;

export const billingIntervals = ['month', 'year'] as const;
type Plan = typeof plans[number];
export type PlanId = Plan['id'];
type Interval = typeof billingIntervals[number];
type PriceSlot = { plan: Plan; interval: Interval; id: string };

const logger = new Logger('Billing');
const secret = process.env.STRIPE_SECRET_KEY?.trim() ?? '';
export const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim() ?? '';
export const liveMode = /^(sk|rk)_live_/.test(secret);
export const adPriceId = /^price_[A-Za-z0-9_]+$/.test(process.env.STRIPE_AD_PACK_PRICE_ID?.trim() ?? '')
  ? process.env.STRIPE_AD_PACK_PRICE_ID!.trim() : undefined;
const testPort = process.env.STRIPE_LOCAL_TEST_PORT;
export const stripe = /^(sk|rk)_(test|live)_/.test(secret) && webhookSecret.startsWith('whsec_')
  ? new Stripe(secret, {
      timeout: 6500,
      maxNetworkRetries: 1,
      ...(process.env.NODE_ENV !== 'production' && !liveMode && /^\d+$/.test(testPort ?? '')
        ? { host: '127.0.0.1', port: testPort, protocol: 'http' as const }
        : {})
    })
  : undefined;
export const portalConfiguration = process.env.STRIPE_PORTAL_CONFIGURATION?.trim() || undefined;
export const companyPortalConfiguration = process.env.STRIPE_COMPANY_PORTAL_CONFIGURATION?.trim() || undefined;

function loadPriceSlots(): PriceSlot[] {
  try {
    const configured: unknown = JSON.parse(process.env.STRIPE_PRICE_IDS?.trim() || '{}');
    if (!configured || typeof configured !== 'object' || Array.isArray(configured)) throw new Error();
    const slots: PriceSlot[] = [];
    for (const [key, id] of Object.entries(configured)) {
      const plan = plans.find((option) => billingIntervals.some((interval) => key === `${option.id}.${interval}`));
      const interval = billingIntervals.find((term) => key === `${plan?.id}.${term}`);
      if (!plan || !interval || typeof id !== 'string' || !/^price_[a-zA-Z0-9_]+$/.test(id) || slots.some((slot) => slot.id === id)) {
        throw new Error();
      }
      slots.push({ plan, interval, id });
    }
    return slots;
  } catch {
    logger.warn('STRIPE_PRICE_IDS must map plan and interval keys to distinct Stripe Price IDs. Checkout is unavailable.');
    return [];
  }
}

export const priceSlots = loadPriceSlots();

export async function stripeRequest<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (failure) {
    const error = failure as Partial<Stripe.errors.StripeError>;
    logger.warn(`Stripe request failed (${error.type ?? 'unknown'}, ${error.code ?? 'no code'}, ${error.requestId ?? 'no request ID'}).`);
    throw new ServiceUnavailableException('Billing is temporarily unavailable. Try again shortly.');
  }
}

export function stripeId(resource: string | { id: string } | null | undefined) {
  return typeof resource === 'string' ? resource : resource?.id;
}

export function hostedUrl(raw: string | null | undefined) {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

type Offer = { interval: Interval; amount: number; currency: string };
const priceCache = new Map<string, { expiresAt: number; result: Promise<Offer | null> }>();

export function getOffer(provider: Stripe, slot: PriceSlot, fresh = false): Promise<Offer | null> {
  const cached = priceCache.get(slot.id);
  if (!fresh && cached && cached.expiresAt > Date.now()) return cached.result;
  const result = stripeRequest(async () => {
    try {
      const price = await provider.prices.retrieve(slot.id);
      return price.active && price.livemode === liveMode && price.billing_scheme === 'per_unit' &&
        price.recurring?.interval === slot.interval && price.recurring.interval_count === 1 &&
        price.recurring.usage_type === 'licensed' && price.unit_amount !== null && price.unit_amount > 0
        ? { interval: slot.interval, amount: price.unit_amount, currency: price.currency }
        : null;
    } catch (error) {
      if (error instanceof Stripe.errors.StripeInvalidRequestError && error.code === 'resource_missing') return null;
      throw error;
    }
  });
  priceCache.set(slot.id, { expiresAt: Date.now() + 60_000, result });
  void result.catch(() => {
    if (priceCache.get(slot.id)?.result === result) priceCache.delete(slot.id);
  });
  return result;
}

export async function catalog(company: boolean) {
  const visiblePlans = plans.filter((plan) => plan.company === company);
  const provider = stripe;
  if (!provider) return { plans: visiblePlans.map(({ id, name, description }) => ({ id, name, description, offers: [] as Offer[] })), pricesUnavailable: false };
  const results = await Promise.allSettled(priceSlots.filter((slot) => slot.plan.company === company).map(async (slot) => ({
    planId: slot.plan.id, offer: await getOffer(provider, slot)
  })));
  return {
    plans: visiblePlans.map(({ id, name, description }) => ({
      id, name, description,
      offers: results.flatMap((result) => result.status === 'fulfilled' && result.value.planId === id && result.value.offer ? [result.value.offer] : [])
    })),
    pricesUnavailable: results.some((result) => result.status === 'rejected')
  };
}
