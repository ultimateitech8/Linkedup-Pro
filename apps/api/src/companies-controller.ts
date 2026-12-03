import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, PayloadTooLargeException, Post, Query, Req, Res, StreamableFile, UploadedFile, UploadedFiles,
  UseGuards, UseInterceptors } from '@nestjs/common';
import { FileFieldsInterceptor, FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { MemberUploadGuard, positiveId, read, requireUser } from './access.js';
import {
  addCompanyUpdate, changeCompanyMembership, companyImage, createCompany, decideCompanyMembership, editCompany,
  companyDirectory, editCompanyPermissions, listCompanies, moderateCompanyUpdate, removeCompanyPage, saveCompanyPage, setFollow, viewCompany
} from './companies.js';
import { coverMaxBytes, validateCover, type CoverUpload } from './publication-cover.js';
import { companyInterestedMembers, companyMessages, companyPhoto, companyProjectQueue, companyThreads, editCompanyLife,
  pinCompanyUpdate, removeCompanyPhoto, reviewCompanyProject, sendCompanyMessage, setCompanyInterest, submitCompanyProject, uploadCompanyPhoto } from './company-workspace.js';
import { companyClaimStatus, confirmCompanyClaim, startCompanyClaim } from './company-ownership.js';

const text = (max: number) => z.string().trim().min(1).max(max);
const optional = (max: number) => z.string().trim().max(max).default('');
const url = z.union([z.literal(''), z.url({ protocol: /^https?$/ }).max(2048).refine((value) => {
  const parsed = new URL(value);
  return !parsed.username && !parsed.password;
}, 'Use a public web address.')]).default('');
const companyFields = z.object({
  name: text(100), description: text(2400), industry: text(80), size: text(40), headquarters: text(120),
  locations: optional(900).transform((value) => value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean))
    .pipe(z.array(z.string().max(120)).max(12)),
  workplace: z.enum(['On-site','Hybrid','Remote','Varies by role']), website: url, culture: optional(3000),
  ctaLabel: optional(40), ctaUrl: url,
  tagline: z.string().trim().max(120).optional(),
  logoAlt: optional(240), bannerAlt: optional(240),
  publiclyListed: z.union([z.boolean(), z.enum(['true', 'false']).transform((value) => value === 'true')]).optional(),
  logoAction: z.enum(['keep','remove']).default('keep'), bannerAction: z.enum(['keep','remove']).default('keep')
}).refine((fields) => Boolean(fields.ctaLabel) === Boolean(fields.ctaUrl), 'Provide both a button label and a link, or leave both blank.');
const pageFields = z.object({ kind: z.enum(['Product','Showcase']), title: text(100), description: text(2000), url });
const topics = z.enum(['Careers','Business']);
const messageFields = z.object({ body: text(2000) });
const directoryFields = z.object({ q: optional(120), industry: optional(80), location: optional(120), size: optional(40),
  verified: z.literal('yes').optional().transform(Boolean), hiring: z.literal('yes').optional().transform(Boolean),
  view: z.enum(['discover','following','managed']).default('discover'), offset: z.coerce.number().int().min(0).max(100_000).default(0) });
type BrandFiles = { logo?: CoverUpload[]; banner?: CoverUpload[] };
const branding = FileFieldsInterceptor([{ name: 'logo', maxCount: 1 }, { name: 'banner', maxCount: 1 }], {
  limits: { fileSize: coverMaxBytes + 1, fieldSize: 12_000, fields: 18, parts: 21, files: 2 }
});

function companyInput(body: unknown, files?: BrandFiles) {
  const fields = read(companyFields, body);
  if (files?.logo?.[0] && files.logo[0].buffer.length > 2 * 1024 * 1024) throw new PayloadTooLargeException('Choose a logo up to 2 MB.');
  const logo = validateCover(files?.logo?.[0]);
  const banner = validateCover(files?.banner?.[0]);
  return { ...fields, logo: { file: logo, alt: fields.logoAlt, remove: fields.logoAction === 'remove' && !logo },
    banner: { file: banner, alt: fields.bannerAlt, remove: fields.bannerAction === 'remove' && !banner } };
}

@Controller('api/companies')
export class CompaniesController {
  @Get()
  async list(@Req() request: Request) {
    return listCompanies((await requireUser(request)).id);
  }

  @Get('directory')
  async directory(@Req() request: Request, @Query() query: unknown) {
    return companyDirectory((await requireUser(request)).id,read(directoryFields,query));
  }

  @Get(':id/ownership-claim')
  async ownershipClaim(@Req() request: Request, @Param('id') id: string) {
    return companyClaimStatus(read(positiveId,id),(await requireUser(request)).id);
  }

