import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { positiveId } from './access.js';
import { db } from './database.js';
import { notifyInbox, notifyMember } from './realtime.js';
import { serviceCategory, serviceCurrency } from './services.js';
import { inboxFile, sendInboxMessage } from './inbox.js';
import type { ResumeUpload } from './resume.js';

const text = (max: number) => z.string().trim().min(1).max(max);
const projectAmount = z.number().int().min(1).max(100_000_000);
const requestBudget = z.discriminatedUnion('type', [
  z.object({ type: z.literal('quote') }),
  z.object({ type: z.literal('fixed'), currency: serviceCurrency, amount: projectAmount }),
  z.object({ type: z.literal('range'), currency: serviceCurrency, min: projectAmount, max: projectAmount })
]).refine((budget) => budget.type !== 'range' || budget.max >= budget.min, 'The maximum budget must be at least the minimum.');
const requestDetails = z.object({
  goal: text(1000),
  timeline: z.discriminatedUnion('type', [z.object({ type: z.literal('flexible') }), z.object({ type: z.literal('date'), date: z.iso.date() })]),
  budget: requestBudget,
  currentSituation: z.string().trim().max(1500).optional(),
  references: z.array(z.string().trim().max(2000).pipe(z.url({ protocol: /^https?$/ }))).max(3).default([]),
  preferences: z.object({
    language: z.string().trim().max(100).optional(),
    workMode: z.enum(['Remote', 'On-site', 'Either']).optional(),
    categoryPreference: z.string().trim().max(240).optional(),
    mustHave: z.string().trim().max(800).optional()
  }).default({})
});
const requestInput = z.object({
  key: z.uuid(), offeringId: positiveId.optional(), kind: z.enum(['inquiry', 'proposal']),
  title: text(110), brief: text(2500), budget: z.string().trim().max(100).default(''),
  message: z.string().trim().max(2000).optional(), details: requestDetails.optional()
});
export const newRequestInput = requestInput.refine((input) => !input.details || input.offeringId !== undefined, 'Choose the service this request is about.');
export const quoteGroupInput = requestInput.omit({ offeringId: true, kind: true }).extend({
  offeringIds: z.array(positiveId).min(2).max(3).refine((ids) => new Set(ids).size === ids.length, 'Choose different service listings.'),
  details: requestDetails
});
export const quoteInput = z.object({
  amount: projectAmount,
  currency: serviceCurrency,
  scope: text(2200), delivery: z.iso.date()
});
export const messageInput = z.object({ body: text(2000) });
export const proposalChangeInput = z.object({ version: positiveId, body: text(2000) });
export const reviewInput = z.object({ rating: z.number().int().min(1).max(5), body: text(800) });
export const decisionInput = z.discriminatedUnion('action', [
  z.object({ action: z.literal('accept'), version: positiveId }),
  z.object({ action: z.enum(['decline', 'reject', 'cancel', 'start', 'deliver', 'complete', 'cancel-project']) })
]);
export const projectBriefInput = z.object({
  key: z.uuid(), title: text(110), description: text(2500), category: serviceCategory,
  budget: z.number().int().positive().max(100_000_000).optional(), currency: serviceCurrency.optional(), deadline: z.iso.date()
}).refine((input) => Boolean(input.budget) === Boolean(input.currency), 'Choose a currency for the project budget.');
export const projectBriefFilters = z.object({
  q: z.string().trim().max(120).default(''), category: serviceCategory.optional(),
  view: z.enum(['open','mine']).default('open'), after: positiveId.optional()
});
export const briefProposalInput = quoteInput.extend({ offeringId: positiveId });

type Actor = { id: string; name: string };
type Status = 'requested' | 'quoted' | 'accepted' | 'delivered' | 'completed' | 'declined' | 'cancelled';
type Locked = { clientId: string; ownerId: string; status: Status; quoteVersion: number; changesRequested: boolean };
const states: Record<z.output<typeof decisionInput>['action'], {
  role: 'client' | 'provider' | 'either'; from: Status[]; to: Status; activity: string;
}> = {
  accept: { role: 'client', from: ['quoted'], to: 'accepted', activity: 'accepted the proposal.' },
  decline: { role: 'provider', from: ['requested', 'quoted'], to: 'declined', activity: 'declined the request.' },
  reject: { role: 'client', from: ['quoted'], to: 'declined', activity: 'rejected the proposal.' },
  cancel: { role: 'client', from: ['requested', 'quoted'], to: 'cancelled', activity: 'cancelled the request.' },
  start: { role: 'provider', from: ['accepted'], to: 'accepted', activity: 'started work on the project.' },
  deliver: { role: 'provider', from: ['accepted'], to: 'delivered', activity: 'marked the work as delivered.' },
  complete: { role: 'client', from: ['delivered'], to: 'completed', activity: 'confirmed the work was completed.' },
  'cancel-project': { role: 'either', from: ['accepted','delivered'], to: 'cancelled', activity: 'cancelled the project.' }
};

