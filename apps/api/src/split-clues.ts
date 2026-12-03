import { randomInt } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { db } from './database.js';
import { acceptedPair, eligibleMember } from './network.js';
import { notifyMember } from './realtime.js';

export const splitHintLimit = 2;
export const splitAttemptLimit = 3;
const rows = ['Top', 'Middle', 'Bottom'];
const columns = ['left', 'middle', 'right'];
const symbols = ['key','moon','star','leaf','flame','shell','crown','diamond','bell'] as const;
type Tile = { id: string; row: number; column: number; symbol: typeof symbols[number] };
type Hint = { id: string; text: string };
type Puzzle = { tiles: Tile[]; hints: Hint[] };
type Guess = { tiles: string[]; matching: number };
type Status = 'invited' | 'playing' | 'solved' | 'failed' | 'declined' | 'cancelled';
type Reader = Pick<PoolClient,'query'>;
type Match = { id: number; status: Status; keeper_id: string; solver_id: string; updated_at: Date; partner_id: string;
  partner_name: string; partner_image: string | null; partner_available: boolean; puzzle: Puzzle; solution: string[]; hints: string[]; guesses: Guess[] };
export type SplitAction = { action: 'accept' | 'decline' | 'cancel' } | { action: 'hint'; hintId: string } |
  { action: 'guess'; tiles: string[]; expectedAttempts: number };

