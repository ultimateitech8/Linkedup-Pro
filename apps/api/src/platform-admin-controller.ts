import { Body, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, Patch, Post, Query, Req, Res, StreamableFile } from '@nestjs/common';
import { fromNodeHeaders } from 'better-auth/node';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { companyIdentityQueue, reviewCompanyClaim, reviewCompanyDuplicate } from './company-ownership.js';
import { positiveId, read, requireUser } from './access.js';
import { auth, db, managedStaffRoles } from './database.js';
import { actOnPlatform, adminDirectories, canManage, platformDirectory, platformOverview, platformStaff, reportFields, reportKinds, reportToPlatform, reviewInput,
  reviewQueue, staffPermissions, staffSession, staffVerification, verifiedStaff } from './platform-admin.js';
import { acceptStaffInvitation, announcements, changeAnnouncement, changeStaffRole, editAnnouncement, financeActivity, inviteStaff, liveAnnouncements,
  revokeStaffInvitation, saveAnnouncement, staffDirectory } from './platform-management.js';
import { disconnectSession } from './realtime.js';
import { caseChange, caseDetails, caseFilters, caseKey, listCases, queueSummary, updateCase } from './admin-operations.js';
import { appealToken, checkSupportOrigin, memberSupport, requestSuspensionAppeal, submitSupport, submitSuspensionAppeal,
  supportInput, suspensionAppealStatus } from './admin-support.js';
import { platformHealth } from './platform-health.js';

const directory = z.enum(adminDirectories);
const filters = z.object({ q: z.string().trim().max(120).default(''), page: z.coerce.number().int().min(1).max(500).default(1) });
const targetId = z.string().trim().min(1).max(128);
const reason = z.string().trim().min(3).max(500);
const announcementInput = z.object({ title:z.string().trim().min(3).max(120),body:z.string().trim().min(3).max(2000) });

@Controller('api')
export class PlatformAdminController {
  @Get('admin/access')
  async access(@Req() request: Request) {
    const staff = await staffSession(request);
    const verification = staffVerification(staff);
    return { name:staff.user.name, role:staff.role, permissions:staffPermissions[staff.role], verification };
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
    await platformStaff(request,'overview');
    const [overview,queue] = await Promise.all([platformOverview(),queueSummary()]);
    return { ...overview,queue };
  }

  @Get('admin/platform-health')
  async health(@Req() request:Request) {
    await platformStaff(request,'overview');
    return platformHealth();
  }

  @Get('admin/cases')
  async cases(@Req() request:Request,@Query() query:unknown) {
    const { role } = await verifiedStaff(request);
    if (!canManage(role,'review')) throw new ForbiddenException('Your staff role cannot review cases.');
    return listCases(role,read(caseFilters,query));
  }

  @Get('admin/cases/:key')
  async case(@Req() request:Request,@Param('key') key:string) {
    const { role } = await verifiedStaff(request);
    if (!canManage(role,'review')) throw new ForbiddenException('Your staff role cannot review cases.');
    return caseDetails(role,read(caseKey,key));
  }

  @Patch('admin/cases/:key')
  async changeCase(@Req() request:Request,@Param('key') key:string,@Body() body:unknown) {
    const { role,user } = await verifiedStaff(request);
    if (!canManage(role,'review')) throw new ForbiddenException('Your staff role cannot review cases.');
    return updateCase(role,user.id,read(caseKey,key),read(caseChange,body));
  }

  @Get('support')
  async support(@Req() request:Request) {
    return memberSupport((await requireUser(request)).id);
  }

  @Post('support')
  async createSupport(@Req() request:Request,@Body() body:unknown) {
    return submitSupport((await requireUser(request)).id,read(supportInput,body));
  }

  @Post('support/suspension-link')
  async appealLink(@Req() request:Request,@Body() body:unknown) {
    checkSupportOrigin(request.get('origin'));
    return requestSuspensionAppeal(read(z.object({ email:z.email().max(254) }),body).email);
  }

  @Post('support/suspension-status')
  async appealStatus(@Req() request:Request,@Body() body:unknown) {
    checkSupportOrigin(request.get('origin'));
    return suspensionAppealStatus(read(z.object({ token:appealToken }),body).token);
  }

  @Post('support/suspension-appeal')
  async submitAppeal(@Req() request:Request,@Body() body:unknown) {
    checkSupportOrigin(request.get('origin'));
    const input = read(z.object({ token:appealToken,body:supportInput.shape.body }),body);
    return submitSuspensionAppeal(input.token,input.body);
  }

  @Get('admin/review')
  async review(@Req() request: Request) {
    await platformStaff(request,'review');
    return reviewQueue();
  }

  @Get('admin/campaign-images/:id')
  async image(@Req() request: Request, @Param('id') id: string, @Res({ passthrough: true }) response: Response) {
    await platformStaff(request,'campaigns');
    const { rows: [file] } = await db.query<{ mime: string; image: Buffer }>(`SELECT image,image_type AS mime FROM ad_campaigns
      WHERE id=$1 AND state<>'draft' AND image IS NOT NULL`, [read(positiveId,id)]);
    if (!file) throw new NotFoundException('This creative is unavailable.');
    response.setHeader('X-Content-Type-Options','nosniff');
    return new StreamableFile(file.image,{ type: file.mime });
  }

