import { Body, Controller, Get, Param, Patch, PayloadTooLargeException, Post, Req, Res, StreamableFile, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { MemberUploadGuard, positiveId, read, requireUser } from './access.js';
import { changeMembership, createGroup, getGroupPreferences, groupImage, inviteConnections, listGroups, moderateDiscussion, reportGroup, reviewMember,
  saveGroupPreferences, startDiscussion, updateGroupSettings, viewGroup } from './groups.js';
import { coverMaxBytes, validateCover, type CoverUpload } from './publication-cover.js';

const field = (max: number) => z.string().trim().min(1).max(max);
const createFields = z.object({ name: field(80), description: field(700), industry: field(60),
  location: z.string().trim().max(120).default(''), visibility: z.enum(['public', 'private']) });
type GroupFiles = { profileImage?: CoverUpload[]; backgroundImage?: CoverUpload[] };
const branding = FileFieldsInterceptor([{ name: 'profileImage', maxCount: 1 }, { name: 'backgroundImage', maxCount: 1 }], {
  limits: { fileSize: coverMaxBytes + 1, fieldSize: 12_000, fields: 5, files: 2, parts: 8 }
});
const personalPreferences = z.object({
  allowMemberMessages:z.boolean(),allowMemberConnections:z.boolean(),allowEventInvites:z.boolean(),allowMentions:z.boolean(),
  showMembershipProfile:z.boolean(),showMembershipSearch:z.boolean(),showInDirectory:z.boolean(),showActivityProfile:z.boolean(),
  notifyNewPosts:z.boolean(),notifyComments:z.boolean(),notifyAnnouncements:z.boolean(),notifyMentions:z.boolean(),notifyEvents:z.boolean(),
  notifyActivity:z.boolean(),notificationFrequency:z.enum(['all','important','daily','weekly','none']),showInFeed:z.boolean(),
  prioritizeContent:z.boolean(),muted:z.boolean(),defaultSort:z.enum(['latest','popular','recommended'])
}).partial().strict();

@Controller('api/groups')
export class GroupsController {
  @Get()
  async list(@Req() request: Request) {
    return listGroups((await requireUser(request)).id);
  }

  @Post()
  @UseGuards(MemberUploadGuard)
  @UseInterceptors(branding)
  async create(@Req() request: Request, @Body() body: unknown, @UploadedFiles() files?: GroupFiles) {
    if (files?.profileImage?.[0] && files.profileImage[0].buffer.length > 2 * 1024 * 1024) {
      throw new PayloadTooLargeException('Choose a group profile image up to 2 MB.');
    }
    return createGroup((await requireUser(request)).id, {
      ...read(createFields, body), profileImage: validateCover(files?.profileImage?.[0]),
      backgroundImage: validateCover(files?.backgroundImage?.[0])
    });
  }

  @Get(':id/media/:kind')
  async media(@Req() request: Request, @Param('id') id: string, @Param('kind') kind: string, @Res({ passthrough: true }) response: Response) {
    await requireUser(request);
    const image = await groupImage(read(positiveId,id),read(z.enum(['profile','background']),kind));
    response.setHeader('X-Content-Type-Options','nosniff');
    response.setHeader('Cache-Control','private, max-age=3600');
    return new StreamableFile(image.content,{ type:image.mime });
  }

  @Get(':id')
  async details(@Req() request: Request, @Param('id') id: string) {
    return viewGroup((await requireUser(request)).id, read(positiveId, id));
  }

  @Post(':id/membership')
  async membership(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const user = await requireUser(request);
    const { action } = read(z.object({ action: z.enum(['join', 'leave']) }), body);
    await changeMembership(user, read(positiveId, id), action);
    return { ok: true };
  }

  @Patch(':id/settings')
  async settings(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const { notifyPosts } = read(z.object({ notifyPosts:z.boolean() }),body);
    return updateGroupSettings((await requireUser(request)).id,read(positiveId,id),notifyPosts);
  }

  @Get(':id/preferences')
  async preferences(@Req() request: Request,@Param('id') id:string) {
    return getGroupPreferences((await requireUser(request)).id,read(positiveId,id));
  }

  @Patch(':id/preferences')
  async savePreferences(@Req() request: Request,@Param('id') id:string,@Body() body:unknown) {
    return saveGroupPreferences((await requireUser(request)).id,read(positiveId,id),read(personalPreferences,body));
  }

  @Post(':id/report')
  async report(@Req() request: Request,@Param('id') id:string,@Body() body:unknown) {
    const { reason } = read(z.object({ reason:field(500) }),body);
    return reportGroup((await requireUser(request)).id,read(positiveId,id),reason);
  }

  @Post(':id/invitations')
  async invitations(@Req() request: Request,@Param('id') id:string,@Body() body:unknown) {
    const user = await requireUser(request);
    const { members } = read(z.object({ members:z.array(field(128)).min(1).max(50)
      .transform((values) => [...new Set(values)]) }),body);
    return inviteConnections(user,read(positiveId,id),members);
  }

  @Post(':id/members/:member')
  async members(@Req() request: Request, @Param('id') id: string, @Param('member') member: string, @Body() body: unknown) {
    const user = await requireUser(request);
    const { action } = read(z.object({ action: z.enum(['invite', 'approve', 'decline', 'promote', 'demote', 'transfer', 'remove']) }), body);
    await reviewMember(user, read(positiveId, id), read(field(128), member), action);
    return { ok: true };
  }

  @Post(':id/posts')
  async post(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const user = await requireUser(request);
    const { topic, body: content } = read(z.object({ topic: field(140), body: field(3000) }), body);
    return startDiscussion(user.id, read(positiveId, id), topic, content);
  }

  @Post(':id/posts/:post')
  async moderate(@Req() request: Request, @Param('id') id: string, @Param('post') post: string, @Body() body: unknown) {
    const user = await requireUser(request);
    const { action } = read(z.object({ action: z.enum(['hide', 'restore']) }), body);
    await moderateDiscussion(user.id, read(positiveId, id), read(positiveId, post), action);
    return { ok: true };
  }
}
