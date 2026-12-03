'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Bell, Check, ChevronRight, Diamond, Flame, KeyRound, Leaf, MessageSquareText, Moon, Search, Shell, Star, Trophy, UserRoundPlus, UsersRound, Crown } from 'lucide-react';
import { useApiMutation, useApiResource } from './api-resource';
import { Avatar, Dialog } from './components';
import { splitMatchHref } from './games-data';

type Partner = { id:string; name:string; image:string | null };
type MatchStatus = 'invited' | 'playing' | 'solved' | 'failed' | 'declined' | 'cancelled';
type Preview = { id:number; partner:Partner; status:MatchStatus; keeper:boolean; hintsSent:number };
type Matches = { matches:Preview[]; hintLimit:number; attemptLimit:number };
type Hint = { id:string; text:string };
const icons = { key:KeyRound, moon:Moon, star:Star, leaf:Leaf, flame:Flame, shell:Shell, crown:Crown, diamond:Diamond, bell:Bell };
type Tile = { id:string; row:number; column:number; symbol:keyof typeof icons };
type Match = Omit<Preview,'hintsSent'> & { partnerAvailable:boolean; hints:Hint[]; hintChoices?:Hint[]; tiles?:Tile[];
  guesses:{ tiles:string[]; matching:number }[]; solution?:string[] };
const path = 'games/split-clues';
const statusLabels = { invited:'Invited', playing:'In play', solved:'Solved', failed:'Attempts used', declined:'Declined', cancelled:'Cancelled' };
const rowLabels = ['Top','Middle','Bottom'];
const columnLabels = ['Left','Middle','Right'];

function InvitePartner({ close, invited }: { close: () => void; invited:(id:number) => void }) {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const { snapshot, refresh } = useApiResource<Partner[]>(`${path}/players?q=${encodeURIComponent(search)}`);
  const mutation = useApiMutation();
  return <Dialog title="Invite a connection" close={close} error={mutation.error}>
    <form className="field-form split-search" onSubmit={(event) => { event.preventDefault(); setSearch(query.trim()); }}>
      <label>Find a connection<input type="search" maxLength={100} value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      <button className="button secondary"><Search size={16} aria-hidden="true" /> Search</button>
    </form>
    {!snapshot && <p className="muted" role="status">Loading connections…</p>}
    {snapshot && 'error' in snapshot && <p className="form-error" role="alert">{snapshot.error} <button className="text-link" onClick={refresh}>Try again</button></p>}
    {snapshot && 'data' in snapshot && (snapshot.data.length===0 ? <p className="muted">{search ? 'No connections match your search.' : 'Connect with someone before starting a match.'}</p> :
      <ul className="split-players">{snapshot.data.map((person) => <li key={person.id}>
        <Avatar person={person} size={36} /><strong>{person.name}</strong>
        <button type="button" className="button secondary compact" disabled={mutation.busy} aria-label={`Invite ${person.name}`}
          onClick={async () => { const match = await mutation.save<{id:number}>(path,{ partnerId:person.id }); if (match) invited(match.id); }}>
          Invite</button>
      </li>)}</ul>)}
  </Dialog>;
}

function TileGrid({ tiles, choices, toggle, finished }: { tiles:Tile[]; choices:string[]; toggle?:(tile:Tile) => void; finished:boolean }) {
  return <div className="split-tiles" aria-label={finished ? 'Solution board' : 'Tile board'} role="group">
    <span />{columnLabels.map((column) => <span className="split-axis" key={column}>{column}</span>)}
    {rowLabels.map((row,rowIndex) => <div key={row} className="split-tile-row">
      <span className="split-axis">{row}</span>
      {tiles.filter((tile) => tile.row===rowIndex).map((tile) => {
        const Icon = icons[tile.symbol];
        const selected = choices.includes(tile.id);
        const label = `${row} row, ${columnLabels[tile.column].toLowerCase()} column, ${tile.symbol}`;
        const content = <><Icon size={22} aria-hidden="true" /><span>{tile.symbol}</span></>;
        return finished ? <div role="img" className="split-tile" data-selected={selected} key={tile.id}
          aria-label={selected ? `${label}, solution` : label}>{content}</div> :
          <button type="button" className="split-tile" data-selected={selected} aria-pressed={selected}
            aria-label={label} key={tile.id} onClick={() => toggle?.(tile)}>{content}</button>;
      })}
    </div>)}
  </div>;
}

