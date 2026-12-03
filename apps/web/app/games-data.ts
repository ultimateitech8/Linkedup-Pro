export const gameNames = {
  'case-of-the-day': 'Case of the Day', 'circuit-shift': 'Circuit Shift', 'split-clues': 'Split Clues',
  'handoff-order': 'Handoff Order', 'portfolio-mix': 'Portfolio Mix'
} as const;
export type GameId = keyof typeof gameNames;
export type OrderClue =
  | { rule: 'before' | 'immediately-before'; first: string; second: string }
  | { rule: 'between'; first: string; second: string; count: number };
export type HandoffPuzzle = { game: 'handoff-order'; briefing: string; cards: { id: string; title: string }[]; clues: OrderClue[] };
export type MixPuzzle = {
  game: 'portfolio-mix';
  target: { impact: number; effort: number };
  groups: { name: string; proposals: { id: string; title: string; effort: number; impact: number }[] }[];
};
export type CasePuzzle = { game:'case-of-the-day'; title:string; briefing:string;
  evidence:{ id:string; kind:'Chat'|'File'|'Log'|'Note'; title:string; body:string }[];
  conclusions:{ id:string; label:string }[] };
export type CircuitPuzzle = { game:'circuit-shift'; size:number; source:number; terminals:number[]; tiles:number[] };
export type GuessPuzzle = HandoffPuzzle | MixPuzzle | CasePuzzle;
export type Puzzle = GuessPuzzle | CircuitPuzzle;
export type Attempt = { number: number; guess: string[]; feedback: { matching: number } | { impact: number; effort: number } };
type Result = { attempts: number; status: 'playing' | 'solved' | 'failed'; score: number };
export type CircuitProgress = { tiles: number[]; moves: number; powered: number[] };
export type Round = Result & { guesses: Attempt[]; solution?: string[]; reveal?: string; circuit?: CircuitProgress };
export type ResultRecord = Result & { day: string; moves?: number };
export type Game = {
  puzzle: Puzzle; round: Round;
  stats: { finished: number; wins: number; averageScore: number; averageMoves?: number; streak: number; bestStreak: number };
  history: ResultRecord[];
};
export type Today = { day: string; resetAt: string; attemptLimit: number; shareScores: boolean; games: Game[] };
export type Leaderboard = { day: string; entries: { id: string; name: string; image: string | null; attempts: number; score: number; moves: number; mine: boolean; rank: number }[] };

export type GameTab = 'play' | 'stats' | 'leaderboard';

export function gameHref(game: GameId, tab: GameTab = 'play') {
  return `/games?game=${game}${tab === 'play' || game==='split-clues' ? '' : `&tab=${tab}`}`;
}

export const splitMatchHref = (id: number) => `${gameHref('split-clues')}&match=${id}`;

const dayLabel = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
const number = new Intl.NumberFormat(undefined);
export const puzzleDate = (day: string) => dayLabel.format(new Date(`${day}T00:00:00Z`));
export const formatScore = (score: number) => number.format(score);
