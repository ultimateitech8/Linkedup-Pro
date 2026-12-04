import { BadRequestException, Body, ConflictException, Controller, Get, NotFoundException, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { positiveId, read, requireUser } from './access.js';
import { db } from './database.js';
import { createGroupThread } from './inbox.js';
import { acceptedPair, eligibleMember, memberId, mutualContacts, networkIntroductions, networkMemberships, networkPeople, networkSummary,
  networkUpdates, offsetField, peopleQuery } from './network.js';
import { notifyInbox, notifyMember } from './realtime.js';

const introduction = z.object({ target: memberId, introducer: memberId, note: z.string().trim().min(1).max(500) });
const response = z.enum(['accept','decline','withdraw']);

@Controller('api/network')
export class NetworkController {
  @Get('summary')
  async summary(@Req() request: Request) {
    return networkSummary((await requireUser(request)).id);
  }

  @Get('people')
  async people(@Req() request: Request, @Query() query: unknown) {
    return networkPeople((await requireUser(request)).id,read(peopleQuery,query));
  }

  @Get('memberships')
  async memberships(@Req() request: Request) {
    return networkMemberships((await requireUser(request)).id);
  }

  @Get('updates')
  async updates(@Req() request: Request, @Query('offset') offset: unknown) {
    return networkUpdates((await requireUser(request)).id,read(offsetField,offset));
  }

  @Patch('preferences')
  async preferences(@Req() request: Request, @Body() body: unknown) {
    const { id } = await requireUser(request);
    const { openToCollaborate } = read(z.object({ openToCollaborate: z.boolean() }),body);
    await db.query(`INSERT INTO profiles(user_id,open_to_collaborate) VALUES($1,$2)
      ON CONFLICT(user_id) DO UPDATE SET open_to_collaborate=EXCLUDED.open_to_collaborate`, [id,openToCollaborate]);
    return { ok: true };
  }

  @Post('suggestions/:id/hide')
  async hide(@Req() request: Request, @Param('id') id: string) {
    const { id: viewer } = await requireUser(request);
    const member = read(memberId,id);
    if (member === viewer) throw new BadRequestException('Choose another member.');
    await db.query(`INSERT INTO hidden_network_suggestions(viewer_id,member_id)
      SELECT $1,u.id FROM "user" u WHERE u.id=$2 AND ${eligibleMember('u')} ON CONFLICT DO NOTHING`, [viewer,member]);
    return { ok: true };
  }

  @Get('people/:id/mutual')
  async mutual(@Req() request: Request, @Param('id') id: string, @Query('offset') offset: unknown) {
    return mutualContacts((await requireUser(request)).id,read(memberId,id),read(offsetField,offset));
  }

  @Get('introductions')
  async introductions(@Req() request: Request, @Query('offset') offset: unknown) {
    return networkIntroductions((await requireUser(request)).id,read(offsetField,offset));
  }

  @Post('introductions')
  async requestIntroduction(@Req() request: Request, @Body() body: unknown) {
    const user = await requireUser(request);
    const { target, introducer, note } = read(introduction,body);
    if (new Set([user.id,target,introducer]).size !== 3) throw new BadRequestException('Choose a mutual connection.');
    const result = await db.query(`WITH requested AS (
      INSERT INTO network_introductions(requester_id,target_id,introducer_id,note)
      SELECT $1,target.id,peer.id,$4 FROM "user" target CROSS JOIN "user" peer
      WHERE target.id=$2 AND peer.id=$3 AND ${eligibleMember('target')} AND ${eligibleMember('peer')}
        AND ${acceptedPair('$1','peer.id')} AND ${acceptedPair('peer.id','target.id')}
        AND NOT ${acceptedPair('$1','target.id')}
      ON CONFLICT DO NOTHING RETURNING target_id,introducer_id
    ) INSERT INTO notifications(user_id,message,category,network_section)
      SELECT r.introducer_id,$5 || ' asked for an introduction to ' || target.name || '.','Network','introductions'
      FROM requested r JOIN "user" target ON target.id=r.target_id`, [user.id,target,introducer,note,user.name]);
    if (!result.rowCount) throw new ConflictException('This introduction is unavailable or already pending.');
    notifyMember(introducer);
    return { ok: true };
  }

  @Patch('introductions/:id')
  async respond(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const user = await requireUser(request);
    const requestId = read(positiveId,id);
    const { action } = read(z.object({ action: response }),body);
    const client = await db.connect();
    let threadId: number | undefined;
    let recipients: string[] = [];
    try {
      await client.query('BEGIN');
      const { rows: [intro] } = await client.query<{ requester: string; target: string; introducer: string; targetName: string }>(`
        SELECT i.requester_id AS requester,i.target_id AS target,i.introducer_id AS introducer,target.name AS "targetName"
        FROM network_introductions i JOIN "user" target ON target.id=i.target_id
        WHERE i.id=$1 AND i.status='pending' AND
          CASE WHEN $2='withdraw' THEN i.requester_id=$3 ELSE i.introducer_id=$3 END
        FOR UPDATE OF i`, [requestId,action,user.id]);
      if (!intro) throw new NotFoundException('This introduction is unavailable.');
      if (action === 'accept') {
        const available = await client.query(`SELECT id FROM "user" u WHERE u.id=ANY($1::text[]) AND ${eligibleMember('u')}`,
          [[intro.requester,intro.target]]);
        if (available.rowCount !== 2) throw new ConflictException('The members are unavailable for an introduction.');
        threadId = (await createGroupThread(user.id, `Introduction to ${intro.targetName}`.slice(0,80), [intro.requester,intro.target],client)).id;
        recipients = [intro.requester,intro.target];
        await client.query(`INSERT INTO notifications(user_id,message,category,inbox_thread_id)
          SELECT recipient,$2,'Messages',$3 FROM unnest($1::text[]) AS member(recipient)`,
        [recipients,`${user.name} started a group conversation for an introduction.`,threadId]);
      } else {
        const recipient = action === 'decline' ? intro.requester : intro.introducer;
        recipients = [recipient];
        await client.query(`INSERT INTO notifications(user_id,message,category,network_section) VALUES($1,$2,'Network','introductions')`,
          [recipient, `${user.name} ${action === 'decline' ? 'declined' : 'withdrew'} the introduction request.`]);
      }
      const status = action === 'accept' ? 'accepted' : action === 'decline' ? 'declined' : 'withdrawn';
      await client.query('UPDATE network_introductions SET status=$2,thread_id=$3 WHERE id=$1', [requestId,status,threadId ?? null]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    for (const recipient of recipients) {
      notifyMember(recipient);
      if (threadId) notifyInbox(recipient);
    }
    return { ok: true, threadId };
  }
}