async function transaction<T>(run: (client: PoolClient) => Promise<T>) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (failure) {
    await client.query('ROLLBACK');
    throw failure;
  } finally {
    client.release();
  }
}

const visibility = '(r.client_id=$1 OR p.owner_id=$1)';
const requestSource = `FROM service_requests r JOIN service_providers p ON p.id=r.provider_id
  JOIN "user" buyer ON buyer.id=r.client_id JOIN "user" seller ON seller.id=p.owner_id
  LEFT JOIN service_projects project ON project.request_id=r.id LEFT JOIN inbox_threads thread ON thread.service_request_id=r.id`;
const requestFields = `r.id,r.title,r.kind,r.status,r.offering_title AS "offeringTitle",r.updated_at AS "updatedAt",
  r.changes_requested AND r.status='quoted' AS "changesRequested",CASE WHEN r.client_id=$1 THEN r.quote_group_id END AS "quoteGroupId",
  r.project_brief_id AS "projectBriefId",r.created_at AS "createdAt",project.started_at AS "startedAt",thread.id AS "threadId",
  CASE WHEN p.owner_id=$1 THEN 'provider' ELSE 'client' END AS role,
  CASE WHEN p.owner_id=$1 THEN buyer.name ELSE seller.name END AS "otherName",
  CASE WHEN p.owner_id=$1 THEN buyer.image ELSE seller.image END AS "otherImage"`;

export async function listServiceRequests(memberId: string) {
  const { rows } = await db.query(`SELECT ${requestFields} ${requestSource}
    WHERE ${visibility} ORDER BY r.updated_at DESC,r.id DESC`, [memberId]);
  return rows;
}

export async function serviceRequestDetail(memberId: string, id: number) {
  const { rows: [request] } = await db.query(`SELECT ${requestFields},r.brief,r.budget,r.provider_id AS "providerId",
    r.offering_id AS "offeringId",r.request_details AS details,COALESCE(r.offering_title,p.headline) AS "serviceName",
    COALESCE(r.service_category,(SELECT category FROM service_offerings WHERE id=r.offering_id)) AS "serviceCategory",
    buyer.name AS "requesterName",seller.name AS "providerName",COALESCE(chat.archived,false) AS "chatArchived",
    COALESCE(chat.muted,false) AS "chatMuted",
    COALESCE((SELECT json_agg(json_build_object('id',id,'name',filename,'size',octet_length(content)) ORDER BY id)
      FROM service_request_files WHERE request_id=r.id),'[]'::json) AS attachments,
    CASE WHEN project.request_id IS NOT NULL THEN json_build_object('acceptedAt',project.accepted_at,
      'startedAt',project.started_at,'deliveredAt',project.delivered_at,'completedAt',project.completed_at,'cancelledAt',project.cancelled_at) END AS project,
    (SELECT b.deadline::text FROM service_project_briefs b WHERE b.id=r.project_brief_id) AS "projectDeadline",
    (SELECT b.status='open' AND b.deadline>=CURRENT_DATE FROM service_project_briefs b WHERE b.id=r.project_brief_id) AS "projectBriefOpen",
    CASE WHEN r.quote_version>0 THEN json_build_object('amount',r.quote_amount,'currency',r.quote_currency,'scope',r.quote_scope,
      'delivery',r.quote_delivery,'version',r.quote_version) END AS quote,
    (SELECT json_build_object('rating',rating,'body',body) FROM service_reviews WHERE request_id=r.id) AS review,
    COALESCE((SELECT json_agg(json_build_object('version',quote_version,'body',body,'createdAt',created_at) ORDER BY quote_version DESC)
      FROM service_proposal_changes WHERE request_id=r.id),'[]'::json) AS "proposalChanges"
    ${requestSource} LEFT JOIN inbox_members chat ON chat.thread_id=thread.id AND chat.user_id=$1
    WHERE r.id=$2 AND ${visibility}`, [memberId, id]);
  if (!request) throw new NotFoundException('This service request is unavailable.');
  const { rows: messages } = await db.query(`SELECT m.id,m.body,m.sender=$1 AS mine,u.name,m.created_at AS "createdAt",f.filename AS "fileName"
    FROM inbox_members own JOIN messages m ON m.thread_id=own.thread_id JOIN "user" u ON u.id=m.sender
    LEFT JOIN message_files f ON f.message_id=m.id WHERE own.user_id=$1 AND own.thread_id=$2
      AND m.id>COALESCE(own.cleared_through,0) AND m.deleted_at IS NULL ORDER BY m.id DESC LIMIT 60`, [memberId, request.threadId]);
  const { rows: activity } = await db.query(`SELECT m.id,m.body,u.name,m.created_at AS "createdAt" FROM service_request_messages m
    JOIN "user" u ON u.id=m.sender_id WHERE m.request_id=$1 AND m.kind='activity' ORDER BY m.id DESC`, [id]);
  return { ...request, messages: messages.reverse(), activity };
}

