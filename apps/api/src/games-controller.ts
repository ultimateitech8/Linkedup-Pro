import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { read, requireUser } from './access.js';
import { attemptLimit, gameIds } from './game-puzzles.js';
import { gameLeaderboard, submitGameAttempt, todaysGames, updateGameSharing } from './games.js';

const gameId = z.enum(gameIds);
const attempt = z.object({
  day: z.iso.date(),
  requestId: z.uuid(),
  expectedAttempts: z.number().int().min(0).max(attemptLimit - 1),
  guess: z.array(z.string().min(1).max(32)).min(4).max(6)
});

@Controller('api/games')
export class GamesController {
  @Get()
  async today(@Req() request: Request) {
    return todaysGames((await requireUser(request)).id);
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
