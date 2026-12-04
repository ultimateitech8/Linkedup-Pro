import { randomBytes } from 'node:crypto';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { db } from './database.js';
import { domainFor, requireCompanyTxtRecord } from './company-verification.js';
import { writePlatformAudit } from './platform-admin.js';
import { notifyMember } from './realtime.js';

type Claim = {
  id: number; status: 'proof' | 'review' | 'approved' | 'declined'; website: string; domain: string;
  challenge: string; expiresAt: Date; expired: boolean; decisionNote: string | null;
};
const claimFields = `id,status,website,domain,challenge,expires_at AS "expiresAt",expires_at<=now() AS expired,
  decision_note AS "decisionNote"`;
const recordName = (domain: string) => `_linkedup-claim.${domain}`;
const recordValue = (challenge: string) => `linkedup-ownership=${challenge}`;

async function claimTransaction<T>(operation: (client: PoolClient) => Promise<T>) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await operation(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function companyClaimStatus(company: number, member: string) {
  const { rows: [claim] } = await db.query<Claim>(`SELECT ${claimFields} FROM company_ownership_claims
    WHERE company_id=$1 AND claimant_id=$2 ORDER BY id DESC LIMIT 1`, [company,member]);
  if (!claim) return { claim: null };
  const { challenge, ...details } = claim;
  const showRecord = claim.status==='proof' && !claim.expired;
  return { claim: { ...details, record: showRecord ? recordName(claim.domain) : null,
    value: showRecord ? recordValue(challenge) : null } };
}

export async function startCompanyClaim(companyId: number, member: string, website: string, explanation: string) {
  await claimTransaction(async (client) => {
    const { rows: [company] } = await client.query<{ owner_id: string; website: string | null }>(`
      SELECT owner_id,website FROM professional_companies WHERE id=$1 FOR UPDATE`, [companyId]);
    if (!company || company.owner_id===member) throw new NotFoundException('This company is unavailable to claim.');
    const officialWebsite = company.website || website;
    const domain = domainFor(officialWebsite);
    if (!domain) throw new BadRequestException('Use the company’s official website with a public domain.');
    const { rows: [existing] } = await client.query<Claim & { original_owner_id: string }>(`SELECT ${claimFields},original_owner_id FROM company_ownership_claims
      WHERE company_id=$1 AND claimant_id=$2 AND status IN ('proof','review') FOR UPDATE`, [companyId,member]);
    if (existing?.status==='review') return;
    if (existing && !existing.expired && existing.domain===domain && existing.original_owner_id===company.owner_id) {
      await client.query('UPDATE company_ownership_claims SET explanation=$2 WHERE id=$1',[existing.id,explanation]);
      return;
    }
    const challenge = randomBytes(24).toString('base64url');
    if (existing) await client.query(`UPDATE company_ownership_claims SET original_owner_id=$2,website=$3,domain=$4,
      explanation=$5,challenge=$6,requested_at=now(),expires_at=now()+interval '7 days' WHERE id=$1`,
      [existing.id,company.owner_id,officialWebsite,domain,explanation,challenge]);
    else await client.query(`INSERT INTO company_ownership_claims(company_id,claimant_id,original_owner_id,website,domain,explanation,challenge,expires_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,now()+interval '7 days')`, [companyId,member,company.owner_id,officialWebsite,domain,explanation,challenge]);
  });
  return companyClaimStatus(companyId,member);
}

export async function confirmCompanyClaim(companyId: number, member: string) {
  const { claim } = await companyClaimStatus(companyId,member);
  if (claim?.status==='review') return { claim };
  if (claim?.status!=='proof' || !claim.record || !claim.value) throw new BadRequestException('Generate an ownership DNS record first.');
  await requireCompanyTxtRecord(claim.record,claim.value);
  const owner = await claimTransaction(async (client) => {
    const { rows: [company] } = await client.query<{ owner_id: string; website: string | null; name: string }>(`
      SELECT owner_id,website,name FROM professional_companies WHERE id=$1 FOR UPDATE`, [companyId]);
    if (!company || (company.website && domainFor(company.website)!==claim.domain))
      throw new ConflictException('The company website changed. Start a new claim for the current domain.');
    const confirmed = await client.query(`UPDATE company_ownership_claims SET status='review',proof_at=now()
      WHERE id=$1 AND claimant_id=$2 AND status='proof' AND expires_at>now() AND original_owner_id=$3
      AND 'linkedup-ownership='||challenge=$4`, [claim.id,member,company.owner_id,claim.value]);
    if (!confirmed.rowCount) throw new ConflictException('This ownership claim changed. Reopen the page to continue.');
    await client.query(`INSERT INTO notifications(user_id,message,category,company_id) VALUES($1,$2,'Companies',$3)`,
      [company.owner_id,`An ownership claim for ${company.name} is awaiting platform review.`,companyId]);
    return company.owner_id;
  });
  notifyMember(owner);
  return companyClaimStatus(companyId,member);
}

export async function companyIdentityQueue() {
  const [claims, duplicates] = await Promise.all([
    db.query(`SELECT claim.id,c.id AS "companyId",c.name AS company,c.slug,member.name AS claimant,
      member.email,owner.name AS owner,claim.domain,claim.website,claim.explanation,claim.proof_at AS "proofAt",
      (claim.original_owner_id<>c.owner_id) AS "ownerChanged"
      FROM company_ownership_claims claim JOIN professional_companies c ON c.id=claim.company_id
      JOIN "user" member ON member.id=claim.claimant_id JOIN "user" owner ON owner.id=c.owner_id
      WHERE claim.status='review' ORDER BY claim.proof_at,claim.id LIMIT 60`),
    db.query(`WITH identities AS (
      SELECT c.id,c.name,c.slug,
        regexp_replace(regexp_replace(lower(btrim(c.name)), '( (private limited|pvt[.]? ltd[.]?|limited|ltd[.]?|inc[.]?|llc|corp[.]?))$', ''), '[^[:alnum:]]', '', 'g') AS name_key,
        regexp_replace(substring(lower(c.website) from '^https?://([^/:?#]+)'), '^www[.]|[.]$', '', 'g') AS domain_key
      FROM professional_companies c
    ), matches AS (
      SELECT kind,key,count(*)::int AS total,
        kind||':'||md5(key||':'||string_agg(id::text,',' ORDER BY id)) AS "reviewKey",
        (jsonb_agg(jsonb_build_object('id',id,'name',name,'slug',slug) ORDER BY id)) AS pages
      FROM identities CROSS JOIN LATERAL (VALUES ('name',name_key),('domain',domain_key)) AS fields(kind,key)
      WHERE length(key)>=3 GROUP BY kind,key HAVING count(*)>1
    ) SELECT matches.* FROM matches LEFT JOIN company_duplicate_reviews review ON review.review_key=matches."reviewKey"
      WHERE review.review_key IS NULL ORDER BY kind,total DESC,key LIMIT 40`)
  ]);
  return { claims: claims.rows, duplicates: duplicates.rows };
}

export async function reviewCompanyDuplicate(actor: string, key: string) {
  await claimTransaction(async (client) => {
    const inserted = await client.query(`INSERT INTO company_duplicate_reviews(review_key) VALUES($1) ON CONFLICT DO NOTHING`, [key]);
    if (inserted.rowCount) await writePlatformAudit(client,actor,'review duplicate','company',key,'Reviewed possible duplicate pages');
  });
  return { ok: true };
}

export async function reviewCompanyClaim(actor: string, id: number, approve: boolean, reason: string) {
  try {
    const recipients = await claimTransaction((client) => applyCompanyClaim(client,actor,id,approve,reason));
    recipients.forEach(notifyMember);
    return { ok: true };
  } catch (error) {
    if ((error as { code?: string }).code==='23505') throw new ConflictException('This domain is verified by another page. Review the possible duplicate first.');
    throw error;
  }
}

export async function applyCompanyClaim(client: PoolClient, actor: string, id: number, approve: boolean, reason: string) {
  // Lock the company before its claim, as in the member submission flow.
  const { rows: [company] } = await client.query<{ id:number; owner_id:string; website:string|null; name:string }>(`
    SELECT c.id,c.owner_id,c.website,c.name FROM professional_companies c
    JOIN company_ownership_claims claim ON claim.company_id=c.id WHERE claim.id=$1 FOR UPDATE OF c`, [id]);
  const { rows: [claim] } = await client.query<{ claimant_id:string; original_owner_id:string; website:string; domain:string; challenge:string }>(`
    SELECT claimant_id,original_owner_id,website,domain,challenge FROM company_ownership_claims
    WHERE id=$1 AND status='review' AND proof_at IS NOT NULL FOR UPDATE`, [id]);
  if (!company || !claim) throw new NotFoundException('This ownership claim is unavailable for review.');
  if (approve) {
    if (actor===claim.claimant_id) throw new BadRequestException('Another platform administrator must review your ownership claim.');
    if (company.owner_id!==claim.original_owner_id || (company.website && domainFor(company.website)!==claim.domain))
      throw new ConflictException('The owner or official domain changed. Decline this claim so the member can submit a new one.');
    if ((await client.query('SELECT 1 FROM platform_suspensions WHERE member_id=$1',[claim.claimant_id])).rowCount)
      throw new ConflictException('This claimant’s account is suspended.');
    const website = company.website || claim.website;
    await client.query(`INSERT INTO company_verifications(company_id,website,domain,challenge,expires_at,verified_at)
      VALUES($1,$2,$3,$4,now(),now()) ON CONFLICT(company_id) DO UPDATE SET
      website=EXCLUDED.website,domain=EXCLUDED.domain,challenge=EXCLUDED.challenge,expires_at=EXCLUDED.expires_at,verified_at=EXCLUDED.verified_at`,
      [company.id,website,claim.domain,claim.challenge]);
    await client.query(`UPDATE professional_companies SET owner_id=$2,website=$3,updated_at=now() WHERE id=$1`,
      [company.id,claim.claimant_id,website]);
    await client.query(`INSERT INTO company_members(company_id,user_id,role) VALUES($1,$2,'admin'),($1,$3,'employee')
      ON CONFLICT(company_id,user_id) DO UPDATE SET role=EXCLUDED.role`, [company.id,claim.claimant_id,company.owner_id]);
    await client.query('DELETE FROM company_permissions WHERE company_id=$1 AND user_id=ANY($2::text[])',
      [company.id,[claim.claimant_id,company.owner_id]]);
  }
  const decision = approve ? 'approved' : 'declined';
  await client.query(`UPDATE company_ownership_claims SET status=$2,reviewed_at=now(),decision_note=$3 WHERE id=$1`, [id,decision,reason]);
  await writePlatformAudit(client,actor,`${decision} ownership claim`,'company',String(company.id),reason);
  const recipients = approve ? [claim.claimant_id,company.owner_id] : [claim.claimant_id];
  await client.query(`INSERT INTO notifications(user_id,message,category,company_id)
    SELECT unnest($1::text[]),$2,'Companies',$3`, [recipients,`The ownership claim for ${company.name} was ${decision}.`,company.id]);
  return recipients;
}