  @Post(':id/ownership-claim')
  async startClaim(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const member = await requireUser(request);
    const { website: officialWebsite, explanation } = read(z.object({ website: url, explanation: z.string().trim().min(10).max(1500) }),body);
    return startCompanyClaim(read(positiveId,id),member.id,officialWebsite,explanation);
  }

  @Post(':id/ownership-claim/confirm')
  async confirmClaim(@Req() request: Request, @Param('id') id: string) {
    return confirmCompanyClaim(read(positiveId,id),(await requireUser(request)).id);
  }

  @Patch(':id/life')
  async life(@Req() request: Request,@Param('id') id: string,@Body() body: unknown) {
    const member = await requireUser(request);
    const { benefits, workPolicy, hiringProcess, employeeStories } = read(z.object({ benefits: optional(2000), workPolicy: optional(2000),
      hiringProcess: optional(2000), employeeStories: optional(2400) }),body);
    await editCompanyLife(read(positiveId,id),member.id,[benefits,workPolicy,hiringProcess,employeeStories]);
    return { ok:true };
  }

  @Post(':id/life/photos')
  @UseGuards(MemberUploadGuard)
  @UseInterceptors(FileInterceptor('photo',{ limits:{ fileSize:coverMaxBytes+1, fields:1, files:1, parts:2 } }))
  async uploadPhoto(@Req() request: Request,@Param('id') id: string,@Body('alt') alt: unknown,@UploadedFile() file?: CoverUpload) {
    const member = await requireUser(request);
    const photo = validateCover(file);
    if (!photo) throw new BadRequestException('Choose a photo.');
    await uploadCompanyPhoto(read(positiveId,id),member.id,photo,read(text(240),alt));
    return { ok:true };
  }

  @Get(':id/life/photos/:photo')
  async photo(@Req() request: Request,@Param('id') id: string,@Param('photo') photo: string,@Res({ passthrough:true }) response: Response) {
    await requireUser(request);
    const image = await companyPhoto(read(positiveId,id),read(positiveId,photo));
    response.setHeader('X-Content-Type-Options','nosniff');
    return new StreamableFile(image.content,{ type:image.mime });
  }

  @Delete(':id/life/photos/:photo')
  async deletePhoto(@Req() request: Request,@Param('id') id: string,@Param('photo') photo: string) {
    await removeCompanyPhoto(read(positiveId,id),read(positiveId,photo),(await requireUser(request)).id);
    return { ok:true };
  }

  @Patch(':id/pinned-update')
  async pin(@Req() request: Request,@Param('id') id: string,@Body() body: unknown) {
    const member = await requireUser(request);
    const { post } = read(z.object({ post:positiveId.nullable() }),body);
    await pinCompanyUpdate(read(positiveId,id),member.id,post);
    return { ok:true };
  }

  @Patch(':id/permissions/:member')
  async permissions(@Req() request: Request,@Param('id') id: string,@Param('member') target: string,@Body() body: unknown) {
    const member = await requireUser(request);
    const { permissions } = read(z.object({ permissions:z.array(z.enum(['content','hiring','analytics'])).max(3) }),body);
    return editCompanyPermissions(member.id,read(positiveId,id),read(text(128),target),[...new Set(permissions)]);
  }

  @Post(':id/interest')
  async interest(@Req() request: Request,@Param('id') id: string,@Body() body: unknown) {
    const member = await requireUser(request);
    const { active } = read(z.object({ active:z.boolean() }),body);
    await setCompanyInterest(read(positiveId,id),member.id,active);
    return { ok:true };
  }

  @Get(':id/interest')
  async interested(@Req() request: Request,@Param('id') id: string) {
    return companyInterestedMembers(read(positiveId,id),(await requireUser(request)).id);
  }

  @Get(':id/team-projects')
  async projectQueue(@Req() request: Request,@Param('id') id: string) {
    return companyProjectQueue(read(positiveId,id),(await requireUser(request)).id);
  }

  @Post(':id/team-projects')
  async submitProject(@Req() request: Request,@Param('id') id: string,@Body() body: unknown) {
    const member = await requireUser(request);
    const { project } = read(z.object({ project:positiveId }),body);
    await submitCompanyProject(read(positiveId,id),project,member.id);
    return { ok:true };
  }

  @Patch(':id/team-projects/:project')
  async reviewProject(@Req() request: Request,@Param('id') id: string,@Param('project') project: string,@Body() body: unknown) {
    const member = await requireUser(request);
    const { approve, job } = read(z.object({ approve:z.boolean(), job:positiveId.nullable().optional() }),body);
    await reviewCompanyProject(read(positiveId,id),read(positiveId,project),member.id,approve,job ?? null);
    return { ok:true };
  }

