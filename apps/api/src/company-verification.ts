import { randomBytes } from 'node:crypto';
import { Resolver } from 'node:dns/promises';
import { isIP } from 'node:net';
import { BadRequestException, ConflictException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { managesCompany } from './company-access.js';
import { db } from './database.js';
import { writePlatformAudit } from './platform-admin.js';

export const verifiedCompany = `EXISTS(SELECT 1 FROM company_verifications v WHERE v.company_id=c.id AND v.website=c.website AND v.verified_at IS NOT NULL)`;
export function domainFor(website: string|null) {
  if (!website) return null;
  try {
    const host = new URL(website).hostname.toLowerCase().replace(/^www\./,'').replace(/\.$/,'');
    return !isIP(host) && host.length<=235 && /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(host)
      && !/\.(?:localhost|local|internal|test|invalid|example)$/.test(host) ? host : null;
  } catch {
    return null;
  }
}

type Challenge = { website: string; domain: string; challenge: string; expiresAt: Date; verifiedAt: Date|null };
async function authorizedWebsite(member: string,id: number, client: PoolClient | typeof db = db) {
  const { rows: [company] } = await client.query<{ website: string|null }>(`SELECT c.website FROM professional_companies c
    WHERE c.id=$2 AND ${managesCompany('c.id','$1')}${client===db ? '' : ' FOR UPDATE OF c'}`, [member,id]);
  if (!company) throw new NotFoundException('This company is unavailable.');
  return company.website;
}

const challengeDetails = 'website,domain,challenge,expires_at AS "expiresAt",verified_at AS "verifiedAt"';
const response = (domain: string|null, entry?: Challenge) => ({ domain,
  record: entry && !entry.verifiedAt ? '_linkedup.'+entry.domain : null,
  value: entry && !entry.verifiedAt ? 'linkedup-verification='+entry.challenge : null,
  expiresAt: entry && !entry.verifiedAt ? entry.expiresAt : null, verifiedAt: entry?.verifiedAt ?? null });
export async function companyVerificationStatus(member: string,id: number) {
  const website = await authorizedWebsite(member,id);
  const { rows: [entry] } = await db.query<Challenge>(`SELECT ${challengeDetails} FROM company_verifications
    WHERE company_id=$1 AND website=$2 AND (verified_at IS NOT NULL OR expires_at>now())`, [id,website]);
  return response(domainFor(website),entry);
}

export async function beginCompanyVerification(member: string,id: number) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const website = await authorizedWebsite(member,id,client);
    const domain = domainFor(website);
    if (!domain) throw new BadRequestException('Add a company website with a public domain first.');
    const { rows: [existing] } = await client.query<Challenge>(`SELECT ${challengeDetails} FROM company_verifications
      WHERE company_id=$1 AND website=$2 AND (verified_at IS NOT NULL OR expires_at>now())`, [id,website]);
    const entry = existing ?? (await client.query<Challenge>(`INSERT INTO company_verifications(company_id,website,domain,challenge,expires_at)
      VALUES($1,$2,$3,$4,now()+interval '7 days') ON CONFLICT(company_id) DO UPDATE SET
      website=EXCLUDED.website,domain=EXCLUDED.domain,challenge=EXCLUDED.challenge,expires_at=EXCLUDED.expires_at,verified_at=NULL
      RETURNING ${challengeDetails}`, [id,website,domain,randomBytes(24).toString('base64url')])).rows[0];
    await client.query('COMMIT');
    return response(domain,entry);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function confirmCompanyVerification(member: string,id: number) {
  const pending = await companyVerificationStatus(member,id);
  if (pending.verifiedAt) return pending;
  if (!pending.record || !pending.value) throw new BadRequestException('Generate a DNS record first.');
  await requireCompanyTxtRecord(pending.record,pending.value);
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const website = await authorizedWebsite(member,id,client);
    const { rows: [entry] } = await client.query<Challenge>(`UPDATE company_verifications SET verified_at=COALESCE(verified_at,now())
      WHERE company_id=$1 AND website=$2 AND 'linkedup-verification='||challenge=$3 AND expires_at>now()
      RETURNING ${challengeDetails}`, [id,website,pending.value]);
    if (!entry) throw new ConflictException('The company website or verification record changed. Generate a new record.');
    await writePlatformAudit(client,member,'verify domain','company',String(id),entry.domain);
    await client.query('COMMIT');
    return response(entry.domain,entry);
  } catch (error) {
    await client.query('ROLLBACK');
    if ((error as { code?: string }).code==='23505') throw new ConflictException('This domain is already verified by another company page.');
    throw error;
  } finally {
    client.release();
  }
}

export async function requireCompanyTxtRecord(record: string, value: string) {
  const resolver = new Resolver({ timeout: 2000,tries: 2 });
  // The integration harness can supply a local resolver without touching production DNS.
  const localResolver = /^127\.0\.0\.1:\d{1,5}$/.exec(process.env.COMPANY_DNS_TEST_SERVER ?? '')?.[0];
  if (process.env.NODE_ENV!=='production' && localResolver) resolver.setServers([localResolver]);
  let records: string[][];
  try { records = await resolver.resolveTxt(record); }
  catch (error) {
    if (!['ENODATA','ENOTFOUND'].includes((error as NodeJS.ErrnoException).code ?? '')) {
      throw new ServiceUnavailableException('DNS is temporarily unavailable. Try again shortly.');
    }
    records = [];
  }
  if (!records.some((entry) => entry.join('')===value)) throw new ConflictException('The TXT record is not visible yet. Check the name and value, then retry.');
}
