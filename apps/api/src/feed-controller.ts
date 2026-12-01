import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Query, Req, Res,
  StreamableFile, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { MemberUploadGuard, positiveId, read, requireUser } from './access.js';
import { respondToCollaboration, searchCollaborators } from './collaborations.js';
import {
  cancelScheduledPost, createFeedPost, editFeedText, editPostText, feedAttachment, feedPostInput, listScheduledPosts,
  scheduleUpdate, updateScheduledPost, voteInPoll
} from './feed-publishing.js';
import { getFeedPost, listPostReactions, searchFeed } from './posts.js';
import { resumeDisposition, resumeMaxBytes, type ResumeUpload } from './resume.js';

const files = FilesInterceptor('attachments', 5, { limits: { fileSize: resumeMaxBytes + 1, files: 5, parts: 7, fields: 1, fieldSize: 28_000 } });
const search = z.object({ q: z.string().trim().min(1).max(120), offset: z.coerce.number().int().min(0).max(100_000).default(0) });
const collaboratorSearch = z.object({ type: z.enum(['people','companies']).default('people'), q: z.string().trim().max(120).default('') });

@Controller('api')
export class FeedController {
  @Post('posts')
  @UseGuards(MemberUploadGuard)
  @UseInterceptors(files)
  async post(@Req() request: Request, @Body() body: unknown, @UploadedFiles() attachments: ResumeUpload[] = []) {
    const user = await requireUser(request);
    let input = body;
    if (request.is('multipart/form-data')) {
      const { post: json } = read(z.object({ post: z.string() }), body);
      try { input = JSON.parse(json); }
      catch { throw new BadRequestException('Check the post details and try again.'); }
    }
    return createFeedPost(user.id, read(feedPostInput, input ?? {}), attachments);
  }

  @Get('posts/:id')
  async postDetails(@Req() request: Request, @Param('id') id: string) {
    const result = await getFeedPost((await requireUser(request)).id, read(positiveId, id));
    if (!result) throw new NotFoundException('This post is unavailable.');
    return result;
  }

  @Get('posts/:id/reactions')
  async postReactions(@Req() request: Request, @Param('id') id: string) {
    const result = await listPostReactions((await requireUser(request)).id,read(positiveId,id));
    if (!result) throw new NotFoundException('This post is unavailable.');
    return result;
  }

  @Patch('posts/:id')
  async edit(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    return editPostText((await requireUser(request)).id, read(positiveId, id), read(editFeedText, body));
  }

  @Get('posts/:id/attachments/:attachment')
  async download(@Req() request: Request, @Param('id') id: string, @Param('attachment') attachment: string,
      @Res({ passthrough: true }) response: Response) {
    const file = await feedAttachment((await requireUser(request)).id, read(positiveId, id), read(positiveId, attachment));
    response.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(file.content, { type: file.mime,
      disposition: file.mime === 'application/pdf' ? resumeDisposition(file.filename, 'document.pdf') : undefined });
  }

  @Post('feed/posts/:id/vote')
  async vote(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const user = await requireUser(request);
    const { choice } = read(z.object({ choice: z.number().int().min(0).max(3) }), body);
    return voteInPoll(user.id, read(positiveId, id), choice);
  }

  @Get('feed/search')
  async search(@Req() request: Request, @Query() terms: unknown) {
    const user = await requireUser(request);
    const { q, offset } = read(search, terms);
    return searchFeed(user.id, q, offset);
  }

  @Get('feed/collaborators')
  async collaborators(@Req() request: Request, @Query() terms: unknown) {
    const user = await requireUser(request);
    const { type, q } = read(collaboratorSearch,terms);
    return searchCollaborators(user.id,type,q);
  }

  @Post('collaborations/:id')
  async collaboration(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const user = await requireUser(request);
    const { action } = read(z.object({ action: z.enum(['accept','decline','remove']) }),body);
    return respondToCollaboration(user.id,read(positiveId,id),action);
  }

  @Get('feed/scheduled')
  async scheduled(@Req() request: Request) {
    return listScheduledPosts((await requireUser(request)).id);
  }

  @Patch('feed/scheduled/:id')
  async reschedule(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const user = await requireUser(request);
    return updateScheduledPost(user.id, read(positiveId,id), read(scheduleUpdate,body).publishAt);
  }

  @Delete('feed/scheduled/:id')
  async cancel(@Req() request: Request, @Param('id') id: string) {
    return cancelScheduledPost((await requireUser(request)).id, read(positiveId,id));
  }
}
