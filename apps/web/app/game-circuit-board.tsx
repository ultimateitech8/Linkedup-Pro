'use client';

import { useState, type CSSProperties } from 'react';
import { Check, Radio, RotateCw, Zap } from 'lucide-react';
import { api } from './data';
import { ShareGameResult } from './game-board';
import type { CircuitPuzzle, Game, Round } from './games-data';

const ports = [{ bit:1, side:'north' }, { bit:2, side:'east' }, { bit:4, side:'south' }, { bit:8, side:'west' }];

export function CircuitBoard({ game, puzzle, day, refresh, shareToFeed }: {
  game: Game; puzzle: CircuitPuzzle; day: string; refresh: () => void; shareToFeed: (text: string) => void;
}) {
  const [recorded, setRecorded] = useState<Round>();
  const [pending, setPending] = useState<number>();
  const [error, setError] = useState('');
  const round = recorded && (recorded.circuit?.moves ?? 0) >= (game.round.circuit?.moves ?? 0) ? recorded : game.round;
  const { tiles, moves, powered } = round.circuit ?? { tiles:puzzle.tiles, moves:0, powered:[puzzle.source] };
  const solved = round.status==='solved';
  const lit = puzzle.terminals.filter((tile) => powered.includes(tile)).length;

  async function rotate(index: number) {
    if (pending !== undefined || solved) return;
    setPending(index);
    setError('');
    try {
      const result = await api<Round>('games/circuit-shift/rotate',{
        method:'POST', body:JSON.stringify({ day,index,expectedMoves:moves })
      });
      setRecorded(result);
      if (result.status==='solved') refresh();
    } catch (failure) {
      setError((failure as Error).message);
      refresh();
    } finally { setPending(undefined); }
  }

  return <div className="circuit-layout">
    <section className="circuit-stage" aria-labelledby="circuit-title">
      <div className="circuit-stage-heading"><span><Zap size={20} aria-hidden="true" /></span><div><h2 id="circuit-title">Restore the signal</h2>
        <p>Rotate the wires clockwise until every tile connects to the source.</p></div></div>
      <div className="circuit-grid" style={{ '--circuit-width': puzzle.size } as CSSProperties}>
        {tiles.map((mask,index) => {
          const isSource = index===puzzle.source;
          const terminal = puzzle.terminals.indexOf(index);
          const fixed = isSource || terminal>=0 || mask===15;
          const order = powered.indexOf(index);
          const label = [isSource ? 'Power source' : terminal>=0 ? `Terminal ${terminal+1}` : fixed ? 'Fixed wire' : 'Rotate wire',
            `row ${Math.floor(index/puzzle.size)+1}`, `column ${index%puzzle.size+1}`,
            `ports ${ports.filter(({ bit }) => mask & bit).map(({ side }) => side).join(' and ')}`,
            order>=0 ? 'powered' : 'unpowered'].join(', ');
          const art = <span className="circuit-wire" aria-hidden="true">{ports.map(({ bit,side }) => (mask & bit) ? <i key={side} className={`circuit-wire-${side}`} /> : null)}
            <span className="circuit-node">{isSource ? <Zap size={17} /> : terminal>=0 ? <Radio size={16} /> : <span />}</span></span>;
          const props = { className:'circuit-tile', 'data-powered':order>=0, 'data-terminal':terminal>=0,
            'data-source':isSource, style:{ '--signal-delay': `${Math.min(order, 10)*35}ms` } as CSSProperties };
          return fixed || solved ? <div key={index} {...props} role="img" aria-label={label}>{art}</div> :
            <button key={index} {...props} type="button" aria-label={label} aria-disabled={pending!==undefined}
              data-turning={pending===index} onClick={() => void rotate(index)}>{art}</button>;
        })}
      </div>
    </section>
    <section className="card content-card circuit-score" aria-label="Circuit progress">
      <dl className="circuit-totals" role="status"><div><dt>Moves</dt><dd>{moves}</dd></div>
        <div><dt>Terminals powered</dt><dd>{lit} / {puzzle.terminals.length}</dd></div></dl>
      {solved ? <><h3><Check size={19} aria-hidden="true" /> Circuit complete</h3>
        <ShareGameResult result={{ day,score:round.score,attempts:round.attempts,status:round.status,moves }}
          game="circuit-shift" limit={1} shareToFeed={shareToFeed} /></> :
        <p className="circuit-hint"><RotateCw size={18} aria-hidden="true" />The source and terminals stay fixed. Close every open wire end to finish.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </section>
  </div>;
}
