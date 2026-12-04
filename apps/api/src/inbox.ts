import { monitorOperation } from './platform-health.js';
import { BadRequestException, ForbiddenException, HttpException, HttpStatus, NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { positiveId } from './access.js';
import { managesJob } from './company-access.js';
import { db } from './database.js';
import { memberAccess, planRequired } from './entitlements.js';
import { inboxOnline, notifyInbox, notifyMember } from './realtime.js';
import { resumeMaxBytes, type ResumeUpload, validatePdf } from './resume.js';

export const inboxMemberId = z.string().trim().min(1).max(128);
export const emojis = ['👍', '❤️', '🎉', '👏', '💡', '😊'] as const;
export const messageInput = z.object({
  body: z.string().trim().max(3000).default(''),
  forward: positiveId.optional(),
  replyTo: positiveId.optional()
});
export type MessageInput = z.output<typeof messageInput>;
const acceptedConnection = (member: string, other: string) => `EXISTS(
  SELECT 1 FROM connections c WHERE c.accepted AND
    ((c.sender=${member} AND c.recipient=${other}) OR (c.sender=${other} AND c.recipient=${member})))`;
const month = "date_trunc('month', now() AT TIME ZONE 'UTC')::date";
const otherMember = '(CASE WHEN t.direct_first=$1 THEN t.direct_second ELSE t.direct_first END)';
type Member = { id: string; name: string };
type Thread = {
  id: number; other: string | null; requestStatus: string; requestSender: string | null;
  requestKind: string; connected: boolean; sent: boolean; hiringAuthorized: boolean;
  serviceRequestId: number | null; clearedThrough: number;
};
type File = { filename: string; mime: string; content: Buffer };

async function inTransaction<T>(work: (client: PoolClient) => Promise<T>) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function importLegacyMessages() {
  await inTransaction(async (client) => {
    await client.query(`INSERT INTO inbox_threads(direct_first,direct_second)
      SELECT DISTINCT LEAST(sender,recipient),GREATEST(sender,recipient)
      FROM messages WHERE thread_id IS NULL AND recipient IS NOT NULL ON CONFLICT DO NOTHING`);
    await client.query(`UPDATE messages m SET thread_id=t.id FROM inbox_threads t WHERE m.thread_id IS NULL
      AND t.direct_first=LEAST(m.sender,m.recipient) AND t.direct_second=GREATEST(m.sender,m.recipient)`);
    await client.query(`INSERT INTO inbox_members(thread_id,user_id,read_through)
      SELECT t.id,member.id,COALESCE((SELECT max(m.id) FROM messages m WHERE m.thread_id=t.id),0)
      FROM inbox_threads t CROSS JOIN LATERAL (VALUES (t.direct_first),(t.direct_second)) member(id)
      WHERE t.direct_first IS NOT NULL ON CONFLICT DO NOTHING`);
  });
}

const supportedFormats: Record<string, (content: Buffer) => boolean> = {
  'image/jpeg': (content) => content.subarray(0,3).equals(Buffer.from([255,216,255])),
  'image/png': (content) => content.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])),
  'image/gif': (content) => ['GIF87a','GIF89a'].includes(content.toString('ascii',0,6)),
  'image/webp': (content) => content.toString('ascii',0,4)==='RIFF' && content.toString('ascii',8,12)==='WEBP',
  'audio/webm': (content) => content.subarray(0,4).equals(Buffer.from([26,69,223,163])),
  'audio/ogg': (content) => content.toString('ascii',0,4)==='OggS',
  'audio/mp4': (content) => content.toString('ascii',4,8)==='ftyp',
  'audio/mpeg': (content) => content.toString('ascii',0,3)==='ID3' || (content[0]===255 && (content[1] & 224)===224),
  'audio/wav': (content) => content.toString('ascii',0,4)==='RIFF' && content.toString('ascii',8,12)==='WAVE'
};

export function inboxFile(file: ResumeUpload): File {
  if (file.buffer.length > resumeMaxBytes) throw new PayloadTooLargeException('Choose a file that is 5 MB or smaller.');
  const mime = file.mimetype.split(';')[0].toLowerCase();
  if (mime === 'application/pdf') return { ...validatePdf(file, 'attachment'), mime };
  if (!Object.hasOwn(supportedFormats, mime) || !supportedFormats[mime](file.buffer)) {
    throw new BadRequestException('Choose a valid image, PDF or audio file.');
  }
  const filename = Array.from((file.originalname.split(/[\\/]/).pop() ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '').trim()).slice(0, 120).join('') || 'Attachment';
  return { filename, mime, content: file.buffer };
}

