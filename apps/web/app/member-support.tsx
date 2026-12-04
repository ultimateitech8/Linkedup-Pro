'use client';

import { useState } from 'react';
import { useApiMutation, useApiResource } from './api-resource';

type Ticket = { id:number;subject:string;body:string;appeal:number|null;createdAt:string;resolvedAt:string|null;response:string|null };
type Decision = { id:number;action:string;targetType:string;reason:string;createdAt:string };
type Support = { tickets:Ticket[];decisions:Decision[] };
const format = (value:string) => new Date(value).toLocaleDateString(undefined,{dateStyle:'medium'});

export function MemberSupport() {
  const { snapshot,refresh } = useApiResource<Support>('support',undefined,true);
  const mutation = useApiMutation();
  const [appeal,setAppeal] = useState<number>();
  const [confirmation,setConfirmation] = useState('');
  const data = snapshot && 'data' in snapshot ? snapshot.data : undefined;
  return <section className="card content-card column-stack" id="support">
    <h2>Support and appeals</h2>
    {snapshot && 'error' in snapshot && <p className="form-error" role="alert">{snapshot.error}</p>}
    {data && <>
      {!!data.decisions.length && <div><h3>Moderation decisions</h3>
        {data.decisions.map((decision) => <article className="admin-row" key={decision.id}>
          <header><strong>{decision.targetType} · {decision.action.replaceAll('-',' ')}</strong><small>{format(decision.createdAt)}</small></header>
          <p>{decision.reason}</p>
          {data.tickets.some((ticket) => ticket.appeal===decision.id) ? <small>Appeal submitted</small> :
            <button type="button" className="button secondary compact" onClick={() => { setAppeal(decision.id);setConfirmation(''); }}>Appeal decision</button>}
        </article>)}
      </div>}
      <form className="field-form" key={appeal ?? 'new'} onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        if (await mutation.save('support',{ subject:fields.get('subject'),body:fields.get('body'),appeal })) {
          form.reset();setConfirmation(appeal ? 'Appeal submitted.' : 'Support request submitted.');setAppeal(undefined);refresh();
        }
      }}>
        <h3>{appeal ? 'Submit an appeal' : 'Contact support'}</h3>
        <label>Subject<input name="subject" required minLength={3} maxLength={120}
          defaultValue={appeal ? `Appeal decision #${appeal}` : ''} /></label>
        <label>{appeal ? 'Why should we review the decision?' : 'How can we help?'}
          <textarea name="body" required minLength={10} maxLength={2000} rows={4} />
        </label>
        <div className="button-row"><button className="button primary compact" disabled={mutation.busy}>{appeal ? 'Send appeal' : 'Send request'}</button>
          {appeal && <button className="button secondary compact" type="button" onClick={() => setAppeal(undefined)}>Cancel appeal</button>}</div>
        {mutation.error && <p className="form-error" role="alert">{mutation.error}</p>}
      </form>
      {confirmation && <p className="form-status" role="status">{confirmation}</p>}
      <div><h3>Your requests</h3>
        {!data.tickets.length && <p className="muted">You have no support requests yet.</p>}
        {data.tickets.map((ticket) => <article className="admin-row" key={ticket.id}>
          <header><strong>{ticket.subject}</strong><small>{format(ticket.createdAt)} · {ticket.resolvedAt ? 'Answered' : 'Awaiting review'}</small></header>
          <p>{ticket.body}</p>
          {ticket.response && <p className="admin-case-evidence">{ticket.response}</p>}
        </article>)}
      </div>
    </>}
  </section>;
}