function MatchRound({ match, hintLimit, attemptLimit, changed, shareToFeed }: {
  match:Match; hintLimit:number; attemptLimit:number; changed:() => void; shareToFeed:(text:string) => void;
}) {
  const mutation = useApiMutation();
  const [choices, setChoices] = useState(['','','']);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const { status } = match;
  const open = status==='playing';
  const completed = status==='solved' || status==='failed';
  const tiles = match.tiles ?? [];
  const ready = choices.every(Boolean) && new Set(choices.map((id) => tiles.find((tile) => tile.id===id)?.column)).size===3;
  async function act(body: object) {
    if (await mutation.save(`${path}/${match.id}`,body,'PATCH')) changed();
  }

  return <div className="split-round">
    <div className="card content-card split-round-header">
      <Avatar person={match.partner} size={44} /><div><h3>{match.partner.name}</h3><p className="muted">You’re the {match.keeper ? 'clue keeper' : 'solver'}</p></div>
      <span className="status violet">{statusLabels[status]}</span>
    </div>
    {status==='invited' && <section className="card content-card split-section">
      <h3>{match.keeper ? 'Invitation sent' : 'You’ve been challenged'}</h3>
      <p className="muted">{match.keeper ? 'Your partner can accept whenever they’re ready.' : 'You’ll see the board. Your partner will send the clues.'}</p>
      {match.keeper ? <button className="text-link" disabled={mutation.busy} onClick={() => void act({ action:'cancel' })}>Cancel invitation</button> :
        <div className="button-row">
          <button className="button primary" disabled={mutation.busy || !match.partnerAvailable} onClick={() => void act({ action:'accept' })}>Accept challenge</button>
          <button className="button secondary" disabled={mutation.busy} onClick={() => void act({ action:'decline' })}>Decline</button>
        </div>}
    </section>}
    {open && <section className="card content-card split-section">
      <h3>{match.keeper ? 'Choose your hints' : 'Find the three tiles'}</h3>
      <p className="muted">{match.keeper ? `Pick the clues that give your partner the most information. You can send ${hintLimit} hints.` :
        'Choose one tile per row. Each column must be used once.'}</p>
      {match.keeper && <ul className="split-hints">
        {match.hintChoices?.map((hint) => {
          const sent = match.hints.some((item) => item.id===hint.id);
          return <li key={hint.id}><MessageSquareText size={18} aria-hidden="true" /><span>{hint.text}</span>
            {sent ? <span className="status green"><Check size={14} aria-hidden="true" /> Sent</span> :
              <button className="button secondary compact" disabled={mutation.busy || !match.partnerAvailable || match.hints.length>=hintLimit}
                aria-label={`Send hint. ${hint.text}`} onClick={() => void act({ action:'hint', hintId:hint.id })}>Send hint</button>}
          </li>;
        })}
      </ul>}
      {match.keeper ? <p className="muted" role="status">{match.hints.length} of {hintLimit} hints sent.</p> : <>
        <TileGrid tiles={tiles} choices={choices} finished={false} toggle={(tile) => setChoices((previous) =>
          previous.map((id,index) => index===tile.row ? id===tile.id ? '' : tile.id : id))} />
        <div className="split-received" role="status"><strong>Hints from {match.partner.name}</strong>
          {match.hints.length ? <ul>{match.hints.map((hint) => <li key={hint.id}>{hint.text}</li>)}</ul> : <p>Waiting for your partner’s first hint.</p>}
        </div>
        <div className="button-row">
          <button className="button primary" disabled={!ready || mutation.busy || !match.partnerAvailable || !match.hints.length}
            onClick={() => void act({ action:'guess',tiles:choices,expectedAttempts:match.guesses.length })}>Check tiles</button>
          <span className="muted">{match.guesses.length} of {attemptLimit} attempts used</span>
        </div>
      </>}
    </section>}
    {completed && <section className="card content-card split-section split-finish">
      <h3><Trophy size={20} aria-hidden="true" /> {status==='solved' ? 'You solved it together' : 'Here’s the route'}</h3>
      <TileGrid tiles={tiles} choices={match.solution ?? []} finished />
      {status==='solved' && <button type="button" className="button secondary" onClick={() => shareToFeed(
        `Linkedup Pro · Split Clues\nSolved together in ${match.guesses.length} ${match.guesses.length===1 ? 'try' : 'tries'}.`
      )}>Share to feed</button>}
    </section>}
    {(open || completed) && match.guesses.length>0 && <section className="card content-card games-feedback"><h3>Attempts</h3>
      <ol>{match.guesses.map((guess,index) => <li key={index}><span>Attempt {index+1}</span><strong>{guess.matching} of 3 in place</strong></li>)}</ol>
    </section>}
    {!match.partnerAvailable && (open || status==='invited') && <p className="muted">An active connection is required to continue this match.</p>}
    {(status==='declined' || status==='cancelled') && <p className="muted">This match was {status}.</p>}
    {mutation.error && <p className="form-error" role="alert">{mutation.error}</p>}
    {open && <button type="button" className="text-link split-end" onClick={() => setConfirmCancel(true)}>End match</button>}
    {confirmCancel && <Dialog title="End this match?" close={() => setConfirmCancel(false)} error={mutation.error}>
      <p className="body-copy">Your partner will see the match as cancelled.</p>
      <div className="dialog-footer"><button className="button secondary" onClick={() => setConfirmCancel(false)}>Keep playing</button>
        <button className="button primary" disabled={mutation.busy} onClick={async () => {
          if (await mutation.save(`${path}/${match.id}`,{ action:'cancel' },'PATCH')) { setConfirmCancel(false); changed(); }
        }}>End match</button></div>
    </Dialog>}
  </div>;
}