async function threadAccess(client: PoolClient, member: string, id: number) {
  const { rows: [thread] } = await client.query<Thread>(`
    SELECT t.id,${otherMember} AS other,t.request_status AS "requestStatus",t.request_sender AS "requestSender",
    t.request_kind AS "requestKind",t.service_request_id AS "serviceRequestId",COALESCE(own.cleared_through,0) AS "clearedThrough",
    ${acceptedConnection('$1', otherMember)} AS connected,
    EXISTS(SELECT 1 FROM applications a JOIN jobs j ON j.id=a.job_id WHERE a.id=t.hiring_application_id
      AND a.user_id=${otherMember} AND ${managesJob('$1')}) AS "hiringAuthorized",
    EXISTS(SELECT 1 FROM messages m WHERE m.thread_id=t.id) AS sent
    FROM inbox_members own JOIN inbox_threads t ON t.id=own.thread_id
    WHERE own.user_id=$1 AND t.id=$2 FOR NO KEY UPDATE OF t`, [member,id]);
  if (!thread) throw new NotFoundException('This conversation is unavailable.');
  return thread;
}

async function recipients(client: PoolClient, id: number) {
  return (await client.query<{ user_id: string }>('SELECT user_id FROM inbox_members WHERE thread_id=$1', [id])).rows.map((row) => row.user_id);
}

export async function directThread(member: string, peer: string, application?: number, connectionOnly = false) {
  if (member === peer) throw new BadRequestException('Choose another member.');
  const { rows: [access] } = await db.query<{ connected: boolean; existing: number | null; hiring: boolean; groupBlocked:boolean }>(`
    SELECT ${acceptedConnection('$1','$2')} AS connected,
    (SELECT id FROM inbox_threads WHERE direct_first=LEAST($1::text,$2::text) AND direct_second=GREATEST($1::text,$2::text)) AS existing,
    EXISTS(SELECT 1 FROM applications a JOIN jobs j ON j.id=a.job_id
      WHERE a.id=$3 AND a.user_id=$2 AND ${managesJob('$1')}) AS hiring,
    EXISTS(SELECT 1 FROM group_members mine JOIN group_members theirs ON theirs.group_id=mine.group_id AND theirs.user_id=$2
      LEFT JOIN group_member_preferences preference ON preference.group_id=theirs.group_id AND preference.user_id=theirs.user_id
      WHERE mine.user_id=$1 AND mine.membership='active' AND theirs.membership='active'
        AND NOT COALESCE(preference.allow_member_messages,true)) AS "groupBlocked"
    FROM "user" WHERE id=$2`, [member, peer, application ?? null]);
  if (!access) throw new NotFoundException('This member is unavailable.');
  if (connectionOnly && !access.connected) throw new ForbiddenException('Connect with this member before sending a message.');
  if (application && !access.hiring) throw new NotFoundException('This application is unavailable.');
  if (access.existing) return { id: access.existing };
  if (!access.connected && !access.hiring && access.groupBlocked) throw new ForbiddenException('This member does not accept messages from group members.');
  const kind = access.connected ? 'connection' : access.hiring ? 'hiring' : 'inmail';
  if (kind === 'inmail' && !(await memberAccess(member)).inMailLimit) planRequired('An eligible Premium plan is required to send InMail.');
  return inTransaction(async (client) => {
    const { rows: [thread] } = await client.query<{ id: number }>(`
      INSERT INTO inbox_threads(direct_first,direct_second,request_sender,request_status,request_kind,hiring_application_id)
      VALUES(LEAST($1::text,$2::text),GREATEST($1::text,$2::text),$1,$3,$4,$5)
      ON CONFLICT(direct_first,direct_second) DO UPDATE SET direct_first=EXCLUDED.direct_first RETURNING id`,
    [member,peer,kind === 'connection' ? 'accepted' : 'pending',kind,kind === 'hiring' ? application : null]);
    await client.query(`INSERT INTO inbox_members(thread_id,user_id) SELECT $1,unnest($2::text[]) ON CONFLICT DO NOTHING`,
      [thread.id,[member,peer]]);
    return thread;
  });
}