export async function serviceRequestFile(memberId: string, id: number, fileId: number) {
  const { rows: [file] } = await db.query<{ filename: string; mime: string; content: Buffer }>(`
    SELECT f.filename,f.mime,f.content FROM service_request_files f JOIN service_requests r ON r.id=f.request_id
    JOIN service_providers p ON p.id=r.provider_id WHERE r.id=$2 AND f.id=$3 AND ${visibility}`, [memberId, id, fileId]);
  if (!file) throw new NotFoundException('This attachment is unavailable.');
  return file;
}

async function lockedRequest(client: PoolClient, memberId: string, id: number) {
  const { rows: [request] } = await client.query<Locked>(`SELECT r.client_id AS "clientId",p.owner_id AS "ownerId",
    r.status,r.quote_version AS "quoteVersion",r.changes_requested AS "changesRequested"
    FROM service_requests r JOIN service_providers p ON p.id=r.provider_id
    WHERE r.id=$2 AND ${visibility} FOR UPDATE OF r`, [memberId, id]);
  if (!request) throw new NotFoundException('This service request is unavailable.');
  return request;
}

async function logMessage(client: PoolClient, id: number, sender: string, kind: 'message' | 'activity', body: string) {
  await client.query('INSERT INTO service_request_messages(request_id,sender_id,kind,body) VALUES($1,$2,$3,$4)', [id, sender, kind, body]);
}

async function sendNotice(client: PoolClient, id: number, recipient: string, message: string) {
  await client.query(`INSERT INTO notifications(user_id,category,message,service_request_id) VALUES($1,'Services',$2,$3)`, [recipient, message, id]);
}

async function createProjectConversation(client: PoolClient, requestId: number, title: string, sender: string, recipient: string, body: string) {
  const { rows: [thread] } = await client.query<{ id: number }>(`INSERT INTO inbox_threads(title,service_request_id)
    VALUES($1,$2) RETURNING id`, [title,requestId]);
  await client.query(`INSERT INTO inbox_members(thread_id,user_id) VALUES($1,$2),($1,$3)`, [thread.id,sender,recipient]);
  const { rows: [message] } = await client.query<{ id: number }>(`INSERT INTO messages(sender,body,thread_id,service_request_card)
    VALUES($1,$2,$3,true) RETURNING id`, [sender,body,thread.id]);
  await client.query(`UPDATE inbox_members SET read_through=$3 WHERE thread_id=$1 AND user_id=$2`, [thread.id,sender,message.id]);
  return thread.id;
}

const briefFields = `b.id,b.title,b.description,b.category,b.budget,b.currency,b.deadline::text AS deadline,b.created_at AS "createdAt",
  CASE WHEN b.status='open' AND b.deadline<CURRENT_DATE THEN 'expired' ELSE b.status END AS status,
  b.client_id=$1 AS mine,u.name AS "clientName",u.image AS "clientImage"`;

export async function listProjectBriefs(member: string, filters: z.output<typeof projectBriefFilters>) {
  const { rows } = await db.query(`SELECT ${briefFields}
    FROM service_project_briefs b JOIN "user" u ON u.id=b.client_id
    WHERE (($2='mine' AND b.client_id=$1) OR ($2='open' AND b.status='open' AND b.deadline>=CURRENT_DATE))
      AND ($3='' OR strpos(lower(concat_ws(' ',b.title,b.description,u.name)),lower($3))>0)
      AND ($4::text IS NULL OR b.category=$4) AND ($5::int IS NULL OR b.id<$5)
    ORDER BY b.id DESC LIMIT 25`, [member, filters.view, filters.q, filters.category, filters.after]);
  const items = rows.slice(0, 24);
  return { items, next: rows.length > 24 ? items.at(-1)?.id ?? null : null };
}

