import { createHmac } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import './database.js';
import { caseForDay, type CasePuzzle } from './game-cases.js';
import { makeCircuit, type CircuitPuzzle } from './game-circuit.js';

export const gameIds = ['case-of-the-day', 'circuit-shift', 'handoff-order', 'portfolio-mix'] as const;
export type GameId = typeof gameIds[number];
export const attemptLimit = 5;

const key = process.env.BETTER_AUTH_SECRET ?? 'linkedup-local-daily-games';
type Draw = (max: number) => number;

type OrderClue =
  | { rule: 'before' | 'immediately-before'; first: string; second: string }
  | { rule: 'between'; first: string; second: string; count: number };
type HandoffPuzzle = { game: 'handoff-order'; briefing: string; cards: { id: string; title: string }[]; clues: OrderClue[] };
type Proposal = { id: string; title: string; impact: number; effort: number };
type Group = { name: string; proposals: Proposal[] };
type MixPuzzle = { game: 'portfolio-mix'; groups: Group[]; target: { impact: number; effort: number } };
export type Puzzle = HandoffPuzzle | MixPuzzle | CasePuzzle | CircuitPuzzle;
export type FinishedPuzzle = { puzzle: Puzzle; solution: string[]; reveal?: string | null };
export type Feedback = { matching: number } | { impact: number; effort: number };

const handoffs = [
  { briefing: 'Prepare a product update for release.', tasks: ['Review feedback', 'Confirm the scope', 'Write release notes', 'Check the build', 'Brief support', 'Publish the update'] },
  { briefing: 'Plan a workshop for a new client.', tasks: ['Read the brief', 'Interview stakeholders', 'Draft an agenda', 'Book the room', 'Prepare materials', 'Send invitations'] },
  { briefing: 'Get an editorial project ready to publish.', tasks: ['Choose the topic', 'Find sources', 'Prepare the outline', 'Edit the draft', 'Check the facts', 'Schedule the story'] },
  { briefing: 'Coordinate a usability research handoff.', tasks: ['List the questions', 'Book participants', 'Write the script', 'Review consent', 'Check the prototype', 'Share the session plan'] },
  { briefing: 'Run a community meetup with your team.', tasks: ['Choose the venue', 'Confirm the speakers', 'Plan the program', 'Assign volunteers', 'Check the equipment', 'Open registration'] },
  { briefing: 'Prepare a team presentation for a review.', tasks: ['Collect examples', 'Outline key points', 'Design the slides', 'Check the data', 'Rehearse as a team', 'Send the deck'] },
  { briefing: 'Organize a project onboarding session.', tasks: ['Gather project links', 'Invite the team', 'Map responsibilities', 'Write a checklist', 'Prepare examples', 'Share the schedule'] },
  { briefing: 'Set up a customer feedback session.', tasks: ['Identify participants', 'Prepare prompts', 'Assign a moderator', 'Book the calls', 'Set up notes', 'Confirm attendance'] }
];

const proposalGroups = [
  { name: 'Research', titles: ['Run five interviews', 'Review support requests', 'Test a pilot survey', 'Observe a workflow', 'Compare existing tools', 'Map customer journeys'] },
  { name: 'Design', titles: ['Prototype a new flow', 'Review accessibility', 'Refine the navigation', 'Simplify the welcome screen', 'Refresh the help content', 'Audit the design system'] },
  { name: 'Engineering', titles: ['Improve search speed', 'Add error reporting', 'Build an import tool', 'Reduce page load time', 'Improve data validation', 'Automate release checks'] },
  { name: 'Launch', titles: ['Plan a customer demo', 'Write a launch guide', 'Prepare a small beta', 'Build a feedback channel', 'Run a team walkthrough', 'Set up launch metrics'] }
];

function dailyDraw(day: string, game: GameId): Draw {
  const seed = createHmac('sha256', key).update(`games-v1/${day}/${game}`).digest();
  let counter = 0;
  return (max) => createHmac('sha256', seed).update(String(counter++)).digest().readUInt32BE(0) % max;
}

function shuffle<T>(items: readonly T[], draw: Draw) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index--) {
    const partner = draw(index + 1);
    [copy[index], copy[partner]] = [copy[partner], copy[index]];
  }
  return copy;
}

function arrangements(items: string[]): string[][] {
  if (!items.length) return [[]];
  return items.flatMap((item) => arrangements(items.filter((other) => item !== other)).map((rest) => [item, ...rest]));
}

function satisfies(order: string[], clue: OrderClue) {
  const distance = order.indexOf(clue.second) - order.indexOf(clue.first);
  if (clue.rule === 'between') return Math.abs(distance) === clue.count + 1;
  return clue.rule === 'before' ? distance > 0 : distance === 1;
}

function makeHandoff(draw: Draw): FinishedPuzzle {
  const theme = handoffs[draw(handoffs.length)];
  const cards = theme.tasks.map((title, index) => ({ id: `task-${index + 1}`, title }));
  const solution = shuffle(cards.map((card) => card.id), draw);
  const signals: OrderClue[] = [];
  for (let left = 0; left < solution.length; left++) {
    for (let right = left + 1; right < solution.length; right++) {
      const first = solution[left];
      const second = solution[right];
      const distance = right - left;
      signals.push({ rule: 'before', first, second });
      if (distance === 1) signals.push({ rule: 'immediately-before', first, second });
      if (distance > 1) signals.push({ rule: 'between', first, second, count: distance - 1 });
    }
  }

  const all = arrangements(solution);
  let possible = all;
  let clues: OrderClue[] = [];
  for (const signal of shuffle(signals, draw)) {
    const matches = possible.filter((order) => satisfies(order, signal));
    if (matches.length === possible.length) continue;
    clues.push(signal);
    possible = matches;
    if (possible.length === 1) break;
  }

  for (let index = clues.length - 1; index >= 0; index--) {
    const otherClues = clues.filter((_, position) => position !== index);
    if (all.filter((order) => otherClues.every((clue) => satisfies(order, clue))).length === 1) clues = otherClues;
  }

  const startingOrder = shuffle(cards, draw);
  if (startingOrder.every((card, index) => card.id === solution[index])) startingOrder.push(startingOrder.shift()!);
  return { puzzle: { game: 'handoff-order', briefing: theme.briefing, cards: startingOrder, clues }, solution };
}

