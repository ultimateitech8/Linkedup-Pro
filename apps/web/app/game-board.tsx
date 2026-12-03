'use client';

import { useRef, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Clipboard, Flag, ListOrdered, Send, Target, Trophy } from 'lucide-react';
import { api } from './data';
import { signInHref } from './public-data';
import { CaseBoard } from './game-case-board';
import { formatScore, gameHref, gameNames, puzzleDate,
  type Attempt, type Game, type GameId, type GuessPuzzle, type HandoffPuzzle, type MixPuzzle, type ResultRecord, type Round } from './games-data';

type ShareToFeed = (text: string) => void;

function titleLookup(puzzle: HandoffPuzzle | MixPuzzle) {
  const items = puzzle.game === 'handoff-order' ? puzzle.cards : puzzle.groups.flatMap(({ proposals }) => proposals);
  return Object.fromEntries(items.map(({ id, title }) => [id, title]));
}

function HandoffBoard({ puzzle, order, change, disabled }: {
  puzzle: HandoffPuzzle; order: string[]; change: (value: string[]) => void; disabled: boolean;
}) {
  const titles = titleLookup(puzzle);
  function move(index: number, offset: number) {
    const next = [...order];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    change(next);
  }

  return <div className="games-handoff">
    <section className="card content-card games-board"><div className="games-card-heading"><ListOrdered size={20} aria-hidden="true" /><h3>Task order</h3></div>
      <ol className="games-order-list">
        {order.map((id, index) => <li key={id}><span className="games-position" aria-hidden="true">{index + 1}</span><strong>{titles[id]}</strong>
          <div className="games-move-buttons">
            <button type="button" className="icon-btn" aria-label={`Move ${titles[id]} up`} disabled={disabled || index === 0}
              onClick={() => move(index, -1)}><ChevronUp size={19} aria-hidden="true" /></button>
            <button type="button" className="icon-btn" aria-label={`Move ${titles[id]} down`} disabled={disabled || index === order.length - 1}
              onClick={() => move(index, 1)}><ChevronDown size={19} aria-hidden="true" /></button>
          </div>
        </li>)}
      </ol>
    </section>
    <section className="card content-card games-clues"><h3>Clues</h3>
      <ul>{puzzle.clues.map((clue, index) => <li key={index}>{clue.rule === 'between' ? <>
        {clue.count === 1 ? 'One task sits' : `${clue.count} tasks sit`} between <strong>{titles[clue.first]}</strong> and <strong>{titles[clue.second]}</strong>.
      </> : <>
        <strong>{titles[clue.first]}</strong> comes {clue.rule === 'immediately-before' ? 'immediately before' : 'before'} <strong>{titles[clue.second]}</strong>.
      </>}</li>)}</ul>
    </section>
  </div>;
}

function MixBoard({ puzzle, choices, change, disabled }: {
  puzzle: MixPuzzle; choices: string[]; change: (value: string[]) => void; disabled: boolean;
}) {
  return <div className="games-mix">
    <div className="games-targets" aria-label="Target totals">
      <span><Target size={17} aria-hidden="true" /> Target impact <strong>{puzzle.target.impact}</strong></span>
      <span>Target effort <strong>{puzzle.target.effort}</strong></span>
    </div>
    <div className="games-mix-grid">
      {puzzle.groups.map((group, groupIndex) => <fieldset className="card games-team" disabled={disabled} key={group.name}>
        <legend>{group.name}</legend>
        {group.proposals.map((proposal) => <label className="games-proposal" key={proposal.id}>
          <input type="radio" name={`proposal-${groupIndex}`} checked={choices[groupIndex] === proposal.id} value={proposal.id}
            onChange={() => change(choices.map((choice, index) => index === groupIndex ? proposal.id : choice))} />
          <strong>{proposal.title}</strong>
          <span>Impact {proposal.impact} · Effort {proposal.effort}</span>
        </label>)}
      </fieldset>)}
    </div>
  </div>;
}

