import { Body, Controller, Get, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { positiveId, read, requireUser } from './access.js';
import { campaignAnalytics, companyAnalytics, hiringAnalytics, personalAnalytics, type AnalyticsDays } from './analytics.js';
import { recordPostImpression, recordProfileView, recordSearchAppearances } from './analytics-events.js';
import { companyHistoryAccess, memberAccess, planRequired } from './entitlements.js';

const id = z.string().trim().min(1).max(128);
const searchInput = z.object({ query: z.string().trim().min(1).max(240), results: z.array(id).min(1).max(3) });
const period = z.enum(['7', '30', '90']).default('30').transform((value) => Number(value) as AnalyticsDays);

async function reportScope(member: string, days: AnalyticsDays, feature: 'businessHistory' | 'hiringHistory') {
  if (days !== 90 || (await memberAccess(member))[feature]) return null;
  const companies = await companyHistoryAccess(member);
  if (!companies.length) planRequired('90-day reports require a plan with extended reporting.');
  return companies;
}

@Controller('api/analytics')
export class AnalyticsController {
  @Get('access')
  async access(@Req() request: Request) {
    const user = await requireUser(request);
    const [member, companies] = await Promise.all([memberAccess(user.id), companyHistoryAccess(user.id)]);
    const companyScope = companies.length ? 'companies' : 'none';
    return {
      personal: member.personalHistory ? 'all' : 'none',
      companies: member.businessHistory ? 'all' : companyScope,
      hiring: member.hiringHistory ? 'all' : companyScope,
      campaigns: member.businessHistory ? 'all' : companyScope
    };
  }

  @Get('personal')
  async personal(@Req() request: Request, @Query('days') days: unknown) {
    const user = await requireUser(request);
    const range = read(period, days);
    if (range === 90 && !(await memberAccess(user.id)).personalHistory) {
      planRequired('90-day profile and content reports require a plan with extended profile history.');
    }
    return personalAnalytics(user.id, range);
  }

  @Get('companies')
  async companies(@Req() request: Request, @Query('days') days: unknown, @Query('company') company: unknown) {
    const user = await requireUser(request);
    const range = read(period, days);
    const requested = read(positiveId.optional(),company);
    const scope = await reportScope(user.id, range, 'businessHistory');
    return companyAnalytics(user.id,range,requested ? (scope ? scope.filter((id) => id===requested) : [requested]) : scope);
  }

  @Get('hiring')
  async hiring(@Req() request: Request, @Query('days') days: unknown) {
    const user = await requireUser(request);
    const range = read(period, days);
    return hiringAnalytics(user.id, range, await reportScope(user.id, range, 'hiringHistory'));
  }

  @Get('campaigns')
  async campaigns(@Req() request: Request, @Query('days') days: unknown) {
    const user = await requireUser(request);
    const range = read(period, days);
    return campaignAnalytics(user.id, range, await reportScope(user.id, range, 'businessHistory'));
  }

  @Post('events/profile')
  async profile(@Req() request: Request, @Body('id') target: unknown) {
    await recordProfileView((await requireUser(request)).id, read(id, target));
    return { ok: true };
  }

  @Post('events/search')
  async search(@Req() request: Request, @Body() payload: unknown) {
    const viewer = await requireUser(request);
    const fields = read(searchInput, payload);
    await recordSearchAppearances(viewer.id, fields.query, fields.results);
    return { ok: true };
  }

  @Post('events/post')
  async post(@Req() request: Request, @Body('id') postId: unknown) {
    await recordPostImpression((await requireUser(request)).id, read(positiveId, postId));
    return { ok: true };
  }
}
