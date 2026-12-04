import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Query, Req, Res, StreamableFile, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { MemberUploadGuard, positiveId, read, requireUser } from './access.js';
import { appOrigin } from './database.js';
import {
  changeAttendance, createEvent, editEvent, eventCover, hostEvent, inviteToEvent,
  listEvents, moderateEventDiscussion, publishEventAnnouncement, removeEventProgramItem, saveEvent,
  setEventReminder, startEventDiscussion, submitEventFeedback, viewEvent, writeEventAgendaItem, writeEventSpeaker
} from './events.js';
import { coverMaxBytes, validateCover, type CoverUpload } from './publication-cover.js';

const field = (max: number) => z.string().trim().min(1).max(max);
const eventFields = z.object({
  title: field(100), description: field(3000), category: z.enum(['Meetup', 'Webinar', 'Conference']),
  format: z.enum(['online', 'in-person']), startsAt: z.iso.datetime({ offset: true }), endsAt: z.iso.datetime({ offset: true }),
  venue: field(220).optional(), meetingUrl: z.url({ protocol: /^https$/ }).max(2048).optional()
});
const speakerFields = z.object({ name: field(100), headline: z.string().trim().max(160).default(''), bio: z.string().trim().max(1000).default('') });
const agendaFields = z.object({
  title: field(140), description: z.string().trim().max(1000).default(''), speakerId: positiveId.optional(),
  startsAt: z.iso.datetime({ offset: true }), endsAt: z.iso.datetime({ offset: true })
});
const inviteFields = z.union([
  z.strictObject({ memberId: field(128) }), z.strictObject({ memberIds: z.array(field(128)).min(1).max(50) }),
  z.strictObject({ groupId: positiveId }), z.strictObject({ companyId: positiveId })
]);
type EventFiles = { coverImage?: CoverUpload[] };
const eventMedia = FileFieldsInterceptor([{ name: 'coverImage', maxCount: 1 }], {
  limits: { fileSize: coverMaxBytes + 1, fieldSize: 16_000, fields: 8, files: 1, parts: 10 }
});

function calendarText(value: string) {
  return value.replace(/\\/g, '\\\\').replace(/\r?\n|\r/g, '\\n').replace(/[,;]/g, '\\$&');
}

function calendarTime(value: Date) {
  return value.toISOString().replace(/[^0-9TZ]/g, '').replace(/\d{3}Z$/, 'Z');
}

function foldLine(line: string) {
  let output = '';
  let width = 0;
  for (const character of line) {
    const size = Buffer.byteLength(character);
    if (width + size > 75) {
      output += '\r\n ';
      width = 1;
    }
    output += character;
    width += size;
  }
  return output;
}

@Controller('api/events')
export class EventsController {
  @Get()
  async list(@Req() request: Request, @Query('view') view?: string) {
    return listEvents((await requireUser(request)).id, view === 'saved');
  }

  @Post()
  @UseGuards(MemberUploadGuard)
  @UseInterceptors(eventMedia)
  async create(@Req() request: Request, @Body() body: unknown, @UploadedFiles() files?: EventFiles) {
    return createEvent((await requireUser(request)).id, { ...read(eventFields, body), coverImage: validateCover(files?.coverImage?.[0]) });
  }

  @Get(':id/cover')
  async cover(@Req() request: Request, @Param('id') id: string, @Res({ passthrough: true }) response: Response) {
    await requireUser(request);
    const image = await eventCover(read(positiveId,id));
    response.setHeader('X-Content-Type-Options','nosniff');
    response.setHeader('Cache-Control','private, max-age=3600');
    return new StreamableFile(image.content,{ type:image.mime });
  }

  @Get(':id')
  async details(@Req() request: Request, @Param('id') id: string) {
    return viewEvent((await requireUser(request)).id, read(positiveId, id));
  }

  @Patch(':id')
  @UseGuards(MemberUploadGuard)
  @UseInterceptors(eventMedia)
  async edit(@Req() request: Request, @Param('id') id: string, @Body() body: unknown, @UploadedFiles() files?: EventFiles) {
    await editEvent((await requireUser(request)).id, read(positiveId, id),
      { ...read(eventFields, body), coverImage:validateCover(files?.coverImage?.[0]) });
    return { ok: true };
  }

  @Post(':id/registration')
  async registration(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const member = await requireUser(request);
    const { action } = read(z.object({ action: z.enum(['register', 'withdraw', 'decline', 'check-in']) }), body);
    await changeAttendance(member.id, read(positiveId, id), action);
    return { ok: true };
  }

  @Post(':id/invites')
  async invite(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const member = await requireUser(request);
    const audience = read(inviteFields, body);
    return { ok: true, ...await inviteToEvent(member, read(positiveId, id), 'memberId' in audience ? { memberIds: [audience.memberId] } : audience) };
  }