export async function createGroupThread(member: string, title: string, selected: string[], transaction?: PoolClient) {
  const peers = [...new Set(selected)].filter((id) => id !== member);
  if (peers.length < 2) throw new BadRequestException('Choose at least two connections.');
  const create = async (client: PoolClient) => {
    const { rows: [result] } = await client.query<{ count: number }>(`
      SELECT count(*)::int AS count FROM unnest($2::text[]) AS peer(id) WHERE ${acceptedConnection('$1','peer.id')}`, [member,peers]);
    if (result.count !== peers.length) throw new ForbiddenException('Group chats can include your current connections.');
    const { rows: [thread] } = await client.query<{ id: number }>('INSERT INTO inbox_threads(title) VALUES($1) RETURNING id', [title]);
    await client.query('INSERT INTO inbox_members(thread_id,user_id) SELECT $1,unnest($2::text[])', [thread.id,[member,...peers]]);
    return thread;
  };
  return transaction ? create(transaction) : inTransaction(create);
}

const threadFields = `t.id,t.title,(t.direct_first IS NULL AND t.service_request_id IS NULL) AS "isGroup",t.request_status AS "requestStatus",
  t.request_sender AS "requestSender",CASE WHEN t.service_request_id IS NOT NULL THEN 'service' ELSE t.request_kind END AS "requestKind",own.archived,own.muted,
  t.service_request_id AS "serviceRequestId", EXISTS(SELECT 1 FROM service_requests r WHERE r.id=t.service_request_id
    AND r.status NOT IN ('completed','declined','cancelled')) AS "serviceCanSend",
  own.pinned_at AS "pinnedAt",own.marked_unread_at AS "markedUnreadAt",own.follow_up_at AS "followUpAt",
  COALESCE(own.cleared_through,0) AS "clearedThrough",
  ${acceptedConnection('$1',otherMember)} AS connected,
  (SELECT COALESCE(json_agg(json_build_object('id',u.id,'name',u.name,'image',u.image,'readThrough',peer.read_through,
    'typingUntil',CASE WHEN peer.typing_until>now() THEN peer.typing_until END) ORDER BY u.name),'[]') FROM inbox_members peer JOIN "user" u ON u.id=peer.user_id
    WHERE peer.thread_id=t.id) AS members`;
type ThreadView = { id: number; members: (Member & { typingUntil: string | null })[] };
const unreadMessages = 'm.thread_id=own.thread_id AND m.sender<>$1 AND m.id>own.read_through AND m.deleted_at IS NULL';

export async function inboxList(member: string, view: string, search: string) {
  const { rows } = await db.query<ThreadView>(`
    SELECT ${threadFields},last.id AS "lastId",last.created_at AS "lastAt",
      CASE WHEN last.deleted_at IS NOT NULL THEN 'Message deleted' WHEN last.body<>'' THEN last.body WHEN last.id IS NOT NULL THEN 'Attachment' ELSE '' END AS preview,
      (SELECT count(*)::int FROM messages m WHERE ${unreadMessages}) AS unread
    FROM inbox_members own JOIN inbox_threads t ON t.id=own.thread_id
    LEFT JOIN LATERAL (SELECT id,body,created_at,deleted_at FROM messages WHERE thread_id=t.id
      AND id>COALESCE(own.cleared_through,0) ORDER BY id DESC LIMIT 1) last ON true
    WHERE own.user_id=$1 AND (t.request_status='accepted' OR t.request_sender=$1 OR last.id IS NOT NULL)
      AND (own.cleared_through IS NULL OR last.id IS NOT NULL)
      AND own.archived=($2='archived')
      AND (($2='requests')=(t.request_status='pending' AND t.request_sender<>$1) OR $2='archived')
      AND ($3='' OR strpos(lower(t.title),lower($3))>0 OR EXISTS(SELECT 1 FROM inbox_members m JOIN "user" u ON u.id=m.user_id
        WHERE m.thread_id=t.id AND m.user_id<>$1 AND strpos(lower(u.name),lower($3))>0)
        OR EXISTS(SELECT 1 FROM messages m WHERE m.thread_id=t.id AND m.id>COALESCE(own.cleared_through,0)
          AND m.deleted_at IS NULL AND strpos(lower(m.body),lower($3))>0))
    ORDER BY own.pinned_at DESC NULLS LAST,last.id DESC NULLS LAST,t.id DESC LIMIT 80`, [member,view,search]);
  return rows;
}

export async function inboxUnreadCount(member: string) {
  const { rows: [result] } = await db.query<{ count: number }>(`
    SELECT count(*)::int AS count
    FROM inbox_members own
    WHERE own.user_id=$1 AND NOT own.archived
      AND (own.marked_unread_at IS NOT NULL OR EXISTS(SELECT 1 FROM messages m WHERE ${unreadMessages}))`, [member]);
  return result;
}

