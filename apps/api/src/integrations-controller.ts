import { Body, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { fromNodeHeaders } from 'better-auth/node';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { positiveId, read, requireUser } from './access.js';
import { applicationStages, moveApplication } from './hiring.js';
import { atsApplications, createIntegration, crmRecords, integrationAccess, integrationInput, integrationWorkspace, revokeIntegration } from './integrations.js';
import { auth, db } from './database.js';
import { disconnectSession } from './realtime.js';
import { accountArchive, removeAccount } from './account-data.js';
import { beginCompanyVerification, companyVerificationStatus, confirmCompanyVerification } from './company-verification.js';

const offset = z.coerce.number().int().min(0).max(2147483647).default(0);

@Controller('api')
export class IntegrationsController {
  @Get('account/export')
  async archive(@Req() request: Request, @Res() response: Response) {
    const user = await requireUser(request);
    const payload = await accountArchive(user.id);
    response.setHeader('Content-Disposition','attachment; filename="linkedup-account-data.json"');
    response.setHeader('X-Content-Type-Options','nosniff');
    response.json(payload);
  }

  @Post('account/deletion')
  async deletion(@Req() request: Request, @Body() body: unknown) {
    const user = await requireUser(request);
    const { password } = read(z.object({ password: z.string().min(1).max(128) }),body);
    await auth.api.verifyPassword({ headers: fromNodeHeaders(request.headers),body:{ password } }).catch(() => {
      throw new ForbiddenException('Enter your current password to continue.');
    });
    return removeAccount(user);
  }

  @Post('account/deletion/confirm')
  async confirmDeletion(@Req() request: Request, @Body() body: unknown) {
    const user = await requireUser(request);
    const { token } = read(z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }),body);
    return removeAccount(user,token);
  }

  @Get('companies/:id/verification')
  async companyVerification(@Req() request: Request, @Param('id') raw: string) {
    return companyVerificationStatus((await requireUser(request)).id,read(positiveId,raw));
  }

  @Post('companies/:id/verification')
  async requestVerification(@Req() request: Request, @Param('id') raw: string) {
    return beginCompanyVerification((await requireUser(request)).id,read(positiveId,raw));
  }

  @Post('companies/:id/verification/confirm')
  async confirmVerification(@Req() request: Request, @Param('id') raw: string) {
    return confirmCompanyVerification((await requireUser(request)).id,read(positiveId,raw));
  }

  @Get('account/security')
  async security(@Req() request: Request) {
    const user = await requireUser(request);
    const session = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
    const [sessions,accounts] = await Promise.all([
      db.query(`SELECT id,"userAgent" AS device,"createdAt" AS "createdAt","updatedAt" AS "lastActive",id=$2 AS current
        FROM "session" WHERE "userId"=$1 AND "expiresAt">now() ORDER BY (id=$2) DESC,"updatedAt" DESC`, [user.id,session?.session.id]),
      db.query(`SELECT "providerId" AS provider FROM account WHERE "userId"=$1
        AND "providerId" IN ('google','apple') ORDER BY "providerId"`, [user.id])
    ]);
    return { sessions: sessions.rows, providers: accounts.rows.map((item) => item.provider) };
  }

  @Delete('account/sessions/:id')
  async revokeSession(@Req() request: Request, @Param('id') raw: string) {
    const user = await requireUser(request);
    const session = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
    const id = read(z.string().min(1).max(128),raw);
    if (session?.session.id===id) throw new ForbiddenException('Use Sign out to end this session.');
    if (!(await db.query('DELETE FROM "session" WHERE "userId"=$1 AND id=$2', [user.id,id])).rowCount) {
      throw new NotFoundException('This session is unavailable.');
    }
    disconnectSession(id);
    return { ok: true };
  }

  @Get('integrations')
  async workspace(@Req() request: Request) {
    return integrationWorkspace((await requireUser(request)).id);
  }

  @Post('integrations')
  async create(@Req() request: Request, @Body() body: unknown) {
    return createIntegration((await requireUser(request)).id,read(integrationInput,body));
  }

  @Delete('integrations/:id')
  async remove(@Req() request: Request, @Param('id') id: string) {
    return revokeIntegration((await requireUser(request)).id,read(positiveId,id));
  }

  @Get('integrations/v1/ats/applications')
  async applications(@Req() request: Request, @Query() query: unknown) {
    const connector = await integrationAccess(request.get('authorization'),'ats');
    const { after,job } = read(z.object({ after: offset, job: positiveId.optional() }),query);
    return atsApplications(connector,after,job);
  }

  @Patch('integrations/v1/ats/applications/:id')
  async stage(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const connection = await integrationAccess(request.get('authorization'),'ats');
    const { status,version } = read(z.object({ status: applicationStages,version: z.number().int().min(0).max(2147483647) }),body);
    return moveApplication(connection.owner,read(positiveId,id),status,{ company: connection.company!, version, connector: connection.id });
  }

  @Get('integrations/v1/crm/:resource')
  async crm(@Req() request: Request, @Param('resource') resource: string, @Query('offset') raw: unknown) {
    const connector = await integrationAccess(request.get('authorization'),'crm');
    return crmRecords(connector,read(z.enum(['leads','accounts']),resource),read(offset,raw));
  }
}