  @Get(':id/inbox')
  async inbox(@Req() request: Request,@Param('id') id: string,@Query('scope') scope: unknown) {
    return companyThreads(read(positiveId,id),(await requireUser(request)).id,
      read(z.enum(['personal','company']).optional(),scope));
  }

  @Get(':id/inbox/:thread')
  async thread(@Req() request: Request,@Param('id') id: string,@Param('thread') thread: string) {
    return companyMessages(read(positiveId,id),(await requireUser(request)).id,read(positiveId,thread));
  }

  @Post(':id/inbox')
  async startThread(@Req() request: Request,@Param('id') id: string,@Body() body: unknown) {
    const member = await requireUser(request);
    const { topic, body: message } = read(messageFields.extend({ topic:topics }),body);
    return sendCompanyMessage(read(positiveId,id),member.id,topic,null,message);
  }

  @Post(':id/inbox/:thread')
  async reply(@Req() request: Request,@Param('id') id: string,@Param('thread') thread: string,@Body() body: unknown) {
    const member = await requireUser(request);
    return sendCompanyMessage(read(positiveId,id),member.id,null,read(positiveId,thread),read(messageFields,body).body);
  }

  @Post()
  @UseGuards(MemberUploadGuard)
  @UseInterceptors(branding)
  async create(@Req() request: Request, @Body() body: unknown, @UploadedFiles() files?: BrandFiles) {
    return createCompany((await requireUser(request)).id, companyInput(body, files));
  }

  @Get(':id')
  async details(@Req() request: Request, @Param('id') id: string) {
    return viewCompany((await requireUser(request)).id, read(positiveId, id));
  }

  @Patch(':id')
  @UseGuards(MemberUploadGuard)
  @UseInterceptors(branding)
  async edit(@Req() request: Request, @Param('id') id: string, @Body() body: unknown, @UploadedFiles() files?: BrandFiles) {
    return editCompany((await requireUser(request)).id, read(positiveId, id), companyInput(body, files));
  }

  @Get(':id/media/:kind')
  async media(@Req() request: Request, @Param('id') id: string, @Param('kind') kind: string, @Res({ passthrough: true }) response: Response) {
    await requireUser(request);
    const file = await companyImage(read(positiveId, id), read(z.enum(['logo','banner']), kind));
    response.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(file.content, { type: file.mime });
  }

  @Post(':id/follow')
  async follow(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const user = await requireUser(request);
    const { active } = read(z.object({ active: z.boolean() }), body);
    await setFollow(user.id, read(positiveId, id), active);
    return { ok: true };
  }

  @Post(':id/membership')
  async membership(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const user = await requireUser(request);
    const { join } = read(z.object({ join: z.boolean() }), body);
    await changeCompanyMembership(user, read(positiveId, id), join);
    return { ok: true };
  }

  @Post(':id/members/:member')
  async review(@Req() request: Request, @Param('id') id: string, @Param('member') member: string, @Body() body: unknown) {
    const user = await requireUser(request);
    const { action } = read(z.object({ action: z.enum(['approve','decline','promote','demote','transfer','remove']) }), body);
    await decideCompanyMembership(user.id, read(positiveId, id), read(text(128), member), action);
    return { ok: true };
  }

  @Post(':id/updates')
  async update(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const user = await requireUser(request);
    const fields = read(z.object({ body: text(3000), notifyEmployees: z.boolean().default(false), jobId: positiveId.optional() }), body);
    await addCompanyUpdate(user.id, read(positiveId, id), fields.body, fields.notifyEmployees, fields.jobId);
    return { ok: true };
  }

  @Post(':id/updates/:post')
  async moderate(@Req() request: Request, @Param('id') id: string, @Param('post') post: string, @Body() body: unknown) {
    const user = await requireUser(request);
    const { hide } = read(z.object({ hide: z.boolean() }), body);
    await moderateCompanyUpdate(user.id, read(positiveId, id), read(positiveId, post), hide);
    return { ok: true };
  }

  @Post(':id/pages')
  async createPage(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const user = await requireUser(request);
    return saveCompanyPage(user.id, read(positiveId, id), read(pageFields, body));
  }

  @Patch(':id/pages/:page')
  async updatePage(@Req() request: Request, @Param('id') id: string, @Param('page') page: string, @Body() body: unknown) {
    const user = await requireUser(request);
    return saveCompanyPage(user.id, read(positiveId, id), read(pageFields, body), read(positiveId, page));
  }

  @Delete(':id/pages/:page')
  async deletePage(@Req() request: Request, @Param('id') id: string, @Param('page') page: string) {
    const user = await requireUser(request);
    await removeCompanyPage(user.id, read(positiveId, id), read(positiveId, page));
    return { ok: true };
  }
}
