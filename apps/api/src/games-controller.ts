import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { positiveId, read, requireUser } from './access.js';
import { attemptLimit, gameIds } from './game-puzzles.js';
import { gameLeaderboard, rotateCircuit, submitGameAttempt, todaysGames, updateGameSharing } from './games.js';
import { inviteSplitPartner, playSplitMatch, readSplitMatch, splitAttemptLimit, splitMatches, splitPartners } from './split-clues.js';

const gameId = z.enum(gameIds);
const attempt = z.object({
  day: z.iso.date(),
  requestId: z.uuid(),
  expectedAttempts: z.number().int().min(0).max(attemptLimit - 1),
  guess: z.array(z.string().min(1).max(32)).min(2).max(6)
});
const splitTurn = z.discriminatedUnion('action', [
  z.object({ action: z.enum(['accept','decline','cancel']) }),
  z.object({ action: z.literal('hint'), hintId: z.string().regex(/^clue-[1-5]$/) }),
  z.object({ action: z.literal('guess'), tiles: z.array(z.string().regex(/^[1-3][1-3]$/)).length(3),
    expectedAttempts: z.number().int().min(0).max(splitAttemptLimit-1) })
]);

@Controller('api/games')
export class GamesController {
  @Get()
  async today(@Req() request: Request) {
    return todaysGames((await requireUser(request)).id);
  }

  @Post('circuit-shift/rotate')
  async rotate(@Req() request: Request, @Body() body: unknown) {
    const user = await requireUser(request);
    const { day, index, expectedMoves } = read(z.object({ day: z.iso.date(), index: z.number().int().min(0).max(63),
      expectedMoves: z.number().int().min(0).max(2147483646) }),body);
    return rotateCircuit(user.id,day,index,expectedMoves);
  }

  @Get('split-clues')
  async split(@Req() request: Request) {
    return splitMatches((await requireUser(request)).id);
  }

  @Get('split-clues/players')
  async players(@Req() request: Request, @Query('q') q: unknown) {
    const user = await requireUser(request);
    return splitPartners(user.id,read(z.string().trim().max(100).default(''),q));
  }

  @Post('split-clues')
  async invite(@Req() request: Request, @Body() body: unknown) {
    const user = await requireUser(request);
    const { partnerId } = read(z.object({ partnerId: z.string().trim().min(1).max(128) }),body);
    return inviteSplitPartner(user.id,partnerId);
  }

  @Get('split-clues/:id')
  async match(@Req() request: Request, @Param('id') id: string) {
    return readSplitMatch((await requireUser(request)).id,read(positiveId,id));
  }

  @Patch('split-clues/:id')
  async play(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    return playSplitMatch((await requireUser(request)).id,read(positiveId,id),read(splitTurn,body));
  }

  @Post(':game/attempts')
  async guess(@Req() request: Request, @Param('game') game: string, @Body() body: unknown) {
    const user = await requireUser(request);
    return submitGameAttempt(user.id, read(gameId, game), read(attempt, body));
  }

  @Get(':game/leaderboard')
  async leaderboard(@Req() request: Request, @Param('game') game: string, @Query('day') day: unknown) {
    const user = await requireUser(request);
    return gameLeaderboard(user.id, read(gameId, game), read(z.iso.date(), day));
  }

  @Patch('sharing')
  async sharing(@Req() request: Request, @Body() body: unknown) {
    const user = await requireUser(request);
    return updateGameSharing(user.id, read(z.object({ shareScores: z.boolean() }), body).shareScores);
  }
}
