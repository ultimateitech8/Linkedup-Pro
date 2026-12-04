import { BadRequestException, Body, Controller, Delete, Get, Header, Param, Patch, Post, Put, Query, Req, StreamableFile,
  UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { z } from 'zod';
import { MemberUploadGuard, positiveId, read, requireUser } from './access.js';
import { resumeDisposition, resumeMaxBytes, type ResumeUpload } from './resume.js';
import {
  caseStudyInput, compareServices, directoryInput, memberServicePage, offeringInput, providerDetail, providerInput,
  removeCaseStudy, saveOffering, saveProvider, serviceDirectory, serviceSearch, setServiceSaved, writeCaseStudy
} from './services.js';
import {
  briefProposalInput, closeProjectBrief, createProjectBrief, createQuoteGroup, createServiceRequest, decideService, decisionInput, listProjectBriefs,
  listServiceRequests, messageInput, messageService, newRequestInput, projectBriefDetail, projectBriefFilters, projectBriefInput,
  proposalChangeInput, quoteGroupDetail, quoteGroupInput, quoteInput, quoteService, requestProposalChanges, reviewInput, reviewService,
  serviceRequestDetail, serviceRequestFile, submitBriefProposal
} from './service-requests.js';

const requestAttachments = FilesInterceptor('attachments', 3, { limits: { files: 3, fileSize: resumeMaxBytes + 1, fields: 1, fieldSize: 64 * 1024 } });

function requestPayload(request: Request, body: unknown): unknown {
  if (!request.is('multipart/form-data')) return body;
  const encoded = read(z.object({ request: z.string() }), body).request;
  try { return JSON.parse(encoded); }
  catch { throw new BadRequestException('The request details could not be read.'); }
}

@Controller('api/services')
export class ServicesController {
  @Get('directory')
  async directory(@Req() request: Request, @Query() query: unknown) {
    return serviceDirectory((await requireUser(request)).id, read(directoryInput, query));
  }

  @Get('search')
  async search(@Req() request: Request, @Query('q') query: unknown) {
    const member = await requireUser(request);
    return serviceSearch(read(z.string().trim().max(120).default(''), query), member.id);
  }

  @Get('compare')
  async compare(@Req() request: Request, @Query('ids') ids: unknown) {
    const member = await requireUser(request);
    const selection = read(z.string().min(1).max(40), ids).split(',');
    return compareServices(member.id, [...new Set(read(z.array(positiveId).min(1).max(3), selection))]);
  }

  @Get('member/:member')
  async member(@Req() request: Request, @Param('member') member: string) {
    await requireUser(request);
    return { provider: await memberServicePage(read(z.string().min(1).max(128), member)) };
  }

  @Get('providers/:id')
  async provider(@Req() request: Request, @Param('id') id: string) {
    return providerDetail((await requireUser(request)).id, read(positiveId, id));
  }

  @Get('manage')
  async manage(@Req() request: Request) {
    return { provider: await providerDetail((await requireUser(request)).id) };
  }

  @Put('manage')
  async savePage(@Req() request: Request, @Body() body: unknown) {
    return saveProvider((await requireUser(request)).id, read(providerInput, body));
  }

  @Post('listings')
  async listing(@Req() request: Request, @Body() body: unknown) {
    return saveOffering((await requireUser(request)).id, read(offeringInput, body));
  }

  @Patch('listings/:id')
  async editListing(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    return saveOffering((await requireUser(request)).id, read(offeringInput, body), read(positiveId, id));
  }

  @Put('listings/:id/saved')
  async bookmark(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const member = await requireUser(request);
    return setServiceSaved(member.id, read(positiveId, id), read(z.object({ saved: z.boolean() }),body).saved);
  }

  @Post('portfolio')
  async addCaseStudy(@Req() request: Request, @Body() body: unknown) {
    return writeCaseStudy((await requireUser(request)).id,read(caseStudyInput,body));
  }

  @Patch('portfolio/:id')
  async editCaseStudy(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    return writeCaseStudy((await requireUser(request)).id,read(caseStudyInput,body),read(positiveId,id));
  }

  @Delete('portfolio/:id')
  async deleteCaseStudy(@Req() request: Request, @Param('id') id: string) {
    return removeCaseStudy((await requireUser(request)).id,read(positiveId,id));
  }

  @Get('briefs')
  async briefs(@Req() request: Request, @Query() query: unknown) {
    return listProjectBriefs((await requireUser(request)).id, read(projectBriefFilters, query));
  }

  @Post('briefs')
  async addBrief(@Req() request: Request, @Body() body: unknown) {
    return createProjectBrief((await requireUser(request)).id,read(projectBriefInput,body));
  }

  @Get('briefs/:id')
  async brief(@Req() request: Request, @Param('id') id: string) {
    return projectBriefDetail((await requireUser(request)).id,read(positiveId,id));
  }

  @Post('briefs/:id/close')
  async closeBrief(@Req() request: Request, @Param('id') id: string) {
    return closeProjectBrief(await requireUser(request),read(positiveId,id));
  }

  @Post('briefs/:id/proposals')
  async sendBriefProposal(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    return submitBriefProposal(await requireUser(request),read(positiveId,id),read(briefProposalInput,body));
  }

  @Get('requests')
  async requests(@Req() request: Request) {
    return listServiceRequests((await requireUser(request)).id);
  }

  @Get('requests/:id')
  async request(@Req() request: Request, @Param('id') id: string) {
    return serviceRequestDetail((await requireUser(request)).id, read(positiveId, id));
  }

  @Post('providers/:id/requests')
  @UseGuards(MemberUploadGuard)
  @UseInterceptors(requestAttachments)
  async openRequest(@Req() request: Request, @Param('id') id: string, @Body() body: unknown, @UploadedFiles() uploads?: ResumeUpload[]) {
    const user = await requireUser(request);
    return createServiceRequest(user, read(positiveId, id), read(newRequestInput, requestPayload(request,body)), uploads);
  }

  @Post('quote-groups')
  @UseGuards(MemberUploadGuard)
  @UseInterceptors(requestAttachments)
  async openGroup(@Req() request: Request, @Body() body: unknown, @UploadedFiles() uploads?: ResumeUpload[]) {
    const user = await requireUser(request);
    return createQuoteGroup(user,read(quoteGroupInput,requestPayload(request,body)),uploads);
  }

  @Get('quote-groups/:id')
  async group(@Req() request: Request, @Param('id') id: string) {
    return quoteGroupDetail((await requireUser(request)).id,read(positiveId,id));
  }

  @Get('requests/:id/attachments/:file')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async attachment(@Req() request: Request, @Param('id') id: string, @Param('file') fileId: string) {
    const file = await serviceRequestFile((await requireUser(request)).id, read(positiveId, id), read(positiveId, fileId));
    return new StreamableFile(file.content, { type: file.mime, disposition: resumeDisposition(file.filename, 'attachment') });
  }

  @Post('requests/:id/proposal')
  async quote(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    return quoteService(await requireUser(request), read(positiveId, id), read(quoteInput, body));
  }

  @Post('requests/:id/proposal-changes')
  async changes(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    return requestProposalChanges(await requireUser(request),read(positiveId,id),read(proposalChangeInput,body));
  }

  @Post('requests/:id/decision')
  async decide(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    return decideService(await requireUser(request), read(positiveId, id), read(decisionInput, body));
  }

  @Post('requests/:id/messages')
  async message(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    return messageService(await requireUser(request), read(positiveId, id), read(messageInput, body).body);
  }

  @Post('requests/:id/review')
  async review(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    return reviewService(await requireUser(request), read(positiveId, id), read(reviewInput, body));
  }
}
