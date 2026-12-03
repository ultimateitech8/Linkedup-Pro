'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useApiMutation, useApiResource } from './api-resource';
import { Dialog } from './components';
import { day } from './data';
import { companyPath } from './public-data';

type OwnershipClaim = { id: number; companyId: number; company: string; slug: string; claimant: string; email: string; owner: string;
  domain: string; explanation: string; proofAt: string; ownerChanged: boolean };
type Duplicate = { reviewKey: string; kind: 'name' | 'domain'; key: string; total: number;
  pages: { id: number; name: string; slug: string }[] };

export function CompanyIdentityReview() {
  const path = 'admin/company-identity';
  const { snapshot, refresh } = useApiResource<{ claims: OwnershipClaim[]; duplicates: Duplicate[] }>(path,undefined,true);
  const mutation = useApiMutation();
  const [decision, setDecision] = useState<{ claim: OwnershipClaim; approve: boolean }>();
  if (!snapshot) return <p className="muted" role="status">Loading company identity reviews…</p>;
  if ('error' in snapshot) return <p className="form-error" role="alert">{snapshot.error} <button className="text-link" onClick={refresh}>Try again</button></p>;
  const { claims, duplicates } = snapshot.data;
  return <>
    <section className="card content-card">
      <h2>Company ownership claims</h2>
      {!claims.length && <p className="muted">No ownership claims awaiting review.</p>}
      {claims.map((claim) => <article className="admin-row" key={claim.id}>
        <header><div><h3><Link className="text-link" href={companyPath(claim.companyId,claim.slug)}>{claim.company}</Link></h3>
          <small>{claim.claimant} · {claim.email} · Current owner {claim.owner}</small></div>
          <span className="status green">DNS proof {day(claim.proofAt)}</span></header>
        <p>{claim.domain} · {claim.explanation}</p>
        {claim.ownerChanged && <p className="muted">Ownership changed after this claim was submitted.</p>}
        <div className="button-row"><button className="button secondary compact" onClick={() => setDecision({claim,approve:false})}>Decline claim</button>
          <button className="button primary compact" disabled={claim.ownerChanged} onClick={() => setDecision({claim,approve:true})}>Approve ownership transfer</button></div>
      </article>)}
    </section>
    <section className="card content-card">
      <h2>Possible duplicate company pages</h2>
      {!duplicates.length && <p className="muted">No unreviewed company matches.</p>}
      {duplicates.map((match) => <article className="admin-row" key={match.reviewKey}>
        <header><div><h3>{match.kind==='name' ? 'Similar company name' : match.key}</h3><small>{match.total} pages</small></div></header>
        <div className="button-row">{match.pages.map((page) => <Link key={page.id} className="text-link" href={companyPath(page.id,page.slug)}>{page.name}</Link>)}</div>
        <button className="button secondary compact" disabled={mutation.busy} onClick={async () => {
          if (await mutation.save(`${path}/duplicates`,{ key: match.reviewKey },'PATCH')) refresh();
        }}>Mark reviewed</button>
      </article>)}
      {!decision && mutation.error && <p className="form-error" role="alert">{mutation.error}</p>}
    </section>
    {decision && <Dialog title={decision.approve ? 'Approve ownership transfer' : 'Decline ownership claim'} error={mutation.error} close={() => setDecision(undefined)}>
      <form className="field-form" onSubmit={async (event) => {
        event.preventDefault();
        const reason = new FormData(event.currentTarget).get('reason');
        if (await mutation.save(`${path}/claims/${decision.claim.id}`,{ approve: decision.approve, reason },'PATCH')) {
          setDecision(undefined); refresh();
        }
      }}>
        <p className="body-copy">{decision.approve ? `${decision.claim.claimant} will become the owner of ${decision.claim.company}.` :
          `${decision.claim.claimant} will receive the decision for ${decision.claim.company}.`}</p>
        <label>Reason<textarea name="reason" rows={3} minLength={3} maxLength={500} required /></label>
        <div className="dialog-footer"><button className="button primary" disabled={mutation.busy}>{decision.approve ? 'Transfer ownership' : 'Decline claim'}</button></div>
      </form>
    </Dialog>}
  </>;
}