export async function projectBriefDetail(member: string, id: number) {
  const { rows: [brief] } = await db.query(`SELECT ${briefFields} FROM service_project_briefs b JOIN "user" u ON u.id=b.client_id
    WHERE b.id=$2 AND (b.client_id=$1 OR (b.status='open' AND b.deadline>=CURRENT_DATE) OR EXISTS (
      SELECT 1 FROM service_requests r JOIN service_providers p ON p.id=r.provider_id WHERE r.project_brief_id=b.id AND p.owner_id=$1
    ))`, [member,id]);
  if (!brief) throw new NotFoundException('This project brief is unavailable.');
  const [proposals, offerings] = await Promise.all([
    db.query(`SELECT r.id,r.status,r.quote_amount AS amount,r.quote_currency AS currency,r.quote_delivery::text AS delivery,
      r.offering_title AS "offeringTitle",u.name,u.image FROM service_requests r JOIN service_providers p ON p.id=r.provider_id
      JOIN "user" u ON u.id=p.owner_id WHERE r.project_brief_id=$2 AND (r.client_id=$1 OR p.owner_id=$1) ORDER BY r.id DESC`, [member,id]),
    !brief.mine && brief.status === 'open' ? db.query(`SELECT o.id,o.title FROM service_offerings o JOIN service_providers p ON p.id=o.provider_id
      WHERE p.owner_id=$1 AND p.accepting AND o.active AND o.category=$2 ORDER BY o.id DESC`, [member,brief.category]) : null
  ]);
  return { ...brief, proposals: proposals.rows, eligibleOfferings: offerings?.rows ?? [] };
}

export async function createProjectBrief(member: string, input: z.output<typeof projectBriefInput>) {
  const { rows: [brief] } = await db.query<{ id: number }>(`INSERT INTO service_project_briefs
    (client_id,client_key,title,description,category,budget,currency,deadline)
    SELECT $1,$2,$3,$4,$5,$6,$7,$8 WHERE $8::date>=CURRENT_DATE
    ON CONFLICT(client_id,client_key) DO NOTHING RETURNING id`,
  [member,input.key,input.title,input.description,input.category,input.budget ?? null,input.currency ?? null,input.deadline]);
  if (brief) return brief;
  const { rows: [existing] } = await db.query<{ id: number }>(`SELECT id FROM service_project_briefs WHERE client_id=$1 AND client_key=$2`, [member,input.key]);
  if (!existing) throw new BadRequestException('The delivery deadline must be today or later.');
  return existing;
}

export async function submitBriefProposal(user: Actor, id: number, input: z.output<typeof briefProposalInput>) {
  const result = await transaction(async (client) => {
    const { rows: [brief] } = await client.query<{ clientId: string; title: string; description: string; category: string; budget: number | null; currency: string | null;
      deadline: string; open: boolean; validDelivery: boolean }>(`SELECT client_id AS "clientId",title,description,category,budget,currency,deadline::text,
      status='open' AND deadline>=CURRENT_DATE AS open,$2::date BETWEEN CURRENT_DATE AND deadline AS "validDelivery"
      FROM service_project_briefs WHERE id=$1 FOR UPDATE`, [id,input.delivery]);
    if (!brief) throw new NotFoundException('This project brief is unavailable.');
    if (brief.clientId === user.id) throw new ForbiddenException('You cannot propose work on your own brief.');
    const { rows: [existing] } = await client.query<{ id: number; threadId: number }>(`SELECT r.id,t.id AS "threadId"
      FROM service_requests r JOIN service_providers p ON p.id=r.provider_id LEFT JOIN inbox_threads t ON t.service_request_id=r.id
      WHERE p.owner_id=$1 AND r.project_brief_id=$2`, [user.id,id]);
    if (existing) return { ...existing, recipient: null };
    if (!brief.open) throw new ConflictException('This brief is closed to new proposals.');
    if (!brief.validDelivery) throw new BadRequestException('Choose a delivery date between today and the project deadline.');
    const { rows: [offering] } = await client.query<{ id: number; title: string; providerId: number }>(`SELECT o.id,o.title,
      p.id AS "providerId" FROM service_offerings o JOIN service_providers p ON p.id=o.provider_id
      WHERE p.owner_id=$1 AND p.accepting AND o.id=$2 AND o.active AND o.category=$3 FOR SHARE OF o,p`, [user.id,input.offeringId,brief.category]);
    if (!offering) throw new BadRequestException('Choose one of your active listings in the brief’s category.');
    const budget = brief.budget !== null ? `${brief.currency} ${(brief.budget / 100).toFixed(2)}` : '';
    const { rows: [request] } = await client.query<{ id: number }>(`INSERT INTO service_requests
      (provider_id,client_id,client_key,offering_id,offering_title,kind,title,brief,budget,status,
       quote_amount,quote_currency,quote_scope,quote_delivery,quote_version,project_brief_id)
      VALUES($1,$2,gen_random_uuid(),$3,$4,'proposal',$5,$6,$7,'quoted',$8,$9,$10,$11,1,$12) RETURNING id`,
    [offering.providerId,brief.clientId,offering.id,offering.title,brief.title,brief.description,budget,
      input.amount,input.currency,input.scope,input.delivery,id]);
    const threadId = await createProjectConversation(client,request.id,brief.title,user.id,brief.clientId,
      `I sent you a proposal for “${brief.title}”. You can review the scope, price, and timeline in the project card.`);
    await logMessage(client,request.id,user.id,'activity','sent a proposal for the project brief.');
    await sendNotice(client,request.id,brief.clientId,`${user.name} sent a proposal for ${brief.title}.`);
    return { id: request.id, threadId, recipient: brief.clientId };
  });
  if (result.recipient) { notifyMember(result.recipient); notifyInbox(result.recipient); notifyInbox(user.id); }
  return { id: result.id, threadId: result.threadId };
}

