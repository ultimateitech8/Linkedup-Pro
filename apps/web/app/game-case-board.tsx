'use client';

import { useState } from 'react';
import { Activity, Check, FileText, MessageSquare, NotebookPen, Pin } from 'lucide-react';
import type { CasePuzzle } from './games-data';

const icons = { Chat: MessageSquare, File: FileText, Log: Activity, Note: NotebookPen };

export function CaseBoard({ puzzle, guess, change, disabled }: {
  puzzle: CasePuzzle; guess: string[]; change: (guess: string[]) => void; disabled: boolean;
}) {
  const [activeId, setActiveId] = useState(puzzle.evidence[0].id);
  const [read, setRead] = useState<string[]>([puzzle.evidence[0].id]);
  const active = puzzle.evidence.find((item) => item.id===activeId) ?? puzzle.evidence[0];
  const Icon = icons[active.kind];
  const pinned = puzzle.evidence.find((item) => item.id===guess[1]);
  return <div className="case-board">
    <article className="case-brief">
      <h3>{puzzle.title}</h3><p>{puzzle.briefing}</p>
    </article>
    <div className="case-files">
      <section className="card content-card case-index" aria-labelledby="case-evidence-heading">
        <h3 id="case-evidence-heading">Evidence</h3>
        {puzzle.evidence.map((item) => {
          const FileIcon = icons[item.kind];
          return <button type="button" className="case-file" key={item.id} aria-pressed={item.id===activeId} onClick={() => {
            setActiveId(item.id);
            setRead((previous) => previous.includes(item.id) ? previous : [...previous,item.id]);
          }}><FileIcon size={18} aria-hidden="true" /><span><small>{item.kind}</small><strong>{item.title}</strong></span>
            {item.id===guess[1] ? <Pin size={15} aria-label="Pinned" /> : read.includes(item.id) && <Check size={15} aria-label="Read" />}
          </button>;
        })}
      </section>
      <article className="card content-card case-exhibit">
        <div className="case-exhibit-heading"><span><Icon size={19} aria-hidden="true" /></span><div><small>{active.kind}</small><h3>{active.title}</h3></div></div>
        <blockquote key={active.id}>{active.body}</blockquote>
        <button type="button" className="button secondary compact" disabled={disabled} aria-pressed={active.id===guess[1]}
          onClick={() => change([guess[0],active.id===guess[1] ? '' : active.id])}><Pin size={16} aria-hidden="true" />
          {active.id===guess[1] ? 'Pinned as evidence' : 'Pin as evidence'}
        </button>
      </article>
    </div>
    <fieldset className="card case-conclusions" disabled={disabled}>
      <legend>What happened?</legend>
      {puzzle.conclusions.map((cause) => <label key={cause.id} className="case-choice">
        <input type="radio" name="case-conclusion" checked={guess[0]===cause.id} onChange={() => change([cause.id,guess[1]])} />
        {cause.label}
      </label>)}
      <p className="muted" role="status">{pinned ? `Evidence pinned · ${pinned.title}` : 'Pin the evidence that supports your conclusion.'}</p>
    </fieldset>
  </div>;
}