function feedbackLabel(guess: Attempt, puzzle: GuessPuzzle) {
  if ('matching' in guess.feedback && puzzle.game === 'handoff-order') {
    return `${guess.feedback.matching} of ${puzzle.cards.length} tasks in the right position`;
  }
  if ('matching' in guess.feedback && puzzle.game === 'case-of-the-day') return `${guess.feedback.matching} of 2 correct`;
  if ('impact' in guess.feedback) return `Impact ${guess.feedback.impact} · Effort ${guess.feedback.effort}`;
  return '';
}

export function ShareGameResult({ result, game, limit, shareToFeed }: {
  result: ResultRecord; game: GameId; limit: number; shareToFeed: ShareToFeed;
}) {
  const [status, setStatus] = useState('');
  const [manualText, setManualText] = useState('');
  const outcome = game==='circuit-shift' ? `Powered the circuit in ${result.moves} ${result.moves===1 ? 'move' : 'moves'}` :
    result.status === 'solved' ? `Solved in ${result.attempts} ${result.attempts === 1 ? 'try' : 'tries'} · ${formatScore(result.score)} points` :
      `Used all ${limit} attempts · 0 points`;
  const summary = `Linkedup Pro · ${gameNames[game]}\n${puzzleDate(result.day)}\n${outcome}`;

  async function copy() {
    const url = new URL(signInHref(gameHref(game)), window.location.origin).href;
    const text = summary + '\n' + url;
    try {
      await navigator.clipboard.writeText(text);
      setManualText('');
      setStatus('Result copied.');
    } catch {
      setManualText(text);
      setStatus('Select the result text to copy it.');
    }
  }

  return <div className="games-share">
    <div className="games-share-buttons">
      <button className="button secondary" type="button" onClick={() => void copy()}><Clipboard size={16} aria-hidden="true" /> Copy result</button>
      <button className="button secondary" type="button" onClick={() => shareToFeed(summary)}><Send size={16} aria-hidden="true" /> Share to feed</button>
    </div>
    {status && <p role="status" className="muted">{status}</p>}
    {manualText && <label className="games-manual-share">Shareable result<textarea rows={4} readOnly value={manualText} onFocus={(event) => event.target.select()} /></label>}
  </div>;
}

function FinishedRound({ puzzle, round, day, limit, shareToFeed }: {
  puzzle: GuessPuzzle; round: Round; day: string; limit: number; shareToFeed: ShareToFeed;
}) {
  const won = round.status === 'solved';
  const titles = puzzle.game === 'case-of-the-day' ? {} : titleLookup(puzzle);
  const evidence = puzzle.game === 'case-of-the-day' ? puzzle.evidence.find((item) => item.id===round.solution?.[1]) : undefined;
  const Icon = won ? Trophy : Flag;
  return <section className={`card content-card games-finished${won ? ' games-win' : ''}`} aria-labelledby="game-result-heading">
    <div className="games-result-heading"><span><Icon size={25} aria-hidden="true" /></span><div>
      <h2 id="game-result-heading">{won ? puzzle.game === 'case-of-the-day' ? 'Case solved' : 'Puzzle solved' : 'Attempts used'}</h2>
      <p>{formatScore(round.score)} {round.score === 1 ? 'point' : 'points'} · {round.attempts} of {limit} attempts used</p>
    </div></div>
    {round.solution && <div className="games-solution">
      <h3>{puzzle.game === 'case-of-the-day' ? 'What happened' : puzzle.game === 'handoff-order' ? 'Correct order' : 'Winning mix'}</h3>
      {puzzle.game === 'case-of-the-day' ? <>
        <strong>{puzzle.conclusions.find((item) => item.id===round.solution?.[0])?.label}</strong>
        <p>{round.reveal}</p>{evidence && <p className="muted">Decisive evidence · {evidence.title}</p>}
      </> : puzzle.game === 'handoff-order' ? <ol>{round.solution.map((id) => <li key={id}>{titles[id]}</li>)}</ol> :
        <ul>{round.solution.map((id, index) => <li key={id}><strong>{puzzle.groups[index].name}</strong>{titles[id]}</li>)}</ul>}
    </div>}
    <ShareGameResult result={{ day, score: round.score, attempts: round.attempts, status: round.status }}
      game={puzzle.game} limit={limit} shareToFeed={shareToFeed} />
  </section>;
}