  @Post(':id/save')
  async bookmark(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const member = await requireUser(request);
    const { saved } = read(z.object({ saved: z.boolean() }), body);
    await saveEvent(member.id, read(positiveId, id), saved);
    return { ok: true };
  }

  @Post(':id/reminder')
  async reminder(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const member = await requireUser(request);
    const { minutes } = read(z.object({ minutes: z.literal([15, 60, 1440]).nullable() }), body);
    await setEventReminder(member.id, read(positiveId, id), minutes);
    return { ok: true };
  }

  @Post(':id/speakers')
  async addSpeaker(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    return writeEventSpeaker((await requireUser(request)).id, read(positiveId, id), read(speakerFields, body));
  }

  @Patch(':id/speakers/:item')
  async changeSpeaker(@Req() request: Request, @Param('id') id: string, @Param('item') item: string, @Body() body: unknown) {
    return writeEventSpeaker((await requireUser(request)).id, read(positiveId, id), read(speakerFields, body), read(positiveId, item));
  }

  @Delete(':id/speakers/:item')
  async deleteSpeaker(@Req() request: Request, @Param('id') id: string, @Param('item') item: string) {
    await removeEventProgramItem((await requireUser(request)).id, read(positiveId, id), read(positiveId, item), 'speaker');
    return { ok: true };
  }

  @Post(':id/agenda')
  async addAgendaItem(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    return writeEventAgendaItem((await requireUser(request)).id, read(positiveId, id), read(agendaFields, body));
  }

  @Patch(':id/agenda/:item')
  async changeAgendaItem(@Req() request: Request, @Param('id') id: string, @Param('item') item: string, @Body() body: unknown) {
    return writeEventAgendaItem((await requireUser(request)).id, read(positiveId, id), read(agendaFields, body), read(positiveId, item));
  }

  @Delete(':id/agenda/:item')
  async deleteAgendaItem(@Req() request: Request, @Param('id') id: string, @Param('item') item: string) {
    await removeEventProgramItem((await requireUser(request)).id, read(positiveId, id), read(positiveId, item), 'agenda');
    return { ok: true };
  }

  @Post(':id/announcements')
  async announce(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const { body: message } = read(z.object({ body: field(2000) }), body);
    await publishEventAnnouncement((await requireUser(request)).id, read(positiveId, id), message);
    return { ok: true };
  }

  @Post(':id/feedback')
  async feedback(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const { rating, comment } = read(z.object({ rating: z.number().int().min(1).max(5), comment: z.string().trim().max(1000).default('') }), body);
    await submitEventFeedback((await requireUser(request)).id, read(positiveId, id), rating, comment);
    return { ok: true };
  }

  @Post(':id/host')
  async host(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const member = await requireUser(request);
    const { action } = read(z.object({ action: z.enum(['cancel', 'start-live', 'end-live']) }), body);
    await hostEvent(member.id, read(positiveId, id), action);
    return { ok: true };
  }

  @Post(':id/posts')
  async post(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const member = await requireUser(request);
    const { topic, body: content } = read(z.object({ topic: field(140), body: field(3000) }), body);
    return startEventDiscussion(member.id, read(positiveId, id), topic, content);
  }

  @Post(':id/posts/:post')
  async moderate(@Req() request: Request, @Param('id') id: string, @Param('post') post: string, @Body() body: unknown) {
    const member = await requireUser(request);
    const { action } = read(z.object({ action: z.enum(['hide', 'restore']) }), body);
    await moderateEventDiscussion(member.id, read(positiveId, id), read(positiveId, post), action);
    return { ok: true };
  }

  @Get(':id/calendar')
  @Header('Content-Type', 'text/calendar; charset=utf-8')
  async calendar(@Req() request: Request, @Param('id') value: string, @Res({ passthrough: true }) response: Response) {
    const member = await requireUser(request);
    const id = read(positiveId, value);
    const { event } = await viewEvent(member.id, id);
    response.setHeader('Content-Disposition', `attachment; filename="linkedup-event-${id}.ics"`);
    const url = `${appOrigin}/events/${id}`;
    return [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Linkedup Pro//Events//EN', 'BEGIN:VEVENT',
      `UID:linkedup-event-${id}@${new URL(appOrigin).host}`, `DTSTAMP:${calendarTime(new Date())}`,
      `DTSTART:${calendarTime(event.startsAt)}`, `DTEND:${calendarTime(event.endsAt)}`,
      `SUMMARY:${calendarText(event.title)}`, `DESCRIPTION:${calendarText(event.description)}`,
      `LOCATION:${calendarText(event.venue || 'Online')}`, `URL:${url}`,
      `STATUS:${event.cancelled ? 'CANCELLED' : 'CONFIRMED'}`, 'END:VEVENT', 'END:VCALENDAR', ''
    ].map(foldLine).join('\r\n');
  }
}
