import {
  BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Query, Req, Res, StreamableFile,
  UploadedFile, UseGuards, UseInterceptors
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { MemberUploadGuard, positiveId, read, requireUser } from './access.js';
import {
  adCampaignImage, adCampaignLeads, adCampaignReport, adSourceJobs, adSourcePosts, advertisingWorkspace,
  campaignAction, campaignInput, changeAdCampaign, deleteAdDraft, saveAdCampaign
} from './advertising.js';
import { claimFeedAd, clickFeedAd, deliveredAdImage, submitAdLead } from './ad-delivery.js';
import { coverMaxBytes, validateCover, type Cover, type CoverUpload } from './publication-cover.js';
import { db } from './database.js';
import { reportFields, reportToPlatform } from './platform-admin.js';
import { startAdCheckout } from './ad-billing.js';

const creativeUpload = FileInterceptor('image', { limits: { fileSize: coverMaxBytes + 1, fieldSize: 24000, fields: 1, files: 1, parts: 3 } });
const uuid = z.uuid();
const leadConsent = z.object({ consent: z.literal(true), message: z.string().trim().max(500).default('') });

function parseCampaign(payload: unknown) {
  if (typeof payload !== 'string') throw new BadRequestException('Campaign details are required.');
  let parsed: unknown;
  try { parsed = JSON.parse(payload); }
  catch { throw new BadRequestException('The campaign details could not be read.'); }
  return read(campaignInput, parsed);
}

function creativeFile(file: Cover, response: Response) {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  return new StreamableFile(file.content, { type: file.mime });
}

@Controller('api/advertising')
export class AdvertisingController {
  @Get('workspace')
  async workspace(@Req() request: Request) {
    return advertisingWorkspace((await requireUser(request)).id);
  }

  @Get('companies/:id/posts')
  async posts(@Req() request: Request, @Param('id') id: string) {
    return adSourcePosts((await requireUser(request)).id, read(positiveId, id));
  }

  @Get('companies/:id/jobs')
  async jobs(@Req() request: Request, @Param('id') id: string) {
    return adSourceJobs((await requireUser(request)).id,read(positiveId,id));
  }

  @Post('campaigns')
  @UseGuards(MemberUploadGuard)
  @UseInterceptors(creativeUpload)
  async create(@Req() request: Request, @Body('payload') payload: unknown, @UploadedFile() file?: CoverUpload) {
    return saveAdCampaign((await requireUser(request)).id, parseCampaign(payload), validateCover(file));
  }

  @Patch('campaigns/:id')
  @UseGuards(MemberUploadGuard)
  @UseInterceptors(creativeUpload)
  async edit(@Req() request: Request, @Param('id') id: string, @Body('payload') payload: unknown, @UploadedFile() file?: CoverUpload) {
    return saveAdCampaign((await requireUser(request)).id, parseCampaign(payload), validateCover(file), read(positiveId, id));
  }

  @Get('campaigns/:id')
  async report(@Req() request: Request, @Param('id') id: string) {
    return adCampaignReport((await requireUser(request)).id, read(positiveId, id));
  }

  @Get('campaigns/:id/leads')
  async leads(@Req() request: Request, @Param('id') id: string, @Query('offset') offset: unknown) {
    return adCampaignLeads((await requireUser(request)).id, read(positiveId, id), read(z.coerce.number().int().min(0).max(1000000).default(0), offset));
  }

  @Get('campaigns/:id/image')
  async image(@Req() request: Request, @Param('id') id: string, @Res({ passthrough: true }) response: Response) {
    return creativeFile(await adCampaignImage((await requireUser(request)).id, read(positiveId, id)), response);
  }

  @Post('campaigns/:id/state')
  async state(@Req() request: Request, @Param('id') id: string, @Body('action') action: unknown) {
    return changeAdCampaign((await requireUser(request)).id, read(positiveId, id), read(campaignAction, action));
  }

  @Post('campaigns/:id/checkout')
  async checkout(@Req() request: Request, @Param('id') id: string) {
    return startAdCheckout((await requireUser(request)).id,read(positiveId,id));
  }

  @Delete('campaigns/:id')
  async discard(@Req() request: Request, @Param('id') id: string) {
    return deleteAdDraft((await requireUser(request)).id, read(positiveId, id));
  }

  @Post('feed/claim')
  async claim(@Req() request: Request) {
    return claimFeedAd((await requireUser(request)).id);
  }

  @Post('deliveries/:id/report')
  async reportDelivery(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const member = await requireUser(request);
    const { rows: [delivery] } = await db.query<{ target: string }>(
      'SELECT campaign_id::text AS target FROM ad_deliveries WHERE id=$1 AND viewer_id=$2', [read(uuid,id),member.id]);
    if (!delivery) throw new NotFoundException('This sponsored placement is unavailable.');
    return reportToPlatform(member.id,'campaign',delivery.target,read(reportFields,body));
  }

  @Get('deliveries/:id/image')
  async deliveryImage(@Req() request: Request, @Param('id') id: string, @Res({ passthrough: true }) response: Response) {
    return creativeFile(await deliveredAdImage((await requireUser(request)).id, read(uuid, id)), response);
  }

  @Post('deliveries/:id/click')
  async click(@Req() request: Request, @Param('id') id: string) {
    return clickFeedAd((await requireUser(request)).id, read(uuid, id));
  }

  @Post('deliveries/:id/lead')
  async lead(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const user = await requireUser(request);
    return submitAdLead(user, read(uuid, id), read(leadConsent, body).message);
  }
}
