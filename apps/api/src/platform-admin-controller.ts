import { Body, Controller, Get, HttpCode, NotFoundException, Param, Patch, Post, Query, Req, Res, StreamableFile } from '@nestjs/common';
import { fromNodeHeaders } from 'better-auth/node';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { companyIdentityQueue, reviewCompanyClaim, reviewCompanyDuplicate } from './company-ownership.js';
import { positiveId, read, requireUser } from './access.js';
import { auth, db, demoMode, demoPassword, isPlatformAdmin } from './database.js';
import { actOnPlatform, platformDirectory, platformOverview, platformStaff, reportFields, reportKinds, reportToPlatform, reviewInput,
  reviewQueue, staffSession, staffVerification } from './platform-admin.js';
import { disconnectSession } from './realtime.js';

const directory = z.enum(['members','jobs','campaigns','subscriptions','audit']);
const filters = z.object({ q: z.string().trim().max(120).default(''), page: z.coerce.number().int().min(1).max(500).default(1) });
const targetId = z.string().trim().min(1).max(128);

@Controller('api')
export class PlatformAdminController {
  @Get('admin/access')
  async access(@Req() request: Request) {
    const staff = await staffSession(request);
    const verification = staffVerification(staff);
    return { name: staff.user.name, full: isPlatformAdmin(staff.user), verification,
      demoSetupPassword: demoMode && staff.user.email === 'maya@example.test' && verification === 'setup' ? demoPassword : undefined };
  }

  @Post('admin/reauthenticate')
  @HttpCode(200)
  async reauthenticate(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const { session } = await staffSession(request);
    const signedOut = await auth.api.signOut({ headers: fromNodeHeaders(request.headers), asResponse: true });
    for (const cookie of signedOut.headers.getSetCookie()) response.append('Set-Cookie',cookie);
    const trustedDevice = (await auth.$context).createAuthCookie('trust_device');
    response.clearCookie(trustedDevice.name,{
      path: trustedDevice.attributes.path,domain: trustedDevice.attributes.domain,
      secure: trustedDevice.attributes.secure,httpOnly: trustedDevice.attributes.httpOnly,sameSite: 'lax'
    });
    disconnectSession(session.id);
    return { ok: signedOut.ok };
  }

  @Get('admin/overview')
  async overview(@Req() request: Request) {
    await platformStaff(request,true);
    return platformOverview();
  }

  @Get('admin/review')
  async review(@Req() request: Request) {
    await platformStaff(request);
    return reviewQueue();
  }

  @Get('admin/campaign-images/:id')
  async image(@Req() request: Request, @Param('id') id: string, @Res({ passthrough: true }) response: Response) {
    await platformStaff(request);
    const { rows: [file] } = await db.query<{ mime: string; image: Buffer }>(`SELECT image,image_type AS mime FROM ad_campaigns
      WHERE id=$1 AND state<>'draft' AND image IS NOT NULL`, [read(positiveId,id)]);
    if (!file) throw new NotFoundException('This creative is unavailable.');
    response.setHeader('X-Content-Type-Options','nosniff');
    return new StreamableFile(file.image,{ type: file.mime });
  }

  @Get('admin/directory/:tab')
  async directory(@Req() request: Request, @Param('tab') raw: string, @Query() query: unknown) {
    const tab = read(directory,raw);
    await platformStaff(request,tab==='members' || tab==='subscriptions' || tab==='audit');
    const { q,page } = read(filters,query);
    return platformDirectory(tab,q,page);
  }

  @Patch('admin/actions')
  async action(@Req() request: Request, @Body() body: unknown) {
    const fields = read(reviewInput,body);
    const full = fields.kind==='member';
    const user = await platformStaff(request,full);
    return actOnPlatform(user.id,fields,full);
  }

  @Get('admin/company-identity')
  async companyIdentity(@Req() request: Request) {
    await platformStaff(request,true);
    return companyIdentityQueue();
  }

  @Patch('admin/company-identity/claims/:id')
  async ownershipDecision(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const staff = await platformStaff(request,true);
    const { approve, reason } = read(z.object({ approve: z.boolean(), reason: z.string().trim().min(3).max(500) }),body);
    return reviewCompanyClaim(staff.id,read(positiveId,id),approve,reason);
  }

  @Patch('admin/company-identity/duplicates')
  async duplicateDecision(@Req() request: Request, @Body() body: unknown) {
    const staff = await platformStaff(request,true);
    const { key } = read(z.object({ key: z.string().regex(/^(name|domain):[a-f0-9]{32}$/) }),body);
    return reviewCompanyDuplicate(staff.id,key);
  }

  @Post('reports/:kind/:id')
  async report(@Req() request: Request, @Param('kind') raw: string, @Param('id') id: string, @Body() body: unknown) {
    const user = await requireUser(request);
    return reportToPlatform(user.id,read(reportKinds,raw),read(targetId,id),read(reportFields,body));
  }
}
