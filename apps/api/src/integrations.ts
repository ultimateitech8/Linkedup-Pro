import { createHash, randomBytes } from 'node:crypto';
import { BadRequestException, ForbiddenException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { z } from 'zod';
import { positiveId } from './access.js';
import { managesCompany } from './company-access.js';
import { canUseAccount, db } from './database.js';
import { writePlatformAudit } from './platform-admin.js';

export const integrationInput = z.object({
  kind: z.enum(['ats','crm']), name: z.string().trim().min(2).max(80),
  company: positiveId.optional(),
  lifetime: z.union([z.literal(30),z.literal(90),z.literal(365)]).default(90)
}).refine((value) => (value.kind==='ats')===Boolean(value.company),'Choose a company for the ATS connection.');
type Input = z.output<typeof integrationInput>;
type Kind = Input['kind'];
type Connector = { id: number; owner: string; company: number | null; kind: Kind; email: string; emailVerified: boolean };
const digest = (value: string) => createHash('sha256').update(value).digest('hex');

export async function integrationWorkspace(member: string) {
  const [companies, connections] = await Promise.all([
    db.query(`SELECT c.id,c.name FROM professional_companies c WHERE ${managesCompany('c.id','$1')} ORDER BY c.name`, [member]),
    db.query(`SELECT i.id,i.name,i.kind,i.company_id AS "companyId",c.name AS company,u.name AS owner,
      i.token_hint AS hint,i.created_at AS "createdAt",i.last_used_at AS "lastUsedAt",i.expires_at AS "expiresAt",i.revoked_at AS "revokedAt",
      i.revoked_at IS NULL AND i.expires_at>now() AS active
      FROM connected_integrations i JOIN "user" u ON u.id=i.owner_id LEFT JOIN professional_companies c ON c.id=i.company_id
      WHERE i.owner_id=$1 OR ${managesCompany('i.company_id','$1')} ORDER BY i.id DESC LIMIT 100`, [member])
  ]);
  return { companies: companies.rows, connections: connections.rows };
}

export async function createIntegration(member: string, fields: Input) {
  const token = 'lup_' + randomBytes(32).toString('base64url');
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT id FROM "user" WHERE id=$1 FOR UPDATE', [member]);
    const { rows: [active] } = await client.query<{ total: number }>(`SELECT count(*)::int AS total FROM connected_integrations
      WHERE owner_id=$1 AND revoked_at IS NULL AND expires_at>now()`, [member]);
    if (active.total>=12) throw new BadRequestException('Revoke an active connection before creating another.');
    const { rows: [entry] } = await client.query<{ id: number; expiresAt: string }>(`INSERT INTO connected_integrations
      (owner_id,company_id,kind,name,token_hash,token_hint,expires_at)
      SELECT $1,$2,$3,$4,$5,$6,now()+make_interval(days=>$7)
      WHERE $2::int IS NULL OR ${managesCompany('$2','$1')}
      RETURNING id,expires_at AS "expiresAt"`,
    [member,fields.company ?? null,fields.kind,fields.name,digest(token),token.slice(-6),fields.lifetime]);
    if (!entry) throw new ForbiddenException('Company admin access is required for ATS access.');
    await writePlatformAudit(client,member,'create integration','integration',String(entry.id),fields.kind.toUpperCase());
    await client.query('COMMIT');
    return { ...entry, token };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function revokeIntegration(member: string, id: number) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(`UPDATE connected_integrations i SET revoked_at=now() WHERE id=$2 AND revoked_at IS NULL
      AND (i.owner_id=$1 OR ${managesCompany('i.company_id','$1')})`, [member,id]);
    if (!result.rowCount) throw new NotFoundException('This connection is unavailable.');
    await writePlatformAudit(client,member,'revoke integration','integration',String(id),'Revoked by a workspace member');
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  return { ok: true };
}

export async function integrationAccess(header: string | undefined, kind: Kind) {
  const token = /^Bearer (lup_[A-Za-z0-9_-]{43})$/i.exec(header ?? '')?.[1];
  if (!token) throw new UnauthorizedException('An integration token is required.');
  const { rows: [connection] } = await db.query<Connector>(`UPDATE connected_integrations i SET last_used_at=now()
     FROM "user" u WHERE i.token_hash=$1 AND i.kind=$2 AND i.owner_id=u.id AND i.revoked_at IS NULL AND i.expires_at>now()
       AND NOT EXISTS(SELECT 1 FROM platform_suspensions s WHERE s.member_id=u.id)
       AND (i.company_id IS NULL OR ${managesCompany('i.company_id','u.id')})
     RETURNING i.id,i.owner_id AS owner,i.company_id AS company,i.kind,u.email,u."emailVerified"`, [digest(token),kind]);
  if (!connection || !canUseAccount(connection)) throw new UnauthorizedException('This integration token is invalid or expired.');
  return connection;
}

export async function atsApplications(connector: Connector, after: number, job?: number) {
  const { rows } = await db.query(`SELECT a.id,a.job_id AS "jobId",j.title AS job,u.name AS candidate,
    a.created_at AS "submittedAt",latest.created_at AS "updatedAt",COALESCE(latest.id,0) AS version,
    COALESCE(latest.status,'Submitted') AS status
    FROM applications a JOIN jobs j ON j.id=a.job_id JOIN "user" u ON u.id=a.user_id
    LEFT JOIN LATERAL (SELECT id,status,created_at FROM application_events e WHERE e.application_id=a.id ORDER BY id DESC LIMIT 1) latest ON true
    WHERE j.company_id=$1 AND a.id>$2 AND ($3::int IS NULL OR j.id=$3)
    ORDER BY a.id LIMIT 101`, [connector.company,after,job ?? null]);
  return { items: rows.slice(0,100), next: rows.length>100 ? rows[99].id : null };
}

export async function crmRecords(connector: Connector, resource: 'leads'|'accounts', offset: number) {
  const queries = {
    leads: `SELECT u.id,u.name,COALESCE(p.headline,'') AS headline,COALESCE(p.location,'') AS location,s.stage
      FROM sales_leads s JOIN "user" u ON u.id=s.lead_id LEFT JOIN profiles p ON p.user_id=u.id WHERE s.user_id=$1
      ORDER BY u.id`,
    accounts: `SELECT c.id,c.name,c.industry,c.headquarters,c.website
      FROM sales_accounts s JOIN professional_companies c ON c.id=s.company_id WHERE s.user_id=$1 ORDER BY c.id`
  };
  const { rows } = await db.query(queries[resource]+' LIMIT 101 OFFSET $2',[connector.owner,offset]);
  return { items: rows.slice(0,100), next: rows.length>100 ? offset+100 : null };
}
