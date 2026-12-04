'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowUpRight, ClipboardList } from 'lucide-react';
import { Dialog, Empty } from '../components';
import { useApiMutation, useApiResource } from '../api-resource';

const labels = {
  report:'Platform reports',post:'Posts',message:'Messages',claim:'Ownership claims',campaign:'Campaign approvals',
  job:'Job publication',group:'Groups',discussion:'Learning discussions',support:'Support and appeals'
} as const;
const statuses = { active:'All active',open:'Unassigned',in_review:'Assigned',resolved:'Resolved',all:'All cases' };
const decisions = { dismiss:'Dismiss report',hide:'Hide item',restore:'Restore visibility or access',suspend:'Suspend member',
  approve:'Approve',reject:'Decline',changes:'Request changes',respond:'Send response',complete:'Complete follow-up' };

type Source = keyof typeof labels;
type Person = {id:string;name:string};
type Case = { key:string;source:Source;kind:string;targetId:string;title:string;reporter:string|null;reason:string;detail:string;
  createdAt:string;assigneeId:string|null;assignee:string|null;status:'open'|'in_review'|'resolved';priority:'normal'|'high'|'urgent';version:number };
type Result = { items:Pick<Case,'key'|'source'|'kind'|'title'|'reason'|'createdAt'|'assignee'|'priority'|'status'>[];
  more:boolean;assignees:Person[];sources:Source[] };
type Details = { item:Case;decisions:(keyof typeof decisions)[];assignees:Person[];
  campaign:{ id:number; objective:string; destination:string|null; hasImage:boolean } | null;
  history:{id:number;action:string;reason:string;createdAt:string;actor:string|null}[] };
const formatted = (value:string) => new Date(value).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
const readable = (value:string) => value.replaceAll('_',' ').replaceAll('-',' ');

export function OperationsView({ initial,initialCase }: { initial:Record<string,string>;initialCase:string }) {
  const [filters,setFilters] = useState(initial);
  const [people,setPeople] = useState<Person[]>([]);
  const [allowed,setAllowed] = useState<Source[]>([]);
  const [page,setPage] = useState(1);
  const [selected,setSelected] = useState(initialCase);
  const query = new URLSearchParams({ page:String(page) });
  for (const [key,value] of Object.entries(filters)) if (value) query.set(key,value);
  const { snapshot,refresh } = useApiResource<Result>('admin/cases?'+query,undefined,true);
  const data = snapshot && 'data' in snapshot ? snapshot.data : undefined;
  if (data && data.assignees!==people) {
    setPeople(data.assignees);
    setAllowed(data.sources);
  }
  const options = [
    { name:'source',label:'Case type', values:allowed.map((value) => [value,labels[value]]), any:'All types' },
    { name:'status',label:'Status',values:Object.entries(statuses), any:'' },
    { name:'priority',label:'Priority',values:[['normal','Normal'],['high','High'],['urgent','Urgent']],any:'All priorities' },
    { name:'age',label:'Age',values:[['day','Over 1 day'],['week','Over 7 days']],any:'Any age' },
    { name:'assignee',label:'Assignee',values:[['unassigned','Unassigned'],...people.map((person) => [person.id,person.name])],any:'Any assignee' },
    { name:'sort',label:'Sort',values:[['priority','Priority first'],['oldest','Oldest first']],any:'' }
  ];
  function changeFilter(name:string,value:string) {
    setFilters((previous) => ({ ...previous,[name]:value,...(name==='source' ? {kind:''} : {}) }));
    setPage(1);
  }
  return <div className="column-stack">
    <section className="card content-card admin-case-filters" aria-label="Filter operations cases">
      {options.map(({name,label,values,any}) => <label key={name}>{label}
        <select value={filters[name] || (name==='status' ? 'active' : name==='sort' ? 'priority' : '')} onChange={(event) => changeFilter(name,event.target.value)}>
          {any && <option value="">{any}</option>}{values.map(([value,text]) => <option value={value} key={value}>{text}</option>)}
        </select>
      </label>)}
      {filters.kind && <button className="button secondary compact" onClick={() => changeFilter('kind','')}>Clear {readable(filters.kind)} filter</button>}
    </section>
    {!snapshot && <p className="muted" role="status">Loading cases…</p>}
    {snapshot && 'error' in snapshot && <p className="form-error" role="alert">{snapshot.error} <button className="text-link" onClick={refresh}>Try again</button></p>}
    {data && !data.items.length && <Empty title="No cases match these filters" />}
    {!!data?.items.length && <section className="card content-card" aria-label="Operations cases">
      {data.items.map((item) => <article key={item.key} className="admin-row">
        <header><div><h3>{item.title}</h3><small>{labels[item.source]} · {readable(item.kind)} · {formatted(item.createdAt)}</small></div>
          <div className="admin-row-status"><span className="status violet">{statuses[item.status]}</span><span className="status">{item.priority}</span></div>
        </header>
        <p>{item.reason}<span className="muted"> · {item.assignee ?? 'Unassigned'}</span></p>
        <button className="button secondary compact" onClick={() => setSelected(item.key)}>Review case <ArrowUpRight size={15} /></button>
      </article>)}
    </section>}
    {(page>1 || data?.more) && <div className="button-row">
      <button className="button secondary compact" disabled={page===1} onClick={() => setPage(page-1)}>Previous</button>
      <button className="button secondary compact" disabled={!data?.more} onClick={() => setPage(page+1)}>Next</button>
    </div>}
    <ActivitySignals />
    {selected && <CaseDialog key={selected} caseKey={selected} close={() => setSelected('')} changed={refresh} />}
  </div>;
}

