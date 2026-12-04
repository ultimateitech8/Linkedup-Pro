import { monitorOperation } from './platform-health.js';
import { BadRequestException, Body, Controller, Get, HttpCode, Post, Query, Req, ServiceUnavailableException, type RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import type Stripe from 'stripe';
import { z } from 'zod';
import { positiveId, read, requireUser } from './access.js';
import { applyBillingEvent, billingOverview, cancelCheckout, invoices, openPortal, startCheckout } from './billing.js';
import { billingIntervals, stripe, webhookSecret } from './billing-provider.js';
import { memberAccess } from './entitlements.js';
import { applyAdBillingEvent } from './ad-billing.js';

const scopeSchema = z.object({ companyId: positiveId.optional() });
const checkoutSchema = scopeSchema.extend({ plan: z.string().min(1).max(40), interval: z.enum(billingIntervals) });

@Controller('api/billing')
export class BillingController {
  @Get('access')
  async access(@Req() request: Request) {
    return memberAccess((await requireUser(request)).id);
  }

  @Get()
  async overview(@Req() request: Request, @Query() query: unknown) {
    const user = await requireUser(request);
    return billingOverview({ memberId: user.id, ...read(scopeSchema, query) });
  }

  @Get('invoices')
  async invoiceHistory(@Req() request: Request, @Query() query: unknown) {
    const user = await requireUser(request);
    return invoices({ memberId: user.id, ...read(scopeSchema, query) });
  }

  @Post('checkout')
  async checkout(@Req() request: Request, @Body() body: unknown) {
    const user = await requireUser(request);
    const { companyId, plan, interval } = read(checkoutSchema, body);
    return startCheckout({ memberId: user.id, companyId }, plan, interval);
  }

  @Post('checkout/cancel')
  async endCheckout(@Req() request: Request, @Body() body: unknown) {
    const user = await requireUser(request);
    const { companyId, checkoutId } = read(scopeSchema.extend({ checkoutId: z.uuid() }), body);
    return cancelCheckout({ memberId: user.id, companyId }, checkoutId);
  }

  @Post('portal')
  async portal(@Req() request: Request, @Body() body: unknown) {
    const user = await requireUser(request);
    return openPortal({ memberId: user.id, ...read(scopeSchema, body) });
  }

  @Post('webhook')
  @HttpCode(200)
  async webhook(@Req() request: RawBodyRequest<Request>) {
    if (!stripe) throw new ServiceUnavailableException('Stripe billing has not been configured.');
    const signature = request.get('stripe-signature');
    if (!signature || !request.rawBody) throw new BadRequestException('Missing Stripe signature or payload.');
    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(request.rawBody, signature, webhookSecret);
    } catch {
      throw new BadRequestException('Invalid Stripe signature or payload.');
    }
    const provider = stripe;
    await monitorOperation('Stripe webhooks',event.livemode ? 'Live' : 'Test',async () => {
      if (!(await applyAdBillingEvent(provider,event))) await applyBillingEvent(provider,event);
    });
    return { received: true };
  }
}
