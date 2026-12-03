import { BadRequestException, ConflictException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { db, emailEnabled } from './database.js';
import { attemptLimit, createPuzzle, gameIds, judgeGuess, type Feedback, type FinishedPuzzle, type GameId } from './game-puzzles.js';
import { circuitPower, rotateTile } from './game-circuit.js';

type RoundResult = { attempts: number; status: 'playing' | 'solved' | 'failed'; score: number };
type GameAttempt = { number: number; guess: string[]; feedback: Feedback };
type StoredRound = RoundResult & { game: GameId; guesses: GameAttempt[]; moves: number; circuit_board: number[] | null };
type Stats = { game: GameId; finished: number; wins: number; averageScore: number; averageMoves: number; streak: number; bestStreak: number };
type History = RoundResult & { day: string; game: GameId; moves: number };
type AttemptInput = { day: string; requestId: string; expectedAttempts: number; guess: string[] };
type Reader = Pick<PoolClient, 'query'>;

const defaults: RoundResult = { attempts: 0, status: 'playing', score: 0 };

export function utcGameDay(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

function dayChanged(): never {
  throw new ConflictException({ statusCode: 409, code: 'GAME_DAY_CHANGED', message: 'A new daily puzzle is available. Load today’s game to continue.' });
}

async function dailyPuzzle(day: string, game: GameId) {
  const lookup = 'SELECT puzzle,solution,reveal FROM daily_game_puzzles WHERE day=$1 AND game=$2';
  const { rows: [saved] } = await db.query<FinishedPuzzle>(lookup, [day, game]);
  if (saved) return saved;
  const daily = createPuzzle(day, game);
  const { rowCount } = await db.query(`INSERT INTO daily_game_puzzles(day,game,puzzle,solution,reveal)
    VALUES ($1,$2,$3,$4,$5) ON CONFLICT (day,game) DO NOTHING`, [day, game, JSON.stringify(daily.puzzle), daily.solution, daily.reveal ?? null]);
  if (rowCount) return daily;
  return (await db.query<FinishedPuzzle>(lookup, [day, game])).rows[0];
}

function readRounds(reader: Reader, memberId: string, day: string) {
  return reader.query<StoredRound>(`SELECT r.game,r.attempts,r.status,r.score,r.moves,r.circuit_board,
    COALESCE(json_agg(json_build_object('number',a.number,'guess',a.guess,'feedback',a.feedback)
      ORDER BY a.number) FILTER(WHERE a.number IS NOT NULL),'[]') AS guesses
    FROM daily_game_rounds r LEFT JOIN daily_game_attempts a ON (a.user_id,a.day,a.game)=(r.user_id,r.day,r.game)
    WHERE r.user_id=$1 AND r.day=$2 GROUP BY r.user_id,r.day,r.game`, [memberId, day]);
}

function roundView(result: StoredRound | undefined, daily: FinishedPuzzle) {
  const { attempts, status, score } = result ?? defaults;
  const guesses = result?.guesses ?? [];
  if (daily.puzzle.game === 'circuit-shift') {
    const tiles = result?.circuit_board ?? daily.puzzle.tiles;
    return { attempts, status, score, guesses, circuit: { tiles, moves: result?.moves ?? 0, powered: circuitPower(daily.puzzle,tiles).powered } };
  }
  return { attempts, status, score, guesses, ...(status === 'playing' ? {} : { solution: daily.solution, reveal: daily.reveal ?? undefined }) };
}

function readStats(memberId: string, day: string) {
  return db.query<Stats>(`
    WITH results AS MATERIALIZED (
      SELECT game,day,status,score,moves FROM daily_game_rounds WHERE user_id=$1 AND day<=$2::date AND status<>'playing'
    ), solved AS (
      SELECT game,day,day-(row_number() OVER(PARTITION BY game ORDER BY day))::int AS consecutive
      FROM results WHERE status='solved'
    ), streaks AS (
      SELECT game,max(day) AS last_day,count(*)::int AS length FROM solved GROUP BY game,consecutive
    )
    SELECT r.game,count(*)::int AS finished,count(*) FILTER(WHERE status='solved')::int AS wins,
      round(avg(score))::int AS "averageScore",round(avg(moves))::int AS "averageMoves",
      COALESCE((SELECT max(length) FROM streaks s WHERE s.game=r.game AND s.last_day>=$2::date-1),0) AS streak,
      COALESCE((SELECT max(length) FROM streaks s WHERE s.game=r.game),0) AS "bestStreak"
    FROM results r GROUP BY r.game
  `, [memberId, day]);
}

function readHistory(memberId: string, day: string) {
  return db.query<History>(`SELECT game,day::text,status,score,attempts,moves FROM (
    SELECT game,day,status,score,attempts,moves,row_number() OVER(PARTITION BY game ORDER BY day DESC) AS position
    FROM daily_game_rounds WHERE user_id=$1 AND day<=$2::date AND status<>'playing'
  ) recent WHERE position<=7 ORDER BY day DESC`, [memberId, day]);
}

export async function todaysGames(memberId: string) {
  const day = utcGameDay();
  const resetAt = new Date(Date.parse(`${day}T00:00:00.000Z`) + 86_400_000).toISOString();
  const [puzzles, rounds, stats, history, preference] = await Promise.all([
    Promise.all(gameIds.map((game) => dailyPuzzle(day, game))),
    readRounds(db, memberId, day),
    readStats(memberId, day),
    readHistory(memberId, day),
    db.query<{ share_scores: boolean }>('SELECT share_scores FROM daily_game_preferences WHERE user_id=$1', [memberId])
  ]);
  return {
    day, resetAt, attemptLimit, shareScores: preference.rows[0]?.share_scores ?? false,
    games: puzzles.map((daily) => {
      const id = daily.puzzle.game;
      const statsRow = stats.rows.find((item) => item.game === id);
      return {
        puzzle: daily.puzzle,
        round: roundView(rounds.rows.find((row) => row.game === id), daily),
        stats: { finished: statsRow?.finished ?? 0, wins: statsRow?.wins ?? 0, averageScore: statsRow?.averageScore ?? 0,
          averageMoves: statsRow?.averageMoves ?? 0,
          streak: statsRow?.streak ?? 0, bestStreak: statsRow?.bestStreak ?? 0 },
        history: history.rows.filter((row) => row.game === id).map(({ game: _game, ...result }) => result)
      };
    })
  };
}

export async function submitGameAttempt(memberId: string, game: GameId, input: AttemptInput) {
  const { day, requestId, expectedAttempts } = input;
  if (day !== utcGameDay()) dayChanged();
  const daily = await dailyPuzzle(day, game);
  const result = judgeGuess(daily, input.guess);
  const scope = [memberId, day, game];
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query(`INSERT INTO daily_game_rounds(user_id,day,game) VALUES ($1,$2,$3)
      ON CONFLICT (user_id,day,game) DO NOTHING`, scope);
    const { rows: [round] } = await client.query<RoundResult>(
      'SELECT attempts,status,score FROM daily_game_rounds WHERE user_id=$1 AND day=$2 AND game=$3 FOR UPDATE', scope);
    if (day !== utcGameDay()) dayChanged();
    const { rows: [previous] } = await client.query<{ guess: string[] }>(`
      SELECT guess FROM daily_game_attempts WHERE user_id=$1 AND day=$2 AND game=$3 AND request_id=$4`, [...scope, requestId]);
    if (previous) {
      if (previous.guess.some((id, index) => id !== result.guess[index])) throw new ConflictException('That submission was already used for a different guess.');
    } else {
      if (round.status !== 'playing') throw new ConflictException('You’ve already finished this puzzle for today.');
      if (round.attempts !== expectedAttempts) throw new ConflictException('This puzzle changed in another tab. Refresh it before submitting again.');
      const repeated = await client.query(`
        SELECT 1 FROM daily_game_attempts WHERE user_id=$1 AND day=$2 AND game=$3 AND guess=$4::text[]`, [...scope, result.guess]);
      if (repeated.rowCount) throw new ConflictException('You already tried that combination. Try a different one.');

      const attempts = round.attempts + 1;
      const status = result.won ? 'solved' : attempts === attemptLimit ? 'failed' : 'playing';
      const score = result.won ? 1000 - (attempts - 1) * 150 : 0;
      await client.query(`INSERT INTO daily_game_attempts(user_id,day,game,number,request_id,guess,feedback)
        VALUES ($1,$2,$3,$4,$5,$6,$7)`, [...scope, attempts, requestId, result.guess, JSON.stringify(result.feedback)]);
      await client.query('UPDATE daily_game_rounds SET attempts=$4,status=$5,score=$6 WHERE user_id=$1 AND day=$2 AND game=$3',
        [...scope, attempts, status, score]);
    }
    const recorded = (await readRounds(client, memberId, day)).rows.find((row) => row.game === game);
    await client.query('COMMIT');
    return roundView(recorded, daily);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function gameLeaderboard(memberId: string, game: GameId, day: string) {
  if (day !== utcGameDay()) dayChanged();
  const { rows } = await db.query(`
    WITH visible AS (
      SELECT u.id,u.name,u.image,r.attempts,r.score,r.moves,r.user_id=$1 AS mine
      FROM daily_game_rounds r JOIN "user" u ON u.id=r.user_id
      LEFT JOIN daily_game_preferences p ON p.user_id=r.user_id
      WHERE r.day=$2 AND r.game=$3 AND r.status='solved' AND (
        r.user_id=$1 OR (p.share_scores AND ($4 OR u."emailVerified") AND EXISTS (
          SELECT 1 FROM connections c WHERE c.accepted AND
            ((c.sender=$1 AND c.recipient=r.user_id) OR (c.recipient=$1 AND c.sender=r.user_id))
        ))
      )
    ), ranked AS (
      SELECT *,rank() OVER(ORDER BY CASE WHEN $3='circuit-shift' THEN moves ELSE -score END)::int AS rank,
        row_number() OVER(ORDER BY CASE WHEN $3='circuit-shift' THEN moves ELSE -score END,lower(name),id) AS position FROM visible
    )
    SELECT id,name,image,attempts,score,moves,mine,rank FROM ranked WHERE position<=10 OR mine ORDER BY position
  `, [memberId, day, game, !emailEnabled]);
  return { day, entries: rows };
}

export async function rotateCircuit(memberId: string, day: string, index: number, expectedMoves: number) {
  if (day !== utcGameDay()) dayChanged();
  const daily = await dailyPuzzle(day,'circuit-shift');
  const puzzle = daily.puzzle;
  if (puzzle.game !== 'circuit-shift') throw new ConflictException('Today’s circuit is unavailable.');
  if (index >= puzzle.tiles.length || index === puzzle.source || puzzle.terminals.includes(index) || puzzle.tiles[index] === 15)
    throw new BadRequestException('Choose a rotating wire tile.');
  const scope = [memberId,day,puzzle.game];
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query(`INSERT INTO daily_game_rounds(user_id,day,game) VALUES ($1,$2,$3)
      ON CONFLICT (user_id,day,game) DO NOTHING`, scope);
    const { rows: [round] } = await client.query<Pick<StoredRound,'status'|'moves'|'circuit_board'>>(
      'SELECT status,moves,circuit_board FROM daily_game_rounds WHERE user_id=$1 AND day=$2 AND game=$3 FOR UPDATE', scope);
    if (day !== utcGameDay()) dayChanged();
    if (round.status === 'playing' && round.moves === expectedMoves) {
      const tiles = [...(round.circuit_board ?? puzzle.tiles)];
      tiles[index] = rotateTile(tiles[index]);
      const { won } = circuitPower(puzzle,tiles);
      const moves = round.moves+1;
      await client.query(`UPDATE daily_game_rounds SET circuit_board=$4,moves=$5,attempts=$6,status=$7,score=$8
        WHERE user_id=$1 AND day=$2 AND game=$3`, [...scope,tiles,moves,won ? 1 : 0,won ? 'solved' : 'playing',
        won ? Math.max(1,1000-(moves-1)*10) : 0]);
    }
    const result = (await readRounds(client,memberId,day)).rows.find((entry) => entry.game===puzzle.game);
    await client.query('COMMIT');
    return roundView(result,daily);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function updateGameSharing(memberId: string, shareScores: boolean) {
  await db.query(`INSERT INTO daily_game_preferences(user_id,share_scores) VALUES ($1,$2)
    ON CONFLICT (user_id) DO UPDATE SET share_scores=EXCLUDED.share_scores`, [memberId, shareScores]);
  return { shareScores };
}