async function closeCompetingProposals(client: PoolClient, id: number, actor: Actor, reason: string, group = false) {
  const matching = group ? "r.quote_group_id=$1 AND r.status IN ('requested','quoted')" : "r.project_brief_id=$1 AND r.status='quoted'";
  const { rows } = await client.query<{ id: number; owner: string }>(`UPDATE service_requests r
    SET status='cancelled',updated_at=now() FROM service_providers p
    WHERE ${matching} AND p.id=r.provider_id RETURNING r.id,p.owner_id AS owner`, [id]);
  for (const row of rows) {
    await logMessage(client,row.id,actor.id,'activity',reason);
    await sendNotice(client,row.id,row.owner,`${actor.name} ${reason}`);
  }
  return rows.map(({ owner }) => owner);
}

export async function closeProjectBrief(actor: Actor, id: number) {
  const recipients = await transaction(async (client) => {
    const { rows: [brief] } = await client.query<{ status: string }>(`SELECT status FROM service_project_briefs
      WHERE id=$1 AND client_id=$2 FOR UPDATE`, [id,actor.id]);
    if (!brief) throw new NotFoundException('This project brief is unavailable.');
    if (brief.status === 'closed') return [];
    if (brief.status !== 'open') throw new ConflictException('This brief already has an accepted proposal.');
    await client.query(`UPDATE service_project_briefs SET status='closed' WHERE id=$1`, [id]);
    return closeCompetingProposals(client,id,actor,'closed the project brief.');
  });
  recipients.forEach(notifyMember);
  recipients.forEach(notifyInbox);
  notifyInbox(actor.id);
  return { ok: true };
}

async function lockRequestBrief(client: PoolClient, member: string, request: number, delivery?: string) {
  const { rows: [brief] } = await client.query<{ id: number; open: boolean; validDelivery: boolean }>(`SELECT b.id,
    b.status='open' AND b.deadline>=CURRENT_DATE AS open,
    ($3::date IS NULL OR $3::date BETWEEN CURRENT_DATE AND b.deadline) AS "validDelivery"
    FROM service_project_briefs b JOIN service_requests r ON r.project_brief_id=b.id JOIN service_providers p ON p.id=r.provider_id
    WHERE r.id=$2 AND ${visibility} FOR UPDATE OF b`, [member,request,delivery ?? null]);
  return brief;
}

type RequestInput = z.output<typeof newRequestInput>;
type Recipient = { providerId: number; ownerId: string; name: string; offeringId: number | null; offeringTitle: string | null; category: string | null };