function shuffle<T>(values: readonly T[]) {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index--) {
    const other = randomInt(index+1);
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

export function makeSplitPuzzle() {
  const selected = shuffle(symbols).slice(0,3);
  const tiles = rows.flatMap((_,row) => shuffle(selected).map((symbol,column) => ({ id: `${row+1}${column+1}`, row,column,symbol })));
  const target = shuffle([0,1,2]).map((column,row) => tiles[3*row+column]);
  const solution = target.map(({ id }) => id);
  const hintTexts = target.map(({ symbol }, row) => `The ${rows[row].toLowerCase()} tile shows a ${symbol}.`);
  hintTexts.push(target[0].column < target[1].column ? 'The top tile is left of the middle tile.' : 'The top tile is right of the middle tile.');
  const excluded = shuffle(columns.filter((_,column) => target[2].column !== column))[0];
  hintTexts.push(`The bottom tile is outside the ${excluded} column.`);
  const hints = shuffle(hintTexts).map((text,index) => ({ id: `clue-${index+1}`, text }));
  return { puzzle: { tiles,hints }, solution };
}

export async function splitPartners(member: string, q: string) {
  return (await db.query(`SELECT u.id,u.name,u.image FROM "user" u
    JOIN (SELECT recipient AS id FROM connections WHERE sender=$1 AND accepted
      UNION SELECT sender FROM connections WHERE recipient=$1 AND accepted) peers ON peers.id=u.id
    WHERE ${eligibleMember('u')} AND strpos(lower(u.name),lower($2))>0
    ORDER BY lower(u.name),u.id LIMIT 30`, [member,q])).rows;
}

const partner = 'JOIN "user" u ON u.id=CASE WHEN m.keeper_id=$1 THEN m.solver_id ELSE m.keeper_id END';
const availablePartner = `(${eligibleMember('u')} AND ${acceptedPair('m.keeper_id','m.solver_id')})`;
const participant = '(m.keeper_id=$1 OR m.solver_id=$1)';

export async function splitMatches(member: string) {
  const { rows: matches } = await db.query(`SELECT m.id,m.status,m.updated_at AS "updatedAt",(m.keeper_id=$1) AS keeper,
      jsonb_build_object('id',u.id,'name',u.name,'image',u.image) AS partner,
      cardinality(m.hints)::int AS "hintsSent"
    FROM split_clue_matches m ${partner} WHERE ${participant}
    ORDER BY (m.status IN ('invited','playing')) DESC,m.updated_at DESC,m.id DESC LIMIT 60`, [member]);
  return { matches, hintLimit: splitHintLimit, attemptLimit: splitAttemptLimit };
}

async function findMatch(client: Reader, member: string, id: number, lock = false) {
  const { rows: [match] } = await client.query<Match>(`SELECT m.*,u.id AS partner_id,u.name AS partner_name,u.image AS partner_image,
      ${availablePartner} AS partner_available
    FROM split_clue_matches m ${partner} WHERE ${participant} AND m.id=$2${lock ? ' FOR UPDATE OF m' : ''}`, [member,id]);
  if (!match) throw new NotFoundException('This Split Clues match is unavailable.');
  return match;
}

function matchView(match: Match, member: string) {
  const keeper = match.keeper_id === member;
  const open = match.status === 'playing';
  const finished = match.status === 'solved' || match.status === 'failed';
  const hints = match.hints.flatMap((id) => match.puzzle.hints.filter((hint) => hint.id===id));
  return {
    id: match.id, status: match.status, keeper, partnerAvailable: match.partner_available,
    partner: { id: match.partner_id, name: match.partner_name, image: match.partner_image },
    hints: open || finished ? hints : [],
    guesses: open || finished ? match.guesses : [],
    ...(open && keeper ? { hintChoices: match.puzzle.hints } : {}),
    ...(finished || (open && !keeper) ? { tiles: match.puzzle.tiles } : {}),
    ...(finished ? { solution: match.solution } : {})
  };
}

export async function readSplitMatch(member: string, id: number) {
  return matchView(await findMatch(db,member,id),member);
}

export async function inviteSplitPartner(member: string, target: string) {
  if (member===target) throw new BadRequestException('Choose a connection to play with.');
  const { puzzle,solution } = makeSplitPuzzle();
  const { rows: [created] } = await db.query<{ id: number }>(`WITH match AS (
    INSERT INTO split_clue_matches(keeper_id,solver_id,puzzle,solution)
    SELECT $1,u.id,$3,$4 FROM "user" u WHERE u.id=$2 AND ${eligibleMember('u')} AND ${acceptedPair('$1','u.id')}
    ON CONFLICT DO NOTHING RETURNING id,solver_id
  ), sent AS (
    INSERT INTO notifications(user_id,message,category,split_clue_match_id)
    SELECT m.solver_id,u.name||' invited you to play Split Clues.','Games',m.id FROM match m JOIN "user" u ON u.id=$1
  ) SELECT id FROM match`, [member,target,JSON.stringify(puzzle),solution]);
  if (created) {
    notifyMember(target);
    return { id: created.id };
  }
  const { rows: [existing] } = await db.query<{ id: number }>(`SELECT m.id FROM split_clue_matches m
    JOIN "user" u ON u.id=$2 WHERE m.status IN ('invited','playing') AND ${eligibleMember('u')} AND ${acceptedPair('$1','u.id')}
    AND least(m.keeper_id,m.solver_id)=least($1::text,$2::text) AND greatest(m.keeper_id,m.solver_id)=greatest($1::text,$2::text)`, [member,target]);
  if (existing) return existing;
  throw new NotFoundException('Choose one of your active connections.');
}

function addGuess(match: Match, tiles: string[]) {
  const choices = tiles.map((id) => match.puzzle.tiles.find((tile) => tile.id===id));
  if (choices.length!==3 || choices.some((tile,index) => tile?.row!==index) || new Set(choices.map((tile) => tile?.column)).size!==3)
    throw new BadRequestException('Choose one tile from each row and each column.');
  if (match.guesses.some((guess) => guess.tiles.every((id,index) => id===tiles[index])))
    throw new ConflictException('You already tried those tiles. Choose a different route.');
  const matching = match.solution.filter((id,index) => id===tiles[index]).length;
  const guesses = [...match.guesses,{ tiles,matching }];
  const status = matching===3 ? 'solved' : guesses.length===splitAttemptLimit ? 'failed' : 'playing';
  return { guesses,status } as const;
}

export async function playSplitMatch(member: string, id: number, step: SplitAction) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const match = await findMatch(client,member,id,true);
    const keeper = match.keeper_id === member;
    let status = match.status;
    let hints = match.hints;
    let guesses = match.guesses;
    let notice: string | undefined;
    if (step.action === 'cancel') {
      if (status === 'playing' || status === 'invited') status = 'cancelled';
    } else if (step.action === 'accept' || step.action === 'decline') {
      if (keeper) throw new ForbiddenException('The invited player can respond.');
      if (status === 'invited') {
        if (step.action === 'accept' && !match.partner_available) throw new ConflictException('This match requires an active connection.');
        status = step.action === 'accept' ? 'playing' : 'declined';
        notice = step.action === 'accept' ? ' accepted your Split Clues challenge.' : undefined;
      }
    } else if (status === 'playing') {
      if (!match.partner_available) throw new ConflictException('This match requires an active connection.');
      if (step.action === 'hint') {
        if (!keeper) throw new ForbiddenException('The clue keeper sends hints.');
        if (!match.puzzle.hints.some(({ id: clue }) => clue===step.hintId)) throw new BadRequestException('Choose a clue from this match.');
        if (!hints.includes(step.hintId)) {
          if (hints.length>=splitHintLimit) throw new ConflictException('You’ve sent both hints.');
          hints = [...hints,step.hintId];
          notice = ' sent a hint in Split Clues.';
        }
      } else if (step.action === 'guess') {
        if (keeper) throw new ForbiddenException('The solver chooses the tiles.');
        if (!hints.length) throw new ConflictException('Wait for the first hint before guessing.');
        if (step.expectedAttempts===guesses.length) {
          ({ guesses,status } = addGuess(match,step.tiles));
          if (status === 'solved' || status === 'failed') notice = ' finished your Split Clues match.';
        }
      }
    }
    if (status !== match.status || hints !== match.hints || guesses !== match.guesses) {
      await client.query(`UPDATE split_clue_matches SET status=$2,hints=$3,guesses=$4,updated_at=now() WHERE id=$1`,
        [id,status,hints,JSON.stringify(guesses)]);
      if (notice) await client.query(`INSERT INTO notifications(user_id,message,category,split_clue_match_id)
        SELECT $1,u.name||$2,'Games',$3 FROM "user" u WHERE u.id=$4`, [match.partner_id,notice,id,member]);
    }
    await client.query('COMMIT');
    if (notice) notifyMember(match.partner_id);
    return matchView({ ...match,status,hints,guesses },member);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