function startingGuess(puzzle: GuessPuzzle, round: Round) {
  const last = round.guesses.at(-1);
  if (last) return last.guess;
  if (puzzle.game === 'case-of-the-day') return ['',''];
  return puzzle.game === 'handoff-order' ? puzzle.cards.map(({ id }) => id) : puzzle.groups.map(() => '');
}

export function PlayGame({ game, puzzle, day, attemptLimit, changed, shareToFeed }: {
  game: Game; puzzle: GuessPuzzle; day: string; attemptLimit: number; changed: () => void; shareToFeed: ShareToFeed;
}) {
  const [draft, setDraft] = useState<{ attempts: number; guess: string[] }>();
  const [recorded, setRecorded] = useState<Round>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef<{ signature: string; id: string }>(null);
  const round = recorded && recorded.attempts >= game.round.attempts ? recorded : game.round;
  const guess = draft?.attempts === round.attempts ? draft.guess : startingGuess(puzzle, round);
  const ready = guess.every(Boolean);
  const change = (next: string[]) => setDraft({ attempts: round.attempts, guess: next });

  async function submit() {
    if (!ready || busy || round.status !== 'playing') return;
    setBusy(true);
    setError('');
    try {
      const signature = JSON.stringify([round.attempts, guess]);
      if (pending.current?.signature !== signature) pending.current = { signature, id: window.crypto.randomUUID() };
      const result = await api<Round>(`games/${puzzle.game}/attempts`, {
        method: 'POST', body: JSON.stringify({ day, requestId: pending.current.id, expectedAttempts: round.attempts, guess })
      });
      setRecorded(result);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
      changed();
    }
  }

  return <>
    {round.status === 'playing' ? <>
      <section className="games-instructions">
        <div><h2>{gameNames[puzzle.game]}</h2>
          <p>{puzzle.game === 'handoff-order'
            ? `${puzzle.briefing} Use the clues to put the cards in the team’s requested order.`
            : puzzle.game === 'case-of-the-day' ? 'Open the files, pin one clue and make your case.' :
              'Choose one proposal from each team. The four proposals must match both target totals.'}</p></div>
        <p className="games-attempts" role="status">{round.attempts} of {attemptLimit} attempts used</p>
      </section>
      {puzzle.game === 'case-of-the-day' ? <CaseBoard puzzle={puzzle} guess={guess} change={change} disabled={busy} /> :
        puzzle.game === 'handoff-order' ? <HandoffBoard puzzle={puzzle} order={guess} change={change} disabled={busy} /> :
        <MixBoard puzzle={puzzle} choices={guess} change={change} disabled={busy} />}
      <div className="games-submit">
        <button className="button primary" disabled={busy || !ready} onClick={() => void submit()}>
          <Check size={17} aria-hidden="true" />{busy ? 'Checking…' : puzzle.game === 'case-of-the-day' ? 'Submit conclusion' : puzzle.game === 'handoff-order' ? 'Check order' : 'Check mix'}
        </button>
        <p className="muted">A first-try solve earns 1,000 points. Each extra attempt costs 150.</p>
      </div>
      {error && <p className="dialog-error" role="alert">{error}</p>}
    </> : <FinishedRound puzzle={puzzle} round={round} day={day} limit={attemptLimit} shareToFeed={shareToFeed} />}
    {round.guesses.length > 0 && <section className="card content-card games-feedback">
      <h3>Attempt history</h3>
      <ol>{[...round.guesses].reverse().map((entry) => <li key={entry.number}>
        <span>Attempt {entry.number}</span><strong>{feedbackLabel(entry, puzzle)}</strong>
      </li>)}</ol>
    </section>}
  </>;
}