function requestFiles(uploads: ResumeUpload[]) {
  return uploads.map((upload) => {
    if (!['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(upload.mimetype)) {
      throw new BadRequestException('Choose a PDF, JPEG, PNG or WebP attachment.');
    }
    return inboxFile(upload);
  });
}

function requestBudgetSummary(input: Pick<RequestInput, 'budget' | 'details'>) {
  if (input.details?.timeline.type === 'date') {
    const earliestLocalDate = new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString().slice(0, 10);
    if (input.details.timeline.date < earliestLocalDate) throw new BadRequestException('Choose today or a future target date.');
  }
  const budget = input.details?.budget;
  return !budget ? input.budget : budget.type === 'quote' ? 'Need a quote' : budget.type === 'fixed'
    ? `${budget.currency} ${budget.amount / 100}` : `${budget.currency} ${budget.min / 100}–${budget.max / 100}`;
}

async function deliverServiceRequest(client: PoolClient, user: Actor, recipient: Recipient,
  input: Pick<RequestInput, 'kind' | 'title' | 'brief' | 'details' | 'message'> & { budget: string; key?: string; groupId?: number },
  files: ReturnType<typeof requestFiles>) {
  const { rows: [request] } = await client.query<{ id: number }>(`INSERT INTO service_requests
    (provider_id,client_id,client_key,offering_id,offering_title,kind,title,brief,budget,request_details,service_category,quote_group_id)
    VALUES($1,$2,COALESCE($3::uuid,gen_random_uuid()),$4,$5,$6,$7,$8,$9,$10,$11,$12)
    ON CONFLICT(client_id,client_key) DO NOTHING RETURNING id`,
  [recipient.providerId,user.id,input.key ?? null,recipient.offeringId,recipient.offeringTitle,input.kind,input.title,input.brief,
    input.budget,input.details ?? null,recipient.category,input.groupId ?? null]);
  if (!request) return;
  for (const file of files) {
    await client.query('INSERT INTO service_request_files(request_id,filename,mime,content) VALUES($1,$2,$3,$4)',
      [request.id,file.filename,file.mime,file.content]);
  }
  const subject = recipient.offeringTitle && recipient.offeringTitle !== input.title
    ? `${recipient.offeringTitle} for “${input.title}”` : `“${input.title}”`;
  const opening = input.message || `Hi ${recipient.name}, I’m ${user.name}. ${input.kind === 'proposal'
    ? `I’d like to request a proposal for ${subject}.` : `I have a question about ${subject}.`} I’ve shared the details in the project card.`;
  const threadId = await createProjectConversation(client,request.id,input.title,user.id,recipient.ownerId,opening);
  await sendNotice(client,request.id,recipient.ownerId,
    `${user.name} sent a ${input.kind === 'proposal' ? 'proposal request' : 'service inquiry'}.`);
  return { id: request.id, threadId, recipient: recipient.ownerId };
}

export async function createServiceRequest(user: Actor, providerId: number, input: RequestInput, uploads: ResumeUpload[] = []) {
  const result = await transaction<{ id: number; threadId: number; recipient?: string }>(async (client) => {
    const existing = async () => (await client.query<{ id: number; threadId: number }>(`SELECT r.id,t.id AS "threadId"
      FROM service_requests r LEFT JOIN inbox_threads t ON t.service_request_id=r.id WHERE r.client_id=$1 AND r.client_key=$2`, [user.id,input.key])).rows[0];
    const previous = await existing();
    if (previous) return previous;
    const { rows: [provider] } = await client.query<{ owner_id: string; name: string }>(`SELECT p.owner_id,u.name FROM service_providers p
      JOIN "user" u ON u.id=p.owner_id WHERE p.id=$1 AND p.accepting FOR SHARE OF p`, [providerId]);
    if (!provider) throw new NotFoundException('This provider is unavailable for new requests.');
    if (provider.owner_id === user.id) throw new BadRequestException('Choose another provider for your request.');
    let offeringTitle: string | null = null;
    let category: string | null = null;
    if (input.offeringId) {
      const { rows: [offering] } = await client.query<{ title: string; category: string }>(
        'SELECT title,category FROM service_offerings WHERE id=$1 AND provider_id=$2 AND active FOR SHARE', [input.offeringId, providerId]);
      if (!offering) throw new NotFoundException('This service listing is unavailable.');
      offeringTitle = offering.title;
      category = offering.category;
    } else {
      const { rowCount } = await client.query(`SELECT id FROM service_offerings WHERE provider_id=$1 AND active ORDER BY id LIMIT 1 FOR SHARE`, [providerId]);
      if (!rowCount) throw new NotFoundException('This provider has no active service listings.');
    }
    const request = await deliverServiceRequest(client,user,{
      providerId,ownerId: provider.owner_id,name: provider.name,offeringId: input.offeringId ?? null,offeringTitle,category
    },{ ...input,budget: requestBudgetSummary(input) },requestFiles(uploads));
    const saved = request ?? await existing();
    if (!saved) throw new ConflictException('This request could not be saved. Try again.');
    return saved;
  });
  if (result.recipient) {
    notifyMember(result.recipient); notifyInbox(result.recipient); notifyInbox(user.id);
  }
  return { id: result.id, threadId: result.threadId };
}

export async function createQuoteGroup(user: Actor, input: z.output<typeof quoteGroupInput>, uploads: ResumeUpload[] = []) {
  const result = await transaction(async (client) => {
    const { rows: [group] } = await client.query<{ id: number }>(`INSERT INTO service_quote_groups(client_id,client_key,title)
      VALUES($1,$2,$3) ON CONFLICT(client_id,client_key) DO NOTHING RETURNING id`, [user.id,input.key,input.title]);
    if (!group) {
      const { rows: [existing] } = await client.query<{ id: number }>('SELECT id FROM service_quote_groups WHERE client_id=$1 AND client_key=$2', [user.id,input.key]);
      return { id: existing.id, recipients: [] };
    }
    const { rows: recipients } = await client.query<Recipient>(`SELECT p.id AS "providerId",p.owner_id AS "ownerId",u.name,
      o.id AS "offeringId",o.title AS "offeringTitle",o.category FROM service_offerings o
      JOIN service_providers p ON p.id=o.provider_id JOIN "user" u ON u.id=p.owner_id
      WHERE o.id=ANY($1::int[]) AND o.active AND p.accepting AND p.owner_id<>$2 ORDER BY o.id FOR SHARE OF o,p`, [input.offeringIds,user.id]);
    if (recipients.length !== input.offeringIds.length) throw new BadRequestException('One or more selected services are unavailable for new requests.');
    if (new Set(recipients.map(({ providerId }) => providerId)).size !== recipients.length) {
      throw new BadRequestException('Choose one listing per provider.');
    }
    const budget = requestBudgetSummary(input);
    const files = requestFiles(uploads);
    for (const recipient of recipients) {
      const sent = await deliverServiceRequest(client,user,recipient,{ ...input,key: undefined,kind: 'proposal',budget,groupId: group.id },files);
      if (!sent) throw new ConflictException('The requests could not be saved. Try again.');
    }
    return { id: group.id, recipients: recipients.map(({ ownerId }) => ownerId) };
  });
  result.recipients.forEach(notifyMember);
  result.recipients.forEach(notifyInbox);
  if (result.recipients.length) notifyInbox(user.id);
  return { id: result.id };
}

export async function quoteGroupDetail(member: string, id: number) {
  const { rows: [group] } = await db.query(`SELECT id,title,created_at AS "createdAt" FROM service_quote_groups
    WHERE id=$2 AND client_id=$1`, [member,id]);
  if (!group) throw new NotFoundException('This quote comparison is unavailable.');
  const { rows: requests } = await db.query(`SELECT ${requestFields},
    CASE WHEN r.quote_version>0 THEN json_build_object('amount',r.quote_amount,'currency',r.quote_currency,'scope',r.quote_scope,
      'delivery',r.quote_delivery,'version',r.quote_version) END AS quote,
    project.accepted_at IS NOT NULL AS awarded
    ${requestSource} WHERE r.quote_group_id=$2 AND r.client_id=$1 ORDER BY r.id`, [member,id]);
  return { ...group, requests };
}

export async function requestProposalChanges(user: Actor, id: number, input: z.output<typeof proposalChangeInput>) {
  const recipient = await transaction(async (client) => {
    const brief = await lockRequestBrief(client,user.id,id);
    const request = await lockedRequest(client,user.id,id);
    if (request.clientId !== user.id) throw new ForbiddenException('Only the client can request changes.');
    if (request.status !== 'quoted' || (brief && !brief.open)) throw new ConflictException('This proposal is closed to changes.');
    if (request.quoteVersion !== input.version) throw new ConflictException('The provider revised this proposal. Review the latest version first.');
    if (request.changesRequested) return;
    await client.query('INSERT INTO service_proposal_changes(request_id,quote_version,body) VALUES($1,$2,$3)', [id,input.version,input.body]);
    await client.query('UPDATE service_requests SET changes_requested=true,updated_at=now() WHERE id=$1', [id]);
    await logMessage(client,id,user.id,'activity','requested changes to the proposal.');
    await sendNotice(client,id,request.ownerId,`${user.name} requested changes to the proposal.`);
    return request.ownerId;
  });
  if (recipient) { notifyMember(recipient); notifyInbox(recipient); notifyInbox(user.id); }
  return { ok: true };
}

export async function quoteService(user: Actor, id: number, input: z.output<typeof quoteInput>) {
  const recipient = await transaction(async (client) => {
    const brief = await lockRequestBrief(client,user.id,id,input.delivery);
    const request = await lockedRequest(client, user.id, id);
    if (request.ownerId !== user.id) throw new ForbiddenException('The provider sends the proposal.');
    if (brief && !brief.open) throw new ConflictException('This brief is closed to new proposals.');
    if (brief && !brief.validDelivery) throw new BadRequestException('Choose a delivery date between today and the project deadline.');
    if (request.status !== 'requested' && request.status !== 'quoted') throw new ConflictException('This request is closed to new proposals.');
    const { rowCount } = await client.query(`UPDATE service_requests SET status='quoted',quote_amount=$2,quote_currency=$3,
      quote_scope=$4,quote_delivery=$5,quote_version=quote_version+1,changes_requested=false,updated_at=now()
      WHERE id=$1 AND (quote_amount,quote_currency,quote_scope,quote_delivery) IS DISTINCT FROM ($2::int,$3::text,$4::text,$5::date)`,
    [id, input.amount, input.currency, input.scope, input.delivery]);
    if (!rowCount && request.changesRequested) throw new BadRequestException('Update the price, scope or delivery date before resending the proposal.');
    if (!rowCount) return;
    const activity = request.status === 'quoted' ? 'revised the proposal.' : 'sent a proposal.';
    await logMessage(client, id, user.id, 'activity', activity);
    await sendNotice(client, id, request.clientId, `${user.name} ${activity}`);
    return request.clientId;
  });
  if (recipient) { notifyMember(recipient); notifyInbox(recipient); notifyInbox(user.id); }
  return { ok: true };
}

async function lockQuoteGroup(client: PoolClient, member: string, request: number) {
  const { rows: [group] } = await client.query<{ id: number }>(`SELECT g.id FROM service_quote_groups g
    JOIN service_requests r ON r.quote_group_id=g.id WHERE r.id=$2 AND g.client_id=$1 FOR UPDATE OF g`, [member,request]);
  return group;
}

export async function decideService(user: Actor, id: number, input: z.output<typeof decisionInput>) {
  const recipients = await transaction(async (client) => {
    const brief = input.action === 'accept' ? await lockRequestBrief(client,user.id,id) : undefined;
    const group = input.action === 'accept' ? await lockQuoteGroup(client,user.id,id) : undefined;
    const request = await lockedRequest(client, user.id, id);
    const role = request.clientId === user.id ? 'client' : 'provider';
    const change = states[input.action];
    if (change.role !== 'either' && role !== change.role) throw new ForbiddenException('This action is available to the other participant.');
    if (input.action === 'accept' && input.version !== request.quoteVersion) {
      throw new ConflictException('The provider revised this proposal. Review the latest terms before accepting.');
    }
    if (input.action === 'accept' && request.changesRequested && request.status === 'quoted') {
      throw new ConflictException('Wait for the provider to send an updated proposal before accepting.');
    }
    if (request.status === change.to && input.action !== 'start') return [];
    if (!change.from.includes(request.status)) throw new ConflictException('This request changed. Refresh it and try again.');
    if (brief && !brief.open) throw new ConflictException('This brief is closed to new proposals.');
    if (input.action === 'accept') await client.query(`INSERT INTO service_projects(request_id) VALUES($1) ON CONFLICT DO NOTHING`, [id]);
    if (input.action === 'start') {
      const started = await client.query(`UPDATE service_projects SET started_at=now() WHERE request_id=$1 AND started_at IS NULL RETURNING request_id`, [id]);
      if (!started.rowCount) return [];
    }
    if (input.action === 'deliver') await client.query(`UPDATE service_projects SET started_at=COALESCE(started_at,now()),delivered_at=now() WHERE request_id=$1`, [id]);
    if (input.action === 'complete') await client.query(`UPDATE service_projects SET completed_at=now() WHERE request_id=$1`, [id]);
    if (input.action === 'cancel-project') await client.query(`UPDATE service_projects SET cancelled_at=now() WHERE request_id=$1`, [id]);
    await client.query('UPDATE service_requests SET status=$2,updated_at=now() WHERE id=$1', [id, change.to]);
    await logMessage(client, id, user.id, 'activity', change.activity);
    const other = role === 'client' ? request.ownerId : request.clientId;
    await sendNotice(client, id, other, `${user.name} ${change.activity}`);
    if (group) return [other, ...await closeCompetingProposals(client,group.id,user,'accepted another proposal for this project.',true)];
    if (!brief) return [other];
    await client.query(`UPDATE service_project_briefs SET status='awarded' WHERE id=$1`, [brief.id]);
    return [other, ...await closeCompetingProposals(client,brief.id,user,'accepted another proposal for the project brief.')];
  });
  recipients.forEach(notifyMember);
  recipients.forEach(notifyInbox);
  if (recipients.length) notifyInbox(user.id);
  return { ok: true };
}

export async function messageService(user: Actor, id: number, body: string) {
  const { rows: [thread] } = await db.query<{ id: number }>(`SELECT t.id FROM inbox_threads t JOIN inbox_members own ON own.thread_id=t.id
    WHERE own.user_id=$1 AND t.service_request_id=$2`, [user.id,id]);
  if (!thread) throw new NotFoundException('This project conversation is unavailable.');
  return sendInboxMessage(user,thread.id,{ body });
}

export async function reviewService(user: Actor, id: number, input: z.output<typeof reviewInput>) {
  const recipient = await transaction(async (client) => {
    const request = await lockedRequest(client, user.id, id);
    if (request.clientId !== user.id) throw new ForbiddenException('The client can review the finished work.');
    if (request.status !== 'completed') throw new ConflictException('Confirm completion before reviewing this provider.');
    const { rowCount } = await client.query(`INSERT INTO service_reviews(request_id,rating,body) VALUES($1,$2,$3)
      ON CONFLICT(request_id) DO NOTHING`, [id, input.rating, input.body]);
    if (!rowCount) throw new ConflictException('You already reviewed this request.');
    await sendNotice(client, id, request.ownerId, `${user.name} left a review for your service.`);
    return request.ownerId;
  });
  notifyMember(recipient);
  return { ok: true };
}