export async function inboxRequestCount(member: string) {
  const { rows: [result] } = await db.query<{ count: number }>(`
    SELECT count(*)::int AS count
    FROM inbox_members own JOIN inbox_threads t ON t.id=own.thread_id
    WHERE own.user_id=$1 AND NOT own.archived AND t.request_status='pending' AND t.request_sender<>$1
      AND EXISTS(SELECT 1 FROM messages m WHERE m.thread_id=t.id AND m.id>COALESCE(own.cleared_through,0))`, [member]);
  return result;
}

export async function inboxPeople(member: string, search: string) {
  const { rows } = await db.query(`SELECT u.id,u.name,${acceptedConnection('$1','u.id')} AS connection FROM "user" u
    WHERE u.id<>$1 AND length($2)>=2 AND strpos(lower(u.name),lower($2))>0
    ORDER BY connection DESC,u.name,u.id LIMIT 30`, [member,search]);
  return rows;
}

async function visibleThread(member: string, id: number) {
  const { rows: [thread] } = await db.query<ThreadView & {
    connected: boolean; requestStatus: string; requestSender: string | null; requestKind: string; firstSent: boolean; isGroup: boolean;
    serviceRequestId: number | null; serviceCanSend: boolean; clearedThrough: number;
  }>(`
    SELECT ${threadFields},EXISTS(SELECT 1 FROM messages m WHERE m.thread_id=t.id) AS "firstSent",
      (SELECT json_build_object('id',r.id,'status',r.status,'startedAt',project.started_at,
        'role',CASE WHEN r.client_id=$1 THEN 'client' ELSE 'provider' END,
        'fromBrief',b.id IS NOT NULL,'changesRequested',r.status='quoted' AND r.changes_requested,
        'quoteGroupId',CASE WHEN r.client_id=$1 THEN r.quote_group_id END,
        'canAccept',NOT r.changes_requested AND (b.id IS NULL OR (b.status='open' AND b.deadline>=CURRENT_DATE)),
        'quote',CASE WHEN r.status='quoted' THEN json_build_object('amount',r.quote_amount,'currency',r.quote_currency,
          'delivery',r.quote_delivery,'scope',r.quote_scope,'version',r.quote_version) END)
       FROM service_requests r LEFT JOIN service_projects project ON project.request_id=r.id
       LEFT JOIN service_project_briefs b ON b.id=r.project_brief_id WHERE r.id=t.service_request_id) AS "serviceProject"
    FROM inbox_members own JOIN inbox_threads t ON t.id=own.thread_id WHERE own.user_id=$1 AND t.id=$2
      AND (t.request_status='accepted' OR t.request_sender=$1 OR EXISTS(SELECT 1 FROM messages m WHERE m.thread_id=t.id))`, [member,id]);
  if (!thread) throw new NotFoundException('This conversation is unavailable.');
  return thread;
}

const fileFields = `CASE WHEN f.message_id IS NOT NULL THEN json_build_object('name',f.filename,'mime',f.mime,'size',octet_length(f.content)) END AS file`;

