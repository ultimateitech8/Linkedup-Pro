 import { randomUUID } from 'node:crypto';
import { ConflictException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import type Stripe from 'stripe';
import { adPriceId, hostedUrl, liveMode, stripe, stripeId, stripeRequest } from './billing-provider.js';
import { managesCompany } from './company-access.js';
import { appOrigin, db } from './database.js';
import { notifyMember } from './realtime.js';
import { openJob } from './job-visibility.js';

const unit = 1000;
export const adBillingRequired = Boolean(process.env.STRIPE_AD_PACK_PRICE_ID?.trim());
export const adBillingEnabled = Boolean(stripe && adPriceId && (process.env.NODE_ENV!=='production' || liveMode));
export const adBillingLive = process.env.NODE_ENV==='production' || liveMode;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const returnPath = (id: number) => `${appOrigin}/advertising?campaign=${id}`;

type Attempt = {
  id: string; campaign_id: number; price_id: string; quantity: number; amount: number; currency: string; live: boolean;
  session_id: string|null; state: string; expires_at: Date;
};
export const fundedAd = `(NOT a.payment_required OR EXISTS(SELECT 1 FROM ad_payments payment
  WHERE payment.campaign_id=a.id AND payment.live=${adBillingLive} AND payment.state='paid' AND a.budget<=payment.quantity*${unit}))`;

async function activeCampaign(client: PoolClient, member: string, id: number) {
  const { rows: [ad] } = await client.query<{ budget: number; ends_at: Date|null }>(`SELECT a.budget,a.ends_at FROM ad_campaigns a WHERE a.id=$2
    AND ${managesCompany('a.company_id','$1')} AND a.payment_required AND a.review_status='approved'
    AND a.state='active' AND a.delivered<a.budget AND (a.ends_at IS NULL OR a.ends_at>now()+interval '35 minutes')
    AND (a.objective<>'job' OR EXISTS(SELECT 1 FROM jobs j WHERE j.id=a.job_id AND
      j.company_id=a.company_id AND ${openJob}))
    AND (a.format<>'Sponsored post' OR EXISTS(SELECT 1 FROM posts p WHERE p.id=a.post_id
      AND p.company_id=a.company_id AND p.hidden_at IS NULL AND p.company_hidden_at IS NULL))
    FOR UPDATE OF a`, [member,id]);
  if (!ad) throw new NotFoundException('This campaign is unavailable for payment. Check its status and end time.');
  return ad;
}

async function configuredPrice() {
  if (!adBillingEnabled || !stripe || !adPriceId) throw new ServiceUnavailableException('Advertising billing is unavailable.');
  const provider = stripe;
  const id = adPriceId;
  const price = await stripeRequest(() => provider.prices.retrieve(id));
  if (!price.active || price.livemode!==liveMode || price.type!=='one_time' || price.billing_scheme!=='per_unit' ||
    !price.unit_amount || price.unit_amount>2_000_000) {
    throw new ServiceUnavailableException('Configure an active one-time Price for advertising impression packs.');
  }
  return { id: price.id, amount: price.unit_amount, currency: price.currency };
}

function matchesCheckout(session: Stripe.Checkout.Session, attempt: Attempt) {
  return session.livemode===attempt.live && session.mode==='payment' && session.metadata?.linkedup_ad_payment===attempt.id
    && session.client_reference_id===String(attempt.campaign_id) && (!attempt.session_id || attempt.session_id===session.id);
}

async function recordSession(client: PoolClient, session: Stripe.Checkout.Session, attempt: Attempt) {
  if (!matchesCheckout(session,attempt)) return false;
  if (session.status==='expired' && attempt.state==='open') {
    await client.query("UPDATE ad_payments SET state='expired',session_id=$2 WHERE id=$1", [attempt.id,session.id]);
  } else if (session.status==='complete' && session.payment_status==='paid' && attempt.state==='open' &&
    session.amount_subtotal===attempt.amount && session.currency===attempt.currency && stripeId(session.payment_intent)) {
    await client.query("UPDATE ad_payments SET state='paid',paid_at=now(),session_id=$2,payment_intent=$3 WHERE id=$1",
      [attempt.id,session.id,stripeId(session.payment_intent)]);
    return true;
  } else if (attempt.state==='open') {
    await client.query('UPDATE ad_payments SET session_id=$2 WHERE id=$1', [attempt.id,session.id]);
  }
  return false;
}

export async function startAdCheckout(member: string, campaign: number) {
  const sdk = stripe;
  if (!sdk || !adBillingEnabled) throw new ServiceUnavailableException('Advertising billing is unavailable.');
  let checkout: Attempt;
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const ad = await activeCampaign(client,member,campaign);
    const { rows: [existing] } = await client.query<Attempt>(`SELECT * FROM ad_payments WHERE campaign_id=$1 AND live=$2
      AND state IN ('open','paid') FOR UPDATE`, [campaign,liveMode]);
    if (existing?.state==='paid') throw new ConflictException('This campaign is already paid.');
    if (existing) checkout = existing;
    else {
      const price = await configuredPrice();
      const quantity = Math.ceil(ad.budget/unit);
      const { rows: [created] } = await client.query<Attempt>(`INSERT INTO ad_payments
        (id,campaign_id,price_id,quantity,amount,currency,live,expires_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,date_trunc('second',LEAST(now()+interval '2 hours',$8::timestamptz))) RETURNING *`,
      [randomUUID(),campaign,price.id,quantity,quantity*price.amount,price.currency,liveMode,ad.ends_at]);
      checkout = created;
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }

  const metadata = { linkedup_ad_payment: checkout.id };
  if (!checkout.session_id && Date.now()-checkout.expires_at.getTime()>24*3600_000) {
    await db.query("UPDATE ad_payments SET state='expired' WHERE id=$1 AND session_id IS NULL AND state='open'", [checkout.id]);
    throw new ConflictException('The previous checkout expired. Open a new checkout.');
  }
  const session = checkout.session_id
    ? await stripeRequest(() => sdk.checkout.sessions.retrieve(checkout.session_id!))
    : await stripeRequest(() => sdk.checkout.sessions.create({
      mode: 'payment',allowed_payment_method_types:['card'],line_items:[{ price: checkout.price_id,quantity:checkout.quantity }],
      metadata, payment_intent_data:{ metadata }, client_reference_id:String(campaign),
      expires_at: Math.floor(checkout.expires_at.getTime()/1000), success_url:returnPath(campaign), cancel_url:returnPath(campaign)
    },{ idempotencyKey:'linkedup-ad-'+checkout.id }));
  if (!matchesCheckout(session,checkout)) throw new ServiceUnavailableException('Stripe returned an unexpected campaign checkout.');
  await db.query(`UPDATE ad_payments SET session_id=$2 WHERE id=$1 AND state='open' AND session_id IS NULL`, [checkout.id,session.id]);
  if (session.status==='expired') {
    await db.query("UPDATE ad_payments SET state='expired' WHERE id=$1 AND state='open'", [checkout.id]);
    throw new ConflictException('The previous checkout expired. Open a new checkout.');
  }
  if (session.status!=='open') throw new ConflictException('Stripe is confirming the campaign payment.');
  const url = hostedUrl(session.url);
  if (!url) throw new ServiceUnavailableException('Stripe did not return a checkout link.');
  return { url };
}

export async function applyAdBillingEvent(sdk: Stripe, event: Stripe.Event) {
  if (event.livemode!==liveMode) return false;
  const source = event.data.object;
  let session: Stripe.Checkout.Session | undefined;
  let charge: Stripe.Charge | undefined;
  if (source.object==='checkout.session' && ['checkout.session.completed','checkout.session.expired','checkout.session.async_payment_succeeded'].includes(event.type)
    && uuid.test(source.metadata?.linkedup_ad_payment ?? '')) {
    session = await stripeRequest(() => sdk.checkout.sessions.retrieve(source.id));
  } else if (source.object==='charge' && event.type==='charge.refunded' && uuid.test(source.metadata?.linkedup_ad_payment ?? '')) {
    charge = await stripeRequest(() => sdk.charges.retrieve(source.id));
  } else return false;
  const id = session?.metadata?.linkedup_ad_payment ?? charge?.metadata?.linkedup_ad_payment ?? '';
  if (!uuid.test(id)) return true;
  const client = await db.connect();
  let notify: string|undefined;
  try {
    await client.query('BEGIN');
    const { rows: [attempt] } = await client.query<Attempt & { payment_intent: string|null; owner: string; name: string }>(`
      SELECT payment.*,c.owner_id AS owner,a.name FROM ad_payments payment JOIN ad_campaigns a ON a.id=payment.campaign_id
      JOIN professional_companies c ON c.id=a.company_id WHERE payment.id=$1 AND payment.live=$2 FOR UPDATE OF payment`, [id,liveMode]);
    if (attempt) {
      if (session && await recordSession(client,session,attempt)) {
        notify = attempt.owner;
        await client.query("INSERT INTO notifications(user_id,message,category) VALUES($1,$2,'Campaigns')",
          [notify,`${attempt.name}: campaign payment confirmed.`]);
      } else if (charge && charge.livemode===liveMode && charge.amount_refunded>0 && ['open','paid'].includes(attempt.state) &&
        (!attempt.payment_intent || attempt.payment_intent===stripeId(charge.payment_intent))) {
        await client.query("UPDATE ad_payments SET state='refunded',payment_intent=COALESCE(payment_intent,$2) WHERE id=$1",
          [attempt.id,stripeId(charge.payment_intent) ?? null]);
      }
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  if (notify) notifyMember(notify);
  return true;
}
