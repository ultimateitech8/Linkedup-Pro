import { Body, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Query, Req, Res,
  StreamableFile, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { MemberUploadGuard, positiveId, read, requireUser } from './access.js';
import { db } from './database.js';
import { platformStaff } from './platform-admin.js';
import {
  clearInboxThread, createGroupThread, directThread, emojis, getInboxFile, inboxFile, inboxList, inboxMemberId, inboxPeople, inboxRequestCount, messageInput,
  inboxDetails, inboxUnreadCount, readThread, sendInboxMessage, updateInbox, updateMessage
} from './inbox.js';
import { memberAccess } from './entitlements.js';
import { resumeDisposition, resumeMaxBytes, type ResumeUpload } from './resume.js';

const search = z.string().trim().max(120).default('');
const threadList = z.object({ view: z.enum(['focused','requests','archived']).default('focused'), q: search });
const messageList = z.object({ before: positiveId.optional(), q: search, around: positiveId.optional() })
  .refine((fields) => !fields.around || (!fields.before && !fields.q), 'Open the original message without search filters.');
const detailList = z.object({ view: z.enum(['pinned','files','links']), before: positiveId.optional() });
const threadChange = z.object({
  archived: z.boolean().optional(), muted: z.boolean().optional(), readThrough: positiveId.optional(),
  request: z.enum(['accepted','declined']).optional(), typing: z.boolean().optional(), pinned: z.boolean().optional(),
  markUnread: z.literal(true).optional(), clearUnreadAt: z.iso.datetime().optional(),
  followUpAt: z.iso.datetime().nullable().optional()
});
const messageChange = z.union([
  z.object({ body: z.string().trim().max(3000) }).strict(),
  z.object({ emoji: z.enum(emojis).nullable() }).strict(),
  z.object({ pinned: z.boolean() }).strict(),
  z.object({ reason: z.enum(['Spam','Harassment','Fraud or impersonation','Other']) }).strict()
]);

@Controller('api')
export class InboxController {
  @Get('inbox')
  async list(@Req() request: Request, @Query() query: unknown) {
    const user = await requireUser(request);
    const { view, q } = read(threadList,query);
    return inboxList(user.id,view,q);
  }

  @Get('inbox/access')
  async access(@Req() request: Request) {
    const user = await requireUser(request);
    const [{ inMailLimit }, usage] = await Promise.all([
      memberAccess(user.id),
      db.query<{ used: number }>("SELECT used FROM inmail_usage WHERE user_id=$1 AND month=date_trunc('month',now() AT TIME ZONE 'UTC')::date", [user.id])
    ]);
    return { inMailLimit, remaining: Math.max(0,inMailLimit-(usage.rows[0]?.used ?? 0)) };
  }

  @Get('inbox/people')
  async findPeople(@Req() request: Request, @Query('q') q: unknown) {
    return inboxPeople((await requireUser(request)).id,read(search,q));
  }

  @Get('inbox/request-count')
  async requestCount(@Req() request: Request) {
    return inboxRequestCount((await requireUser(request)).id);
  }

  @Get('inbox/unread-count')
  async unreadCount(@Req() request: Request) {
    return inboxUnreadCount((await requireUser(request)).id);
  }

  @Post('inbox/direct')
  async direct(@Req() request: Request, @Body() body: unknown) {
    const user = await requireUser(request);
    const { person, application } = read(z.object({ person: inboxMemberId, application: positiveId.optional() }),body);
    return directThread(user.id,person,application);
  }

  @Post('inbox/groups')
  async group(@Req() request: Request, @Body() body: unknown) {
    const user = await requireUser(request);
    const { title, members } = read(z.object({
      title: z.string().trim().min(1).max(80), members: z.array(inboxMemberId).min(2).max(15)
    }),body);
    return createGroupThread(user.id,title,members);
  }

  @Get('inbox/threads/:id')
  async thread(@Req() request: Request, @Param('id') id: string, @Query() query: unknown) {
    const user = await requireUser(request);
    const { before, q, around } = read(messageList,query);
    return readThread(user.id,read(positiveId,id),before,q,around);
  }

  @Get('inbox/threads/:id/details')
  async details(@Req() request: Request, @Param('id') id: string, @Query() query: unknown) {
    const user = await requireUser(request);
    const { view, before } = read(detailList,query);
    return inboxDetails(user.id,read(positiveId,id),view,before);
  }

  @Patch('inbox/threads/:id')
  async settings(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const user = await requireUser(request);
    return updateInbox(user.id,read(positiveId,id),read(threadChange,body));
  }

  @Delete('inbox/threads/:id')
  async clearThread(@Req() request: Request, @Param('id') id: string) {
    return clearInboxThread((await requireUser(request)).id,read(positiveId,id));
  }

  @Post('inbox/threads/:id/messages')
  @UseGuards(MemberUploadGuard)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: resumeMaxBytes + 1, fieldSize: 16384, fields: 3, files: 1, parts: 5 } }))
  async send(@Req() request: Request, @Param('id') id: string, @Body() body: unknown, @UploadedFile() file?: ResumeUpload) {
    const user = await requireUser(request);
    return sendInboxMessage(user,read(positiveId,id),read(messageInput,body ?? {}),file ? inboxFile(file) : undefined);
  }

  @Post('messages/:recipient')
  async legacyMessage(@Req() request: Request, @Param('recipient') recipient: string, @Body() body: unknown) {
    const user = await requireUser(request);
    const fields = read(messageInput,body);
    const thread = await directThread(user.id,read(inboxMemberId,recipient),undefined,true);
    await sendInboxMessage(user,thread.id,fields);
    return { ok: true };
  }

  @Patch('inbox/messages/:id')
  async change(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const user = await requireUser(request);
    return updateMessage(user.id,read(positiveId,id),read(messageChange,body));
  }

  @Delete('inbox/messages/:id')
  async remove(@Req() request: Request, @Param('id') id: string) {
    const user = await requireUser(request);
    return updateMessage(user.id,read(positiveId,id),{ remove: true });
  }

  @Get('inbox/messages/:id/file')
  async file(@Req() request: Request, @Param('id') id: string, @Res({ passthrough: true }) response: Response) {
    const user = await requireUser(request);
    const file = await getInboxFile(user.id,read(positiveId,id));
    response.setHeader('X-Content-Type-Options','nosniff');
    return new StreamableFile(file.content, {
      type: file.mime, disposition: file.mime === 'application/pdf' ? resumeDisposition(file.filename,'attachment.pdf') : 'inline'
    });
  }

  @Get('moderation/messages')
  async reports(@Req() request: Request) {
    await platformStaff(request);
    const { rows } = await db.query(`SELECT id,sender_name AS sender,excerpt,filename,reason,created_at AS "reportedAt"
      FROM message_reports WHERE reviewed_at IS NULL ORDER BY id LIMIT 100`);
    return rows;
  }

  @Post('moderation/messages/:id/review')
  async review(@Req() request: Request, @Param('id') id: string) {
    await platformStaff(request);
    if (!(await db.query('UPDATE message_reports SET reviewed_at=now() WHERE id=$1 AND reviewed_at IS NULL', [read(positiveId,id)])).rowCount) {
      throw new NotFoundException('This report is unavailable.');
    }
    return { ok: true };
  }
}