export async function readThread(member: string, id: number, before?: number, search = '', around?: number) {
  const thread = await visibleThread(member, id);
  const { rows } = await db.query(`
    WITH nearby AS (
      (SELECT id FROM messages WHERE thread_id=$1 AND id>$6 AND id<=$4::int ORDER BY id DESC LIMIT 30)
      UNION ALL
      (SELECT id FROM messages WHERE thread_id=$1 AND id>$6 AND id>$4::int ORDER BY id LIMIT 30)
    )
    SELECT m.id,m.sender,m.body,m.created_at AS "createdAt",m.edited_at AS "editedAt",
    m.deleted_at IS NOT NULL AS deleted,m.forwarded,m.pinned_at AS "pinnedAt",${fileFields},
    CASE WHEN m.service_request_card AND card.id IS NOT NULL THEN json_build_object('id',card.id,
      'service',COALESCE(card.offering_title,provider.headline),'title',card.title,'createdAt',card.created_at,
      'proposal',card.project_brief_id IS NOT NULL) END AS "projectCard",
    CASE WHEN reply.id IS NOT NULL THEN json_build_object('id',reply.id,'sender',reply.sender,
      'preview',CASE WHEN reply.deleted_at IS NOT NULL THEN 'Message deleted'
        ELSE COALESCE(NULLIF(left(reply.body,180),''),reply_file.filename,'Attachment') END) END AS reply,
    COALESCE((SELECT json_agg(json_build_object('emoji',r.emoji,'member',r.user_id) ORDER BY r.user_id)
      FROM message_reactions r WHERE r.message_id=m.id),'[]') AS reactions
    FROM messages m LEFT JOIN message_files f ON f.message_id=m.id
    LEFT JOIN service_requests card ON m.service_request_card AND card.id=$5
    LEFT JOIN service_providers provider ON provider.id=card.provider_id
    LEFT JOIN messages reply ON reply.id=m.reply_to_id AND reply.thread_id=m.thread_id AND reply.id>$6
    LEFT JOIN message_files reply_file ON reply_file.message_id=reply.id
    WHERE m.thread_id=$1 AND m.id>$6 AND ($2::int IS NULL OR m.id<$2)
      AND ($3='' OR (m.deleted_at IS NULL AND strpos(lower(m.body),lower($3))>0))
      AND ($4::int IS NULL OR m.id IN (SELECT id FROM nearby))
    ORDER BY m.id DESC LIMIT 60`, [id,before ?? null,search,around ?? null,thread.serviceRequestId,thread.clearedThrough]);
  if (around && !rows.some((row) => row.id === around)) throw new NotFoundException('This message is unavailable.');
  return {
    ...thread, members: thread.members.map((item) => ({ ...item, online: inboxOnline(item.id) })), messages: rows.reverse(),
    canSend: thread.serviceRequestId ? thread.serviceCanSend : thread.requestStatus === 'accepted'
      ? thread.isGroup || thread.connected || thread.requestKind !== 'connection'
      : thread.requestStatus === 'pending' && thread.requestSender === member && !thread.firstSent
  };
}

export type InboxDetail = 'pinned' | 'files' | 'links';

