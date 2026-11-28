import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import type Stripe from 'stripe';
import { appOrigin, db } from './database.js';
import { catalog, companyPortalConfiguration, getOffer, hostedUrl, liveMode, portalConfiguration, priceSlots, stripe, stripeId, stripeRequest } from './billing-provider.js';
import { activePlan, planComparison, resolvePlan } from './entitlements.js';

type Scope = { memberId: string; companyId?: number };
type Account = {
  id: string; customer_id: string | null; subscription_id: string | null; price_id: string | null;
  company_id: number | null; plan_id: string | null; status: string | null; period_end: Date | null; cancel_at: Date | null;
};
type Checkout = { id: string; price_id: string; plan_id: string | null; session_id: string | null; created_at: Date; expires_at: Date };
type CheckoutResult = { url: string } | { retry: true } | { error: string };
const openCheckout = "SELECT * FROM billing_checkouts WHERE account_id=$1 AND state='open'";
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function provider() {
  if (!stripe) throw new ServiceUnavailableException('Stripe billing has not been configured.');
  return stripe;
}

function managesSubscription(account: Account | undefined) {
  return Boolean(account?.subscription_id && account.status !== 'canceled' && account.status !== 'incomplete_expired');
}

function returnUrl(scope: Scope, result: string) {
  const params = new URLSearchParams({ result });
  if (scope.companyId) params.set('company', String(scope.companyId));
  return `${appOrigin}/#billing?${params}`;
}

