'use client';

import { useEffect, useState } from 'react';
import { Clock3, Flame, Gamepad2, Medal, RefreshCw, Trophy } from 'lucide-react';
import { useApiMutation, useApiResource } from './api-resource';
import { Avatar, Empty } from './components';
import { PlayGame, ShareGameResult } from './game-board';
import { formatScore, gameHref, gameNames, puzzleDate, type Game, type GameId, type GameTab, type Leaderboard, type Today } from './games-data';
import { FilterTabs } from './views';

const tabs = { play: 'Play', stats: 'Stats', leaderboard: 'Leaderboard' } as const;
type Location = { game: GameId; tab: GameTab };
type ShareToFeed = (text: string) => void;

function readLocation(): Location {
  const params = new URLSearchParams(window.location.hash.split('?')[1]);
  const tab = params.get('tab');
  return { game: params.get('game') === 'portfolio-mix' ? 'portfolio-mix' : 'handoff-order',
    tab: tab === 'stats' || tab === 'leaderboard' ? tab : 'play' };
}

function ResetClock({ resetAt, refresh }: { resetAt: string; refresh: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const left = Math.max(0, Math.ceil((Date.parse(resetAt) - now) / 1000));
  const values = [Math.floor(left / 3600), Math.floor(left % 3600 / 60), left % 60].map((value) => String(value).padStart(2, '0'));
  return <div className="games-clock"><Clock3 size={17} aria-hidden="true" />
    {left > 0 ? <span>Next puzzles in <strong aria-label={`${values[0]} hours ${values[1]} minutes ${values[2]} seconds`}>{values.join(':')}</strong></span> :
      <button type="button" className="text-link" onClick={refresh}>Load the new puzzles</button>}
  </div>;
}

function GameStats({ game, attemptLimit, shareToFeed }: { game: Game; attemptLimit: number; shareToFeed: ShareToFeed }) {
  const { stats, history } = game;
  return <>
    <section className="card content-card games-stats"><h2>{gameNames[game.puzzle.game]} stats</h2>
      <dl className="games-stat-grid">
        <div><dt>Current streak</dt><dd>{stats.streak} {stats.streak === 1 ? 'day' : 'days'}</dd></div>
        <div><dt>Best streak</dt><dd>{stats.bestStreak} {stats.bestStreak === 1 ? 'day' : 'days'}</dd></div>
        <div><dt>Puzzles solved</dt><dd>{stats.wins} of {stats.finished}</dd></div>
        <div><dt>Average score</dt><dd>{stats.finished ? formatScore(stats.averageScore) : '—'}</dd></div>
      </dl>
      <p className="muted">Solve this puzzle on consecutive days to build a streak. Average score includes finished rounds.</p>
    </section>
    <section className="card content-card games-recent"><h2>Recent results</h2>
      {history.length ? <div className="games-results-list">{history.map((result) => <details key={result.day}>
        <summary><time dateTime={result.day}>{puzzleDate(result.day)}</time><span>{result.status === 'solved' ? 'Solved' : 'Attempts used'}</span>
          <strong>{formatScore(result.score)} pts</strong></summary>
        <ShareGameResult result={result} game={game.puzzle.game} limit={attemptLimit} shareToFeed={shareToFeed} />
      </details>)}</div> : <p className="muted">Finish a round to see a result here.</p>}
    </section>
  </>;
}

function NetworkLeaderboard({ game, today, changed }: { game: Game; today: Today; changed: () => void }) {
  const [visibility, setVisibility] = useState<boolean>();
  const { save, busy, error } = useApiMutation();
  const { snapshot, refresh } = useApiResource<Leaderboard>(`games/${game.puzzle.game}/leaderboard?day=${today.day}`, undefined, true);
  const entries = snapshot && 'data' in snapshot ? snapshot.data.entries : undefined;
  const sharing = visibility ?? today.shareScores;
  useEffect(() => {
    if (!busy && visibility === today.shareScores) setVisibility(undefined);
  }, [busy, visibility, today.shareScores]);
  return <>
    <section className="card content-card games-ranking">
      <div className="games-ranking-heading"><span><Medal size={23} aria-hidden="true" /></span>
        <div><h2>Network leaderboard</h2><p className="muted">{gameNames[game.puzzle.game]} · {puzzleDate(today.day)}</p></div>
        <button className="icon-btn" type="button" onClick={refresh} title="Refresh leaderboard" aria-label="Refresh leaderboard"><RefreshCw size={18} /></button>
      </div>
      <label className="games-visibility"><input type="checkbox" checked={sharing} disabled={busy}
        onChange={async (event) => {
          const shareScores = event.target.checked;
          setVisibility(shareScores);
          const result = await save<{ shareScores: boolean }>('games/sharing', { shareScores }, 'PATCH');
          if (!result) setVisibility(undefined);
          else { refresh(); changed(); }
        }} /> Show my scores to connections</label>
      <p className="muted">Your accepted connections appear here when they share their scores.</p>
      {error && <p className="dialog-error" role="alert">{error}</p>}
      {!snapshot && <p className="muted" role="status">Loading scores…</p>}
      {snapshot && 'error' in snapshot && <div className="games-load-error"><p role="alert">{snapshot.error}</p>
        <button className="button secondary" onClick={refresh}>Try again</button></div>}
      {entries && (entries.length ? <ol className="games-rank-list">
        {entries.map((entry) => <li key={entry.id} className={entry.mine ? 'games-rank-mine' : ''}>
          <span className="games-rank-number" aria-label={`Rank ${entry.rank}`}>{entry.rank}</span>
          <Avatar size={36} person={entry} />
          <div className="games-rank-member"><strong>{entry.name}{entry.mine && ' (you)'}</strong>
            <span>{entry.attempts} {entry.attempts === 1 ? 'attempt' : 'attempts'}{entry.mine && !sharing && ' · Only you can see your score'}</span></div>
          <strong className="games-rank-score">{formatScore(entry.score)} pts</strong>
        </li>)}
      </ol> : <Empty title="No scores yet">Solve today’s puzzle to see your score here.</Empty>)}
    </section>
  </>;
}

export function GamesView({ shareToFeed }: { shareToFeed: ShareToFeed }) {
  const [location, setLocation] = useState<Location>({ game: 'handoff-order', tab: 'play' });
  const { snapshot, refresh } = useApiResource<Today>('games', undefined, true);
  const today = snapshot && 'data' in snapshot ? snapshot.data : undefined;
  const game = today?.games.find((entry) => entry.puzzle.game === location.game);
  useEffect(() => {
    const update = () => {
      if (window.location.hash.split('?')[0] === '#games') setLocation(readLocation());
    };
    update();
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);

  return <div className="games-workspace">
    <header className="games-banner">
      <div><h1>Daily Games</h1><p>Solve a puzzle and compare scores with your connections.</p></div>
      <Gamepad2 size={83} strokeWidth={1.35} aria-hidden="true" />
    </header>

    {today && <div className="games-daily-bar"><p><time dateTime={today.day}>{puzzleDate(today.day)}</time> · Daily challenge</p>
      <ResetClock key={today.day} resetAt={today.resetAt} refresh={refresh} /></div>}

    <div className="games-navigation">
      <nav className="games-picker" aria-label="Choose a puzzle">
        {(Object.keys(gameNames) as GameId[]).map((id) => <a key={id} className="games-picker-link"
          href={gameHref(id, location.tab)} aria-current={location.game === id ? 'page' : undefined}
        >{gameNames[id]}{today?.games.find(({ puzzle }) => puzzle.game === id)?.round.status === 'solved' && <Trophy size={16} aria-label="Solved today" />}</a>)}
      </nav>
      <FilterTabs values={Object.values(tabs)} current={tabs[location.tab]} change={(label) => {
        const tab = (Object.keys(tabs) as GameTab[]).find((key) => tabs[key] === label) ?? 'play';
        window.location.hash = gameHref(location.game, tab);
      }} />
    </div>

    {!snapshot && <p className="muted" role="status">Loading today’s puzzles…</p>}
    {snapshot && 'error' in snapshot && <div className="card content-card games-load-error"><p role="alert">{snapshot.error}</p>
      <button className="button secondary" onClick={refresh}>Try again</button></div>}
    {game && today && <>
      {game.stats.streak > 0 && location.tab === 'play' && <p className="games-streak"><Flame size={17} aria-hidden="true" />
        {game.stats.streak} {game.stats.streak === 1 ? 'day' : 'days'} in a row</p>}
      {location.tab === 'play' && <PlayGame key={`${today.day}/${game.puzzle.game}`}
        game={game} day={today.day} attemptLimit={today.attemptLimit} changed={refresh} shareToFeed={shareToFeed} />}
      {location.tab === 'stats' && <GameStats key={game.puzzle.game} game={game} attemptLimit={today.attemptLimit} shareToFeed={shareToFeed} />}
      {location.tab === 'leaderboard' && <NetworkLeaderboard key={`${today.day}/${game.puzzle.game}`} game={game} today={today} changed={refresh} />}
    </>}
  </div>;
}
