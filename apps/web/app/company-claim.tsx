'use client';

import { useState } from 'react';
import { useApiMutation, useApiResource } from './api-resource';
import { Dialog } from './components';
import { day } from './data';

type ClaimStatus = { claim: {
  status: 'proof' | 'review' | 'approved' | 'declined'; domain: string; website: string; expired: boolean;
  record: string | null; value: string | null; expiresAt: string; decisionNote: string | null;
} | null };

export function CompanyClaimDialog({ companyId, website, close }: { companyId: number; website?: string | null; close: () => void }) {
  const path = `companies/${companyId}/ownership-claim`;
  const { snapshot, refresh } = useApiResource<ClaimStatus>(path);
  const mutation = useApiMutation();
  const [updated, setUpdated] = useState<ClaimStatus>();
  const [editing, setEditing] = useState(false);
  const status = updated ?? (snapshot && 'data' in snapshot ? snapshot.data : undefined);
  const claim = status?.claim;
  const waiting = claim?.status==='review';
  const proof = claim?.status==='proof' && !claim.expired && !editing;

  return <Dialog title="Claim this company" close={close} error={mutation.error}>
    {!status && (!snapshot ? <p role="status">Loading ownership claim…</p> : 'error' in snapshot &&
      <p role="alert">{snapshot.error} <button className="text-link" onClick={refresh}>Try again</button></p>)}
    {waiting && <p className="body-copy">Domain proof received. The current owner has been notified and the claim is awaiting platform review.</p>}
    {claim?.status==='approved' && <p className="body-copy">This ownership claim was approved.</p>}
    {proof && <div className="field-form">
      <p className="body-copy">Add this TXT record for {claim.domain} by {day(claim.expiresAt)} to submit the claim for review.</p>
      <label>TXT name<input readOnly value={claim.record ?? ''} onFocus={(event) => event.currentTarget.select()} /></label>
      <label>TXT value<input readOnly value={claim.value ?? ''} onFocus={(event) => event.currentTarget.select()} /></label>
      <div className="button-row"><button className="button primary" disabled={mutation.busy} onClick={async () => {
        const result = await mutation.save<ClaimStatus>(`${path}/confirm`,{});
        if (result) setUpdated(result);
      }}>Verify domain and submit</button>
      <button className="text-link" type="button" onClick={() => setEditing(true)}>Review claim details</button></div>
    </div>}
    {status && !waiting && !proof && claim?.status!=='approved' && <form className="field-form" onSubmit={async (event) => {
      event.preventDefault();
      const result = await mutation.save<ClaimStatus>(path,Object.fromEntries(new FormData(event.currentTarget)));
      if (result) { setUpdated(result); setEditing(false); }
    }}>
      {claim?.status==='declined' && <p className="body-copy">Previous claim declined. {claim.decisionNote}</p>}
      {claim?.expired && claim.status==='proof' && <p className="body-copy">The previous DNS record expired. Generate a new one to continue.</p>}
      <label>Official website<input type="url" name="website" defaultValue={website ?? claim?.website ?? ''} readOnly={Boolean(website)} required /></label>
      <label>Your role and reason for claiming<textarea name="explanation" minLength={10} maxLength={1500} rows={4} required /></label>
      <div className="dialog-footer"><button className="button primary" disabled={mutation.busy}>Generate ownership DNS record</button></div>
    </form>}
  </Dialog>;
}