async function transaction<T>(operation: (client: PoolClient) => Promise<T>) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await operation(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function assertScope(scope: Scope, client?: PoolClient) {
  if (!scope.companyId) return;
  const result = await (client ?? db).query('SELECT 1 FROM professional_companies WHERE id=$1 AND owner_id=$2'
    + (client ? ' FOR SHARE' : ''), [scope.companyId, scope.memberId]);
  if (!result.rowCount) throw new ForbiddenException('Only the Page owner can access company billing.');
}

async function accountFor(scope: Scope, client?: PoolClient, create = false) {
  const memberId = scope.companyId ? null : scope.memberId;
  const companyId = scope.companyId ?? null;
  if (client && create) {
    await client.query(`INSERT INTO billing_accounts (id,member_id,company_id,live_mode)
      VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`, [randomUUID(), memberId, companyId, liveMode]);
  }
  return (await (client ?? db).query<Account>(`SELECT * FROM billing_accounts WHERE live_mode=$3 AND
    (member_id=$1 OR company_id=$2)${client ? ' FOR UPDATE' : ''}`, [memberId, companyId, liveMode])).rows[0];
}

export async function billingOverview(scope: Scope) {
  await assertScope(scope);
  const [companyList, account, offers, accessPlan] = await Promise.all([
    db.query<{ id: number; name: string }>('SELECT id,name FROM professional_companies WHERE owner_id=$1 ORDER BY name,id', [scope.memberId]),
    stripe ? accountFor(scope) : undefined,
    catalog(Boolean(scope.companyId)),
    activePlan(scope.memberId, scope.companyId)
  ]);
  const checkout = account ? (await db.query<Checkout>(openCheckout, [account.id])).rows[0] : undefined;
  const slot = priceSlots.find((price) => price.id === account?.price_id && price.plan.company === Boolean(scope.companyId));
  const pending = priceSlots.find((price) => price.id === checkout?.price_id);
  return {
    ...offers, companies: companyList.rows, comparison: planComparison(Boolean(scope.companyId)),
    accessPlan: { id: accessPlan?.id ?? 'free', name: accessPlan?.name ?? 'Free' },
    mode: stripe ? liveMode ? 'live' : 'test' : 'unconfigured',
    hasCustomer: Boolean(stripe && account?.customer_id),
    subscription: account?.subscription_id ? {
      plan: resolvePlan(account.plan_id, account.price_id, Boolean(scope.companyId))?.name ?? null,
      interval: slot?.interval ?? null, status: account.status,
      periodEnd: account.period_end, cancelAt: account.cancel_at, managed: managesSubscription(account)
    } : null,
    checkout: checkout ? { id: checkout.id, planId: pending?.plan.id ?? null, interval: pending?.interval ?? null, expiresAt: checkout.expires_at } : null
  };
}

async function reconcileSubscription(client: PoolClient, sdk: Stripe, account: Account, subscriptionId: string) {
  if (account.subscription_id !== subscriptionId && managesSubscription(account)) return;
  const subscription = await stripeRequest(() => sdk.subscriptions.retrieve(subscriptionId));
  if (subscription.livemode !== liveMode || stripeId(subscription.customer) !== account.customer_id ||
      subscription.metadata.linkedup_account !== account.id) return;
  const attemptId = subscription.metadata.linkedup_checkout;
  if (!uuid.test(attemptId ?? '')) return;
  const items = subscription.items.data;
  const item = !subscription.items.has_more && items.length === 1 ? items[0] : undefined;
  const priceId = item?.price.id ?? null;
  let recordedPlan = priceId === account.price_id ? account.plan_id : null;
  if (account.subscription_id !== subscriptionId) {
    const attempt = (await client.query<Checkout>(openCheckout + ' AND id=$2', [account.id, attemptId])).rows[0];
    if (!attempt || attempt.price_id !== priceId) return;
    recordedPlan = attempt.plan_id;
  }
  const plan = resolvePlan(recordedPlan, priceId, account.company_id !== null);
  const end = subscription.status === 'trialing' && subscription.trial_end ? subscription.trial_end : item?.current_period_end;
  const periodEnd = end ? new Date(end * 1000) : null;
  const cancelAt = subscription.cancel_at ? new Date(subscription.cancel_at * 1000) : subscription.cancel_at_period_end ? periodEnd : null;
  await client.query(`UPDATE billing_accounts SET subscription_id=$2,price_id=$3,status=$4,period_end=$5,cancel_at=$6,plan_id=$7 WHERE id=$1`,
    [account.id, subscription.id, priceId, subscription.status, periodEnd, cancelAt, plan?.id ?? null]);
  await client.query("UPDATE billing_checkouts SET state='complete' WHERE id=$1 AND account_id=$2 AND state='open'", [attemptId, account.id]);
}

function matchesSession(session: Stripe.Checkout.Session, account: Account, attempt: Checkout) {
  return session.mode === 'subscription' && session.livemode === liveMode && stripeId(session.customer) === account.customer_id &&
    session.metadata?.linkedup_account === account.id && session.metadata.linkedup_checkout === attempt.id;
}

async function recordSession(client: PoolClient, sdk: Stripe, account: Account, attempt: Checkout, session: Stripe.Checkout.Session) {
  if (!matchesSession(session, account, attempt)) throw new ServiceUnavailableException('Stripe returned an unexpected checkout session.');
  await client.query('UPDATE billing_checkouts SET session_id=$2 WHERE id=$1', [attempt.id, session.id]);
  if (session.status === 'expired') {
    await client.query("UPDATE billing_checkouts SET state='expired' WHERE id=$1 AND state='open'", [attempt.id]);
  }
  const subscriptionId = stripeId(session.subscription);
  if (session.status === 'complete' && subscriptionId) await reconcileSubscription(client, sdk, account, subscriptionId);
}

async function lookupSession(sdk: Stripe, account: Account, attempt: Checkout) {
  if (attempt.session_id) return stripeRequest(() => sdk.checkout.sessions.retrieve(attempt.session_id!));
  const sessions = await stripeRequest(() => sdk.checkout.sessions.list({
    customer: account.customer_id!, created: { gte: Math.floor(attempt.created_at.getTime() / 1000) - 5 }, limit: 100
  }));
  const found = sessions.data.find((session) => matchesSession(session, account, attempt));
  if (!found && sessions.has_more) throw new ServiceUnavailableException('The previous checkout could not be verified. Try again shortly.');
  return found;
}

async function reserveCheckout(scope: Scope, priceId: string, planId: string) {
  return transaction(async (client) => {
    await assertScope(scope, client);
    const account = await accountFor(scope, client, true);
    if (managesSubscription(account)) throw new ConflictException('Use Manage subscription to update your current plan.');
    const existing = (await client.query<Checkout>(openCheckout, [account.id])).rows[0];
    if (existing) return existing.id;
    const id = randomUUID();
    await client.query("INSERT INTO billing_checkouts (id,account_id,price_id,plan_id,expires_at) VALUES ($1,$2,$3,$4,now()+interval '2 hours')",
      [id, account.id, priceId, planId]);
    return id;
  });
}

async function ensureCustomer(scope: Scope, sdk: Stripe) {
  await transaction(async (client) => {
    await assertScope(scope, client);
    const account = await accountFor(scope, client);
    if (account.customer_id) return;
    const customer = await stripeRequest(() => sdk.customers.create({ metadata: { linkedup_account: account.id } },
      { idempotencyKey: `linkedup-customer-${account.id}` }));
    await client.query('UPDATE billing_accounts SET customer_id=$2 WHERE id=$1', [account.id, customer.id]);
  });
}

async function openOrResumeCheckout(scope: Scope, sdk: Stripe, checkoutId: string, priceId: string): Promise<CheckoutResult> {
  return transaction(async (client) => {
    await assertScope(scope, client);
    const account = await accountFor(scope, client);
    if (!account || managesSubscription(account)) return { error: 'Use Manage subscription to update your current plan.' };
    const attempt = (await client.query<Checkout>(openCheckout + ' AND id=$2', [account.id, checkoutId])).rows[0];
    if (!attempt) return { retry: true };
    const expiresAt = attempt.expires_at.getTime();
    const canCreate = expiresAt - Date.now() > 31 * 60 * 1000;
    const existing = attempt.session_id || !canCreate ? await lookupSession(sdk, account, attempt) : undefined;
    if (existing) {
      await recordSession(client, sdk, account, attempt, existing);
      if (existing.status === 'expired') return { retry: true };
      if (existing.status !== 'open') return { error: 'Stripe is confirming your checkout. Refresh billing status shortly.' };
    } else if (!canCreate) {
      if (Date.now() > expiresAt + 60_000) {
        await client.query("UPDATE billing_checkouts SET state='expired' WHERE id=$1", [attempt.id]);
        return { retry: true };
      }
      return { error: 'Your previous checkout is still being confirmed. Try again after it expires.' };
    }
    if (attempt.price_id !== priceId) return { error: 'Cancel your previous checkout before choosing a different plan.' };

    const metadata = { linkedup_account: account.id, linkedup_checkout: attempt.id };
    const session = existing ?? await stripeRequest(() => sdk.checkout.sessions.create({
      mode: 'subscription',
      customer: account.customer_id!,
      line_items: [{ price: attempt.price_id, quantity: 1 }],
      expires_at: Math.floor(expiresAt / 1000),
      subscription_data: { metadata },
      metadata,
      success_url: returnUrl(scope, 'checkout'),
      cancel_url: returnUrl(scope, 'back')
    }, { idempotencyKey: `linkedup-checkout-${attempt.id}` }));
    if (!existing) await recordSession(client, sdk, account, attempt, session);
    if (session.status === 'expired') return { retry: true };
    if (session.status !== 'open') return { error: 'Stripe is confirming your checkout. Refresh billing status shortly.' };
    const url = hostedUrl(session.url);
    if (!url) throw new ServiceUnavailableException('Stripe did not return a checkout link.');
    return { url };
  });
}

export async function startCheckout(scope: Scope, planId: string, interval: string) {
  await assertScope(scope);
  const sdk = provider();
  const slot = priceSlots.find((price) => price.plan.id === planId && price.plan.company === Boolean(scope.companyId) && price.interval === interval);
  if (!slot || !await getOffer(sdk, slot, true)) throw new BadRequestException('This plan and billing period are unavailable.');
  for (let count = 0; count < 2; count++) {
    const checkoutId = await reserveCheckout(scope, slot.id, slot.plan.id);
    await ensureCustomer(scope, sdk);
    const result = await openOrResumeCheckout(scope, sdk, checkoutId, slot.id);
    if ('url' in result) return { url: result.url };
    if ('error' in result) throw new ConflictException(result.error);
  }
  throw new ConflictException('Refresh billing status before trying checkout again.');
}

export async function cancelCheckout(scope: Scope, checkoutId: string) {
  const sdk = provider();
  const confirmed = await transaction(async (client) => {
    await assertScope(scope, client);
    const account = await accountFor(scope, client);
    if (!account) return true;
    const attempt = (await client.query<Checkout>(openCheckout + ' AND id=$2', [account.id, checkoutId])).rows[0];
    if (!attempt) return true;

    const session = account.customer_id ? await lookupSession(sdk, account, attempt) : undefined;
    if (!session) {
      if (account.customer_id && Date.now() <= attempt.expires_at.getTime() + 60_000) return false;
      await client.query("UPDATE billing_checkouts SET state='expired' WHERE id=$1", [attempt.id]);
      return true;
    }
    if (!matchesSession(session, account, attempt)) throw new ServiceUnavailableException('Stripe returned an unexpected checkout session.');
    const ended = session.status === 'open' ? await stripeRequest(() => sdk.checkout.sessions.expire(session.id)) : session;
    await recordSession(client, sdk, account, attempt, ended);
    return ended.status === 'expired';
  });
  if (!confirmed) throw new ConflictException('Refresh billing status, or resume checkout to see its current state in Stripe.');
  return { ok: true };
}

export async function openPortal(scope: Scope) {
  await assertScope(scope);
  const sdk = provider();
  const account = await accountFor(scope);
  if (!account?.customer_id) throw new BadRequestException('Billing management is available after starting checkout.');
  const configuration = scope.companyId ? companyPortalConfiguration : portalConfiguration;
  const session = await stripeRequest(() => sdk.billingPortal.sessions.create({
    customer: account.customer_id!,
    return_url: returnUrl(scope, 'portal'),
    ...(configuration ? { configuration } : {})
  }));
  const url = hostedUrl(session.url);
  if (!url) throw new ServiceUnavailableException('Stripe did not return a billing portal link.');
  return { url };
}

export async function invoices(scope: Scope) {
  await assertScope(scope);
  const account = await accountFor(scope);
  const sdk = stripe;
  if (!sdk || !account?.customer_id) return [];
  const list = await stripeRequest(() => sdk.invoices.list({ customer: account.customer_id!, limit: 20 }));
  return list.data.filter((invoice) => invoice.livemode === liveMode && stripeId(invoice.customer) === account.customer_id && invoice.status !== 'draft')
    .map((invoice) => ({
      id: invoice.id, number: invoice.number, date: new Date(invoice.created * 1000), status: invoice.status,
      total: invoice.total, currency: invoice.currency, url: hostedUrl(invoice.hosted_invoice_url), pdf: hostedUrl(invoice.invoice_pdf)
    }));
}

export async function applyBillingEvent(sdk: Stripe, event: Stripe.Event) {
  if (event.livemode !== liveMode) return;
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.expired':
    case 'checkout.session.async_payment_succeeded':
    case 'checkout.session.async_payment_failed':
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
    case 'customer.subscription.paused':
    case 'customer.subscription.resumed':
      break;
    default:
      return;
  }
  const resource = event.data.object;
  const customerId = stripeId(resource.customer);
  if (!customerId) return;

  await transaction(async (client) => {
    const account = (await client.query<Account>('SELECT * FROM billing_accounts WHERE customer_id=$1 AND live_mode=$2 FOR UPDATE',
      [customerId, liveMode])).rows[0];
    if (!account) return;
    const entry = await client.query('INSERT INTO billing_webhook_events (id,account_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',
      [event.id, account.id]);
    if (!entry.rowCount) return;
    if (resource.object === 'subscription') {
      await reconcileSubscription(client, sdk, account, resource.id);
      return;
    }
    if (resource.object !== 'checkout.session' || !uuid.test(resource.metadata?.linkedup_checkout ?? '')) return;
    const attempt = (await client.query<Checkout>('SELECT * FROM billing_checkouts WHERE id=$1 AND account_id=$2',
      [resource.metadata?.linkedup_checkout, account.id])).rows[0];
    if (attempt && matchesSession(resource, account, attempt) && (!attempt.session_id || attempt.session_id === resource.id)) {
      const session = await stripeRequest(() => sdk.checkout.sessions.retrieve(resource.id));
      await recordSession(client, sdk, account, attempt, session);
    }
  });
}
