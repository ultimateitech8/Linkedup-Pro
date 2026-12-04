import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Req, Res, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { MemberUploadGuard, positiveId, read, requireUser } from './access.js';
import {
  deleteProfileEntry, endorseSkill, getProfileDetails, memberProfileActivity, profileEntry, profileExtras, profileImage, profileMediaKinds,
  recommendProfile, saveProfileEntry, setRecommendationVisibility, updateProfileExtras, updateProfileMedia
} from './profile-details.js';
import { coverMaxBytes, validateCover, type CoverUpload } from './publication-cover.js';
import { db } from './database.js';

const memberId = z.string().trim().min(1).max(128);
const mediaKind = z.enum(profileMediaKinds);

@Controller('api')
export class ProfileDetailsController {
  @Get('profiles/:id/details')
  async details(@Req() request: Request, @Param('id') id: string) {
    return getProfileDetails(read(memberId, id), (await requireUser(request)).id);
  }

  @Get('profiles/:id/activity')
  async activity(@Req() request: Request, @Param('id') id: string) {
    return memberProfileActivity((await requireUser(request)).id, read(memberId,id));
  }

  @Patch('profile/details')
  async extras(@Req() request: Request, @Body() body: unknown) {
    return updateProfileExtras((await requireUser(request)).id, read(profileExtras, body));
  }

  @Patch('profile/skills')
  async skills(@Req() request: Request, @Body() body: unknown) {
    const user = await requireUser(request);
    const { skills } = read(z.object({
      skills: z.array(z.string().trim().min(1).max(50)).max(20).transform((items) =>
        [...new Map(items.map((skill) => [skill.toLowerCase(), skill])).values()])
    }), body);
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      await client.query(`INSERT INTO profiles(user_id,skills) VALUES($1,$2)
        ON CONFLICT(user_id) DO UPDATE SET skills=EXCLUDED.skills`, [user.id,skills]);
      await client.query(`DELETE FROM profile_endorsements WHERE subject_id=$1 AND NOT EXISTS(
        SELECT 1 FROM unnest($2::text[]) item WHERE lower(item)=profile_endorsements.skill)`, [user.id,skills]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally { client.release(); }
    return { ok: true, skills };
  }

  @Post('profile/entries')
  async addEntry(@Req() request: Request, @Body() body: unknown) {
    return saveProfileEntry((await requireUser(request)).id, read(profileEntry, body));
  }

  @Patch('profile/entries/:id')
  async editEntry(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    return saveProfileEntry((await requireUser(request)).id, read(profileEntry, body), read(positiveId, id));
  }

  @Delete('profile/entries/:id')
  async removeEntry(@Req() request: Request, @Param('id') id: string) {
    return deleteProfileEntry((await requireUser(request)).id, read(positiveId, id));
  }

  @Get('profiles/:id/media/:kind')
  async image(@Req() request: Request, @Param('id') id: string, @Param('kind') kind: string, @Res({ passthrough: true }) response: Response) {
    await requireUser(request);
    const image = await profileImage(read(memberId, id), read(mediaKind, kind), false);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(image.content, { type: image.mime });
  }

  @Put('profile/media/:kind')
  @UseGuards(MemberUploadGuard)
  @UseInterceptors(FileInterceptor('image', { limits: { fileSize: coverMaxBytes + 1, files: 1, parts: 3 } }))
  async upload(@Req() request: Request, @Param('kind') kind: string, @UploadedFile() file?: CoverUpload) {
    const user = await requireUser(request);
    const image = read(z.custom<CoverUpload>((value) => Boolean(value && typeof value === 'object' && 'buffer' in value), 'Choose an image.'), file);
    return updateProfileMedia(user.id, read(mediaKind, kind), validateCover(image));
  }

  @Delete('profile/media/:kind')
  async removeImage(@Req() request: Request, @Param('kind') kind: string) {
    return updateProfileMedia((await requireUser(request)).id, read(mediaKind, kind));
  }

  @Put('profiles/:id/endorsements')
  async endorse(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const viewer = await requireUser(request);
    const { skill,active } = read(z.object({ skill: z.string().trim().min(1).max(50), active: z.boolean() }), body);
    return endorseSkill(viewer.id, read(memberId, id), skill, active);
  }

  @Put('profiles/:id/recommendation')
  async recommend(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const viewer = await requireUser(request);
    const { body: message } = read(z.object({ body: z.string().trim().min(1).max(1200) }), body);
    return recommendProfile(viewer.id, read(memberId, id), message);
  }

  @Patch('profile/recommendations/:author')
  async review(@Req() request: Request, @Param('author') author: string, @Body() body: unknown) {
    const viewer = await requireUser(request);
    const { visible } = read(z.object({ visible: z.boolean() }), body);
    return setRecommendationVisibility(viewer.id, read(memberId, author), visible);
  }
}