function sharedLinks(body: string) {
  const links = new Set<string>();
  for (const match of body.matchAll(/\bhttps?:\/\/[^\s<>"'`]+/gi)) {
    let address = match[0].replace(/[.,;!?]+$/, '');
    if (address.endsWith(')') && address.split(')').length > address.split('(').length) address = address.slice(0,-1);
    if (address.endsWith(']') && !address.includes('[')) address = address.slice(0,-1);
    try {
      const url = new URL(address);
      if (url.protocol === 'https:' || url.protocol === 'http:') links.add(url.href);
    } catch { /* Ignore malformed links. */ }
  }
  return [...links];
}

export async function inboxDetails(member: string, id: number, view: InboxDetail, before?: number) {
  const thread = await visibleThread(member, id);
  const filter = { pinned: 'm.pinned_at IS NOT NULL', files: 'f.message_id IS NOT NULL', links: "m.body ~* 'https?://'" }[view];
  const { rows } = await db.query<{
    id: number; body: string; senderName: string; createdAt: Date; file: { name: string; mime: string; size: number } | null;
  }>(`
    SELECT m.id,m.body,u.name AS "senderName",m.created_at AS "createdAt",${fileFields}
    FROM messages m JOIN "user" u ON u.id=m.sender
    LEFT JOIN message_files f ON f.message_id=m.id
    WHERE m.thread_id=$1 AND m.id>$3 AND m.deleted_at IS NULL AND ($2::int IS NULL OR m.id<$2) AND ${filter}
    ORDER BY m.id DESC LIMIT 31`, [id,before ?? null,thread.clearedThrough]);
  const page = rows.slice(0, 30);
  const items = page.map((row) => ({ ...row, body: row.body.slice(0,180), links: view === 'links' ? sharedLinks(row.body) : [] }))
    .filter((row) => view !== 'links' || row.links.length);
  return { items, next: rows.length > 30 ? page.at(-1)?.id : undefined };
}

export async function sendInboxMessage(user: Member, id: number, fields: MessageInput, upload?: File) {
  if (!fields.body && !fields.forward && !upload) throw new BadRequestException('Write a message or attach a file.');
  if (fields.forward && (fields.body || upload || fields.replyTo)) throw new BadRequestException('Forward a single message at a time.');
  const result = await inTransaction(async (client) => {
    const thread = await threadAccess(client,user.id,id);
    const pending = thread.requestStatus === 'pending';
    if (thread.requestStatus === 'declined' || (pending && (thread.requestSender !== user.id || thread.sent))
      || (thread.requestStatus === 'accepted' && thread.other && thread.requestKind === 'connection' && !thread.connected)) {
      throw new ForbiddenException('Sending to this conversation is currently unavailable.');
    }
    if (pending && (upload || fields.forward || fields.replyTo)) throw new BadRequestException('Send a text introduction. Attachments and replies are available after the request is accepted.');
    if (pending && thread.requestKind === 'hiring' && !thread.hiringAuthorized) {
      throw new ForbiddenException('Manage this application to send a hiring message.');
    }
    if (pending && thread.requestKind === 'inmail') {
      const { inMailLimit } = await memberAccess(user.id, client);
      if (!inMailLimit) planRequired('An eligible Premium plan is required to send InMail.');
      const usage = await client.query(`INSERT INTO inmail_usage(user_id,month,used) VALUES($1,${month},1)
        ON CONFLICT(user_id,month) DO UPDATE SET used=inmail_usage.used+1 WHERE inmail_usage.used<$2`, [user.id,inMailLimit]);
      if (!usage.rowCount) throw new HttpException('You have used your InMail allowance for this month.', HttpStatus.TOO_MANY_REQUESTS);
    }
    if (thread.serviceRequestId) {
      const request = await client.query(`UPDATE service_requests SET updated_at=now() WHERE id=$1
        AND status NOT IN ('completed','declined','cancelled') RETURNING id`, [thread.serviceRequestId]);
      if (!request.rowCount) throw new ForbiddenException('This project conversation is closed.');
    }
    let body = fields.body;
    let file = upload;
    if (fields.replyTo && !(await client.query(`SELECT id FROM messages
      WHERE id=$1 AND thread_id=$2 AND id>$3 AND deleted_at IS NULL FOR SHARE`, [fields.replyTo,id,thread.clearedThrough])).rowCount) {
      throw new NotFoundException('This message is unavailable to reply to.');
    }
    if (fields.forward) {
      const { rows: [source] } = await client.query(`SELECT m.body,f.filename,f.mime,f.content
        FROM messages m JOIN inbox_members own ON own.thread_id=m.thread_id AND own.user_id=$1
        JOIN inbox_threads t ON t.id=m.thread_id LEFT JOIN message_files f ON f.message_id=m.id
        WHERE m.id=$2 AND m.id>COALESCE(own.cleared_through,0) AND m.deleted_at IS NULL
          AND NOT m.service_request_card AND t.request_status='accepted' FOR SHARE OF m`, [user.id,fields.forward]);
      if (!source) throw new NotFoundException('This message is unavailable to forward.');
      body = source.body;
      if (source.content) file = { filename: source.filename, mime: source.mime, content: source.content };
    }
    const { rows: [message] } = await client.query<{ id: number }>(
      'INSERT INTO messages(sender,recipient,body,thread_id,forwarded,reply_to_id) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',
      [user.id,thread.other,body,id,Boolean(fields.forward),fields.replyTo ?? null]);
    if (file) await client.query('INSERT INTO message_files(message_id,filename,mime,content) VALUES($1,$2,$3,$4)', [message.id,file.filename,file.mime,file.content]);
    await client.query('UPDATE inbox_members SET typing_until=NULL WHERE thread_id=$1 AND user_id=$2', [id,user.id]);
    const notifications = await client.query<{ user_id: string }>(`INSERT INTO notifications(user_id,message,category,inbox_thread_id,inbox_message_id)
      SELECT user_id,$3,'Messages',$1,$4 FROM inbox_members WHERE thread_id=$1 AND user_id<>$2 AND NOT muted AND NOT archived RETURNING user_id`,
    [id,user.id,pending ? `${user.name} sent a message request.` : thread.serviceRequestId ? `${user.name} sent a project message.` : `${user.name} sent you a message.`,message.id]);
    return { id: message.id, members: await recipients(client,id), notified: notifications.rows.map((row) => row.user_id) };
  });
  result.members.forEach(notifyInbox);
  result.notified.forEach(notifyMember);
  return { id: result.id, ok: true };
}

export type InboxSettings = {
  archived?: boolean; muted?: boolean; readThrough?: number; request?: 'accepted' | 'declined'; typing?: boolean;
  pinned?: boolean; markUnread?: boolean; clearUnreadAt?: string; followUpAt?: string | null;
};

export async function updateInbox(member: string, id: number, fields: InboxSettings) {
  if (fields.followUpAt && Date.parse(fields.followUpAt) <= Date.now()) {
    throw new BadRequestException('Choose a reminder time in the future.');
  }
  const result = await inTransaction(async (client) => {
    const thread = await threadAccess(client,member,id);
    if (fields.request) {
      if (thread.requestStatus !== 'pending' || thread.requestSender === member || !thread.sent) {
        throw new ForbiddenException('Only the recipient can respond to a pending request.');
      }
      await client.query('UPDATE inbox_threads SET request_status=$2 WHERE id=$1', [id,fields.request]);
    }
    const preferences = fields.archived !== undefined || fields.muted !== undefined || fields.pinned !== undefined ||
      Boolean(fields.markUnread || fields.clearUnreadAt) || fields.followUpAt !== undefined;
    if (preferences) {
      await client.query(`UPDATE inbox_members SET archived=COALESCE($3,archived),muted=COALESCE($4,muted),
        pinned_at=CASE WHEN $5 THEN COALESCE(pinned_at,now()) WHEN $5=false THEN NULL ELSE pinned_at END,
        marked_unread_at=CASE WHEN $6 THEN date_trunc('milliseconds',clock_timestamp())
          WHEN marked_unread_at=$7::timestamptz THEN NULL ELSE marked_unread_at END,
        follow_up_at=CASE WHEN $8 THEN $9::timestamptz ELSE follow_up_at END
        WHERE thread_id=$1 AND user_id=$2`,
      [id,member,fields.archived ?? null,fields.muted ?? null,fields.pinned ?? null,fields.markUnread ?? false,
        fields.clearUnreadAt ?? null,fields.followUpAt !== undefined,fields.followUpAt ?? null]);
    }
    const read = fields.readThrough ? await client.query(`UPDATE inbox_members SET read_through=$3
      WHERE thread_id=$1 AND user_id=$2 AND read_through<$3 AND EXISTS(SELECT 1 FROM messages WHERE thread_id=$1 AND id=$3)`,
    [id,member,fields.readThrough]) : null;
    const notices = fields.readThrough && await client.query(`UPDATE notifications SET seen=true
      WHERE user_id=$1 AND inbox_thread_id=$2 AND NOT seen
        AND (inbox_message_id<=$3 OR category='Message reminder')
        AND EXISTS(SELECT 1 FROM messages WHERE thread_id=$2 AND id=$3)`, [member,id,fields.readThrough]);
    if (fields.typing !== undefined && thread.requestStatus === 'accepted') {
      await client.query(`UPDATE inbox_members SET typing_until=CASE WHEN $3 THEN now()+interval '5 seconds' END
        WHERE thread_id=$1 AND user_id=$2`, [id,member,fields.typing]);
    }
    return { changed: Boolean(fields.request || read?.rowCount || fields.typing !== undefined), preferences,
      read: Boolean(notices && notices.rowCount),
      members: await recipients(client,id) };
  });
  if (result.changed) result.members.forEach(notifyInbox);
  else if (result.preferences) notifyInbox(member);
  if (result.read) notifyMember(member);
  return { ok: true };
}

export async function clearInboxThread(member: string, id: number) {
  const result = await inTransaction(async (client) => {
    await threadAccess(client,member,id);
    const { rows: [{ lastId }] } = await client.query<{ lastId: number }>(`
      SELECT COALESCE(MAX(id),0) AS "lastId" FROM messages WHERE thread_id=$1`, [id]);
    await client.query(`UPDATE inbox_members SET cleared_through=GREATEST(cleared_through,$3),read_through=GREATEST(read_through,$3),
      archived=false,pinned_at=NULL,marked_unread_at=NULL,follow_up_at=NULL,typing_until=NULL WHERE thread_id=$1 AND user_id=$2`,
    [id,member,lastId]);
    const notices = await client.query(`UPDATE notifications SET seen=true WHERE user_id=$1 AND inbox_thread_id=$2 AND NOT seen`, [member,id]);
    return { clearedThrough: lastId, noticesRead: Boolean(notices.rowCount) };
  });
  notifyInbox(member);
  if (result.noticesRead) notifyMember(member);
  return { clearedThrough: result.clearedThrough };
}

type MessageChange = { body: string } | { emoji: (typeof emojis)[number] | null } | { reason: string } | { remove: true } | { pinned: boolean };

export async function updateMessage(member: string, id: number, fields: MessageChange) {
  const changed = await inTransaction(async (client) => {
    const { rows: [message] } = await client.query(`SELECT m.sender,m.thread_id,m.body,m.service_request_card,u.name,f.filename,t.request_status
      FROM messages m JOIN inbox_members own ON own.thread_id=m.thread_id AND own.user_id=$1 JOIN "user" u ON u.id=m.sender
      JOIN inbox_threads t ON t.id=m.thread_id
      LEFT JOIN message_files f ON f.message_id=m.id WHERE m.id=$2 AND m.id>COALESCE(own.cleared_through,0)
      AND m.deleted_at IS NULL FOR UPDATE OF m`, [member,id]);
    if (!message) throw new NotFoundException('This message is unavailable.');
    if ('reason' in fields) {
      if (message.sender === member) throw new ForbiddenException('Choose a message from someone else to report.');
      await client.query(`INSERT INTO message_reports(message_id,reporter_id,sender_name,excerpt,filename,reason)
        VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`, [id,member,message.name,message.body,message.filename,fields.reason]);
      return [];
    }
    if ('pinned' in fields) {
      if (message.request_status !== 'accepted') throw new ForbiddenException('Accept the request before pinning messages.');
      await client.query('UPDATE messages SET pinned_at=CASE WHEN $2 THEN COALESCE(pinned_at,now()) ELSE NULL END WHERE id=$1',
        [id,fields.pinned]);
    } else if ('emoji' in fields) {
      if (fields.emoji) await client.query(`INSERT INTO message_reactions(message_id,user_id,emoji) VALUES($1,$2,$3)
        ON CONFLICT(message_id,user_id) DO UPDATE SET emoji=EXCLUDED.emoji`, [id,member,fields.emoji]);
      else await client.query('DELETE FROM message_reactions WHERE message_id=$1 AND user_id=$2', [id,member]);
    } else {
      if (message.sender !== member) throw new ForbiddenException('Only the sender can change this message.');
      if (message.service_request_card) throw new ForbiddenException('A project request card cannot be edited or deleted.');
      if ('remove' in fields) {
        await client.query("UPDATE messages SET body='',deleted_at=now(),pinned_at=NULL WHERE id=$1", [id]);
        await client.query('DELETE FROM message_files WHERE message_id=$1', [id]);
        await client.query('DELETE FROM message_reactions WHERE message_id=$1', [id]);
        await client.query('UPDATE notifications SET seen=true WHERE inbox_message_id=$1 AND NOT seen', [id]);
      } else {
        if (!fields.body && !message.filename) throw new BadRequestException('Write a message or delete it.');
        await client.query('UPDATE messages SET body=$2,edited_at=now() WHERE id=$1', [id,fields.body]);
      }
    }
    return recipients(client,message.thread_id);
  });
  changed.forEach(notifyInbox);
  if ('remove' in fields) changed.forEach(notifyMember);
  return { ok: true };
}

export async function sendInboxReminders() {
  const { rows } = await db.query<{ user_id: string }>(`
    WITH due AS (
      SELECT own.thread_id,own.user_id,CASE
        WHEN t.title<>'' THEN 'Follow up in ' || t.title || '.'
        WHEN peer.name IS NOT NULL THEN 'Follow up with ' || peer.name || '.'
        ELSE 'Follow up on your conversation.' END AS message
      FROM inbox_members own JOIN inbox_threads t ON t.id=own.thread_id
      LEFT JOIN "user" peer ON peer.id=CASE WHEN t.direct_first=own.user_id THEN t.direct_second ELSE t.direct_first END
      WHERE own.follow_up_at<=now()
      ORDER BY own.follow_up_at,own.thread_id,own.user_id LIMIT 100 FOR UPDATE OF own SKIP LOCKED
    ), sent AS (
      UPDATE inbox_members own SET follow_up_at=NULL FROM due
      WHERE own.thread_id=due.thread_id AND own.user_id=due.user_id
      RETURNING own.user_id,own.thread_id,due.message
    )
    INSERT INTO notifications(user_id,message,category,inbox_thread_id)
      SELECT user_id,message,'Message reminder',thread_id FROM sent RETURNING user_id`);
  for (const user of new Set(rows.map((row) => row.user_id))) {
    notifyInbox(user);
    notifyMember(user);
  }
}

export function startInboxReminders() {
  const deliver = () => void monitorOperation('Inbox reminders','',sendInboxReminders).catch((error: unknown) => {
    console.error('Message reminder delivery failed.', error instanceof Error ? error.message : '');
  });
  deliver();
  setInterval(deliver, 30_000).unref();
}

export async function getInboxFile(member: string, id: number) {
  const { rows: [file] } = await db.query<File>(`SELECT f.filename,f.mime,f.content FROM message_files f
    JOIN messages m ON m.id=f.message_id JOIN inbox_members own ON own.thread_id=m.thread_id
    WHERE f.message_id=$2 AND own.user_id=$1 AND m.id>COALESCE(own.cleared_through,0) AND m.deleted_at IS NULL`, [member,id]);
  if (!file) throw new NotFoundException('This attachment is unavailable.');
  return file;
}