  @Get('admin/directory/:tab')
  async directory(@Req() request: Request, @Param('tab') raw: string, @Query() query: unknown) {
    const tab = read(directory,raw);
    await platformStaff(request,tab);
    const { q,page } = read(filters,query);
    return platformDirectory(tab,q,page);
  }

  @Patch('admin/actions')
  async action(@Req() request: Request, @Body() body: unknown) {
    const fields = read(reviewInput,body);
    const permission = { member:'members',job:'jobs',campaign:'campaigns',report:'review' } as const;
    const user = await platformStaff(request,permission[fields.kind]);
    return actOnPlatform(user.id,fields,fields.kind==='member');
  }

  @Get('admin/company-identity')
  async companyIdentity(@Req() request: Request) {
    await platformStaff(request,'companies');
    return companyIdentityQueue();
  }

  @Patch('admin/company-identity/claims/:id')
  async ownershipDecision(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const staff = await platformStaff(request,'companies');
    const { approve, reason } = read(z.object({ approve: z.boolean(), reason: z.string().trim().min(3).max(500) }),body);
    return reviewCompanyClaim(staff.id,read(positiveId,id),approve,reason);
  }

  @Patch('admin/company-identity/duplicates')
  async duplicateDecision(@Req() request: Request, @Body() body: unknown) {
    const staff = await platformStaff(request,'companies');
    const { key } = read(z.object({ key: z.string().regex(/^(name|domain):[a-f0-9]{32}$/) }),body);
    return reviewCompanyDuplicate(staff.id,key);
  }

  @Get('admin/search')
  async search(@Req() request:Request,@Query('q') raw:unknown) {
    const staff = await verifiedStaff(request);
    const q = read(z.string().trim().min(2).max(120),raw);
    const searchable = adminDirectories.filter((tab) => canManage(staff.role,tab));
    const groups = await Promise.all(searchable.map(async (tab) => ({ tab,...await platformDirectory(tab,q,1,5) })));
    return groups.filter(({ items }) => items.length>0);
  }

  @Get('admin/staff')
  async staff(@Req() request:Request) {
    await platformStaff(request,'staff');
    return staffDirectory();
  }

  @Post('admin/staff/invitations')
  async invite(@Req() request:Request,@Body() body:unknown) {
    const actor = await platformStaff(request,'staff');
    const { email,role } = read(z.object({ email:z.email().max(254),role:z.enum(managedStaffRoles) }),body);
    return inviteStaff(actor.id,email,role);
  }

  @Patch('admin/staff/invitations/:id')
  async cancelInvitation(@Req() request:Request,@Param('id') id:string) {
    const actor = await platformStaff(request,'staff');
    return revokeStaffInvitation(actor.id,read(positiveId,id));
  }

  @Post('admin/staff-invitations/accept')
  async accept(@Req() request:Request,@Body() body:unknown) {
    const member = await requireUser(request);
    const { token } = read(z.object({ token:z.string().regex(/^[\w-]{43}$/) }),body);
    return acceptStaffInvitation(member.id,token);
  }

  @Patch('admin/staff/:id')
  async changeRole(@Req() request:Request,@Param('id') id:string,@Body() body:unknown) {
    const actor = await platformStaff(request,'staff');
    const change = read(z.object({ role:z.enum(managedStaffRoles).nullable(),reason }),body);
    return changeStaffRole(actor.id,read(targetId,id),change.role,change.reason);
  }

  @Get('admin/announcements')
  async announcementBoard(@Req() request:Request) {
    await platformStaff(request,'announcements');
    return announcements();
  }

  @Get('admin/finance')
  async finance(@Req() request:Request) {
    await platformStaff(request,'subscriptions');
    return financeActivity();
  }

  @Post('admin/announcements')
  async draftAnnouncement(@Req() request:Request,@Body() raw:unknown) {
    const actor = await platformStaff(request,'announcements');
    const { title,body } = read(announcementInput,raw);
    return saveAnnouncement(actor.id,title,body);
  }

  @Patch('admin/announcements/:id/draft')
  async updateDraft(@Req() request:Request,@Param('id') id:string,@Body() raw:unknown) {
    const actor = await platformStaff(request,'announcements');
    const { title,body } = read(announcementInput,raw);
    return editAnnouncement(actor.id,read(positiveId,id),title,body);
  }

  @Patch('admin/announcements/:id')
  async announcementAction(@Req() request:Request,@Param('id') id:string,@Body() body:unknown) {
    const actor = await platformStaff(request,'announcements');
    const { action } = read(z.object({ action:z.enum(['publish','archive']) }),body);
    return changeAnnouncement(actor.id,read(positiveId,id),action);
  }

  @Get('platform-announcements')
  async memberAnnouncements(@Req() request:Request) {
    await requireUser(request);
    return liveAnnouncements();
  }

  @Post('reports/:kind/:id')
  async report(@Req() request: Request, @Param('kind') raw: string, @Param('id') id: string, @Body() body: unknown) {
    const user = await requireUser(request);
    return reportToPlatform(user.id,read(reportKinds,raw),read(targetId,id),read(reportFields,body));
  }
}