function sumProposals(items: Proposal[]) {
  return items.reduce((totals, item) => ({ impact: totals.impact + item.impact, effort: totals.effort + item.effort }), { impact: 0, effort: 0 });
}

function makePortfolio(draw: Draw): FinishedPuzzle {
  // Each day varies the proposal names and scores. Only a target with one valid mix is published.
  for (let sample = 0; sample < 24; sample++) {
    const groups = proposalGroups.map(({ name, titles }, index) => ({
      name,
      proposals: shuffle(titles, draw).slice(0, 3).map((title, choice) => ({
        id: `proposal-${index + 1}-${choice + 1}`, title, impact: 2 + draw(8), effort: 1 + draw(7)
      }))
    }));
    const options = groups.reduce<Proposal[][]>((mixes, group) => mixes.flatMap((mix) =>
      group.proposals.map((proposal) => [...mix, proposal])), [[]]);
    const possible = options.map((mix) => ({ mix, target: sumProposals(mix) }));
    const unique = possible.filter(({ target }) => possible.filter((entry) =>
      entry.target.impact === target.impact && entry.target.effort === target.effort).length === 1);
    const practical = unique.filter(({ target }) => target.impact >= 16 && target.impact <= 29 && target.effort >= 9 && target.effort <= 22);
    const choices = practical.length ? practical : unique;
    if (choices.length) {
      const { target, mix } = choices[draw(choices.length)];
      return { puzzle: { game: 'portfolio-mix', groups, target }, solution: mix.map((proposal) => proposal.id) };
    }
  }

  // Distinct base-three impact totals give the fallback a unique solution.
  const weights = [1, 3, 9, 27];
  const groups = proposalGroups.map(({ name, titles }, index) => ({
    name,
    proposals: shuffle(titles, draw).slice(0, 3).map((title, choice) => ({
      id: `proposal-${index + 1}-${choice + 1}`, title, impact: 2 + choice * weights[index], effort: 1 + draw(7)
    }))
  }));
  const proposals = groups.map((group) => group.proposals[draw(group.proposals.length)]);
  return { puzzle: { game: 'portfolio-mix', groups, target: sumProposals(proposals) }, solution: proposals.map((proposal) => proposal.id) };
}

export function createPuzzle(day: string, game: GameId): FinishedPuzzle {
  const draw = dailyDraw(day, game);
  if (game === 'case-of-the-day') {
    const entry = caseForDay(day);
    const evidence = shuffle(entry.evidence, draw).map(([kind,title,body], index) => ({ id: `exhibit-${index + 1}`, kind,title,body }));
    const conclusions = shuffle([entry.cause, ...entry.alternatives], draw).map((label, index) => ({ id: `cause-${index + 1}`, label }));
    const solution = [conclusions.find(({ label }) => label === entry.cause)!.id,
      evidence.find(({ title }) => title === entry.evidence[0][1])!.id];
    return { puzzle: { game, title: entry.title, briefing: entry.briefing, evidence, conclusions }, solution, reveal: entry.reveal };
  }
  if (game === 'circuit-shift') return { puzzle: makeCircuit(draw), solution: [] };
  return game === 'handoff-order' ? makeHandoff(draw) : makePortfolio(draw);
}

export function judgeGuess(daily: FinishedPuzzle, guess: string[]) {
  const { puzzle, solution } = daily;
  const selected = new Set(guess);
  if (puzzle.game === 'circuit-shift') throw new BadRequestException('Rotate a tile to play Circuit Shift.');
  if (puzzle.game === 'case-of-the-day') {
    if (guess.length !== 2 || !puzzle.conclusions.some(({ id }) => id===guess[0]) || !puzzle.evidence.some(({ id }) => id===guess[1]))
      throw new BadRequestException('Choose one conclusion and one piece of evidence.');
    const matching = guess.filter((id,index) => id===solution[index]).length;
    return { guess, won: matching===2, feedback: { matching } };
  }
  if (puzzle.game === 'handoff-order') {
    if (guess.length !== puzzle.cards.length || selected.size !== puzzle.cards.length || !puzzle.cards.every(({ id }) => selected.has(id))) {
      throw new BadRequestException('Arrange all six tasks before submitting.');
    }
    const matching = guess.filter((id, index) => id === solution[index]).length;
    return { guess, won: matching === solution.length, feedback: { matching } };
  }

  const proposals = puzzle.groups.map((group) => group.proposals.find(({ id }) => selected.has(id)));
  if (guess.length !== puzzle.groups.length || selected.size !== puzzle.groups.length ||
      !proposals.every((proposal): proposal is Proposal => proposal !== undefined)) {
    throw new BadRequestException('Choose one proposal from each team.');
  }
  const totals = sumProposals(proposals);
  const won = totals.impact === puzzle.target.impact && totals.effort === puzzle.target.effort;
  return { guess: proposals.map(({ id }) => id), won, feedback: totals };
}