export function SplitClues({ matchId, shareToFeed }: { matchId?:number; shareToFeed:(text:string) => void }) {
  const router = useRouter();
  const [inviting, setInviting] = useState(false);
  const { snapshot, refresh } = useApiResource<Matches>(path,undefined,true);
  const { snapshot: round, refresh: refreshRound } = useApiResource<Match>(matchId ? `${path}/${matchId}` : null,undefined,true);
  const data = snapshot && 'data' in snapshot ? snapshot.data : undefined;
  const match = round && 'data' in round ? round.data : undefined;
  return <div className="split-workspace">
    <div className="split-intro"><span><UsersRound size={27} aria-hidden="true" /></span>
      <div><h2>Split Clues</h2><p>One of you sees the clues. The other sees the board. Take turns whenever you’re ready.</p></div>
      <button className="button primary" onClick={() => setInviting(true)}><UserRoundPlus size={18} aria-hidden="true" /> Invite a connection</button>
    </div>
    <div className="split-layout">
      <section className="card content-card split-match-list" aria-labelledby="split-matches-heading">
        <h3 id="split-matches-heading">Your matches</h3>
        {!snapshot && <p className="muted" role="status">Loading matches…</p>}
        {snapshot && 'error' in snapshot && <p className="form-error" role="alert">{snapshot.error} <button className="text-link" onClick={refresh}>Try again</button></p>}
        {data && !data.matches.length && <p className="muted">Invite a connection to start your first match.</p>}
        {data?.matches.map((item) => <Link className="split-match-item" key={item.id} href={splitMatchHref(item.id)} scroll={false}
          aria-current={matchId===item.id ? 'page' : undefined}><Avatar person={item.partner} size={34} />
          <span><strong>{item.partner.name}</strong><small>{item.status==='invited' && !item.keeper ? 'Invitation received' : statusLabels[item.status]}</small></span>
          <ChevronRight size={16} aria-hidden="true" /></Link>)}
      </section>
      {matchId && !round && <p className="muted" role="status">Loading the match…</p>}
      {round && 'error' in round && <p className="form-error" role="alert">{round.error} <button className="text-link" onClick={refreshRound}>Try again</button></p>}
      {match && data && <MatchRound key={match.id} match={match} hintLimit={data.hintLimit} attemptLimit={data.attemptLimit} shareToFeed={shareToFeed}
        changed={() => { refresh(); refreshRound(); }} />}
    </div>
    {inviting && <InvitePartner close={() => setInviting(false)} invited={(id) => {
      setInviting(false); refresh(); refreshRound(); router.push(splitMatchHref(id),{ scroll:false });
    }} />}
  </div>;
}