function ActivitySignals() {
  const [open,setOpen] = useState(false);
  const { snapshot } = useApiResource<{ signals:{id:string;name:string;signal:string;count:number}[] }>(open ? 'admin/review' : null);
  return <details className="card content-card" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>Activity signals</summary>
    {open && !snapshot && <p className="muted" role="status">Checking activity signals…</p>}
    {snapshot && 'error' in snapshot && <p className="form-error" role="alert">{snapshot.error}</p>}
    {snapshot && 'data' in snapshot && (!snapshot.data.signals.length ? <p className="muted">No recent activity signals.</p> :
      snapshot.data.signals.map((signal) => <article className="admin-row" key={signal.id+signal.signal}>
        <header><div><strong>{signal.name}</strong><p className="muted">{signal.signal}</p></div><span className="status">{signal.count}</span></header>
      </article>))}
  </details>;
}

function CaseDialog({ caseKey,close,changed }: { caseKey:string;close:()=>void;changed:()=>void }) {
  const path = 'admin/cases/'+encodeURIComponent(caseKey);
  const { snapshot,refresh } = useApiResource<Details>(path);
  const mutation = useApiMutation();
  const [entry,setEntry] = useState('');
  const data = snapshot && 'data' in snapshot ? snapshot.data : undefined;
  const item = data?.item;
  async function save(values:object) {
    if (!item || mutation.busy) return;
    const updated = await mutation.save(path,{ ...values,version:item.version },'PATCH');
    if (updated) setEntry('');
    refresh();
    changed();
  }
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const action = String(fields.get('action'));
    void save({ action:action==='note' || action==='reopen' ? action : 'resolve',
      decision:action,reason:entry,submittedAt:item?.createdAt });
  }
  const targetLink = item?.source==='report' ? ({
    job:'/jobs/',company:'/companies/',event:'/events/',
    course:'/learning/courses/',credential:'/credentials/'
  } as Record<string,string>)[item.kind] : undefined;
  return <Dialog title={item?.title ?? 'Review case'} close={close} error={mutation.error || (snapshot && 'error' in snapshot ? snapshot.error : '')}>
    {item && data ? <div className="column-stack">
      <div className="admin-case-evidence"><strong>{item.reason}</strong>
        <p className="muted">{labels[item.source]} · {item.reporter || 'Platform'} · {formatted(item.createdAt)}</p>
        {item.detail && <p className="body-copy">{item.detail}</p>}
        {targetLink && <Link className="text-link" href={targetLink+encodeURIComponent(item.targetId)} target="_blank" rel="noreferrer">Open reported item <ArrowUpRight size={15} /></Link>}
        {data.campaign?.hasImage && <img className="admin-campaign-image" src={`/api/admin/campaign-images/${data.campaign.id}`} alt="Campaign creative" />}
        {data.campaign && <p className="muted">Campaign objective · {data.campaign.objective}</p>}
      </div>
      {item.status!=='resolved' && <div className="admin-case-filters">
        <label>Assignee<select disabled={mutation.busy} value={item.assigneeId ?? ''} onChange={(event) => void save({ action:'assign',assignee:event.target.value || null })}>
          <option value="">Unassigned</option>{data.assignees.map(({id,name}) => <option key={id} value={id}>{name}</option>)}
        </select></label>
        <label>Priority<select disabled={mutation.busy} value={item.priority} onChange={(event) => void save({ action:'priority',priority:event.target.value })}>
          <option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option>
        </select></label>
      </div>}
      <form className="field-form" key={item.version} onSubmit={submit}>
        <label>{item.source==='support' && item.status!=='resolved' ? 'Note or response' : 'Note or decision reason'}
          <textarea rows={3} required minLength={3} maxLength={500} value={entry} onChange={(event) => setEntry(event.target.value)} />
        </label>
        <div className="button-row">
          <select name="action" aria-label="Case action" disabled={mutation.busy}>
            <option value="note">Add internal note</option>
            {item.status==='resolved' && <option value="reopen">Reopen case</option>}
            {data.decisions.map((decision) => <option key={decision} value={decision}>{decisions[decision]}</option>)}
          </select>
          <button className="button primary compact" disabled={mutation.busy || entry.trim().length<3}>Save action</button>
        </div>
      </form>
      <section className="admin-case-history"><h3><ClipboardList size={17} /> Case activity</h3>
        {data.history.length ? <ol>{data.history.map((event) => <li key={event.id}>
          <strong>{event.actor ?? 'Former staff'} · {readable(event.action)}</strong>
          <time className="muted" dateTime={event.createdAt}>{formatted(event.createdAt)}</time>
          <p>{event.reason}</p>
        </li>)}</ol> : <p className="muted">No case activity yet.</p>}
      </section>
    </div> : !snapshot ? <p className="muted">Loading case…</p> : <button className="button secondary" onClick={refresh}>Try again</button>}
  </Dialog>;
}
