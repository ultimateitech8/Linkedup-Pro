import { monitorOperation } from './platform-health.js';
import { BadRequestException, ForbiddenException, Logger, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { positiveId } from './access.js';
import { videoUrl } from './article-document.js';
import { collaboratorsInput, inviteCollaborators } from './collaborations.js';
import { db, emailEnabled } from './database.js';
import { openJob } from './jobs-query.js';
import { canParticipate, canReadPost, visiblePosts } from './posts.js';
import { webUrl } from './profile-details.js';
import { validateCover } from './publication-cover.js';
import { notifyMember } from './realtime.js';
import { validatePdf, type ResumeUpload } from './resume.js';

const audience = z.enum(['members','connections']);
const commentAudience = z.enum(['members','connections','none']);
const celebration = z.enum(['New role','Work anniversary','Milestone']);
const poll = z.object({
  question: z.string().trim().min(1).max(220),
  options: z.array(z.string().trim().min(1).max(80)).min(2).max(4)
    .refine((options) => new Set(options.map((option) => option.toLowerCase())).size === options.length, 'Use different poll options.'),
  days: z.union([z.literal(1),z.literal(3),z.literal(7),z.literal(14)])
});
const dateTime = z.iso.datetime({ offset: true });
const body = z.string().trim().max(3000);

export const feedPostInput = z.object({
  body: body.default(''), audience: audience.default('members'), commentAudience: commentAudience.default('members'), groupId: positiveId.optional(),
  link: webUrl, video: z.string().trim().max(2048).default('').transform((value) => value ? videoUrl(value) : ''),
  jobId: positiveId.optional(), celebration: celebration.optional(), poll: poll.optional(), publishAt: dateTime.optional(),
  mentionedMembers: z.array(z.string().trim().min(1).max(128)).max(5).default([]),
  mentionedCompanies: z.array(positiveId).max(5).default([]),
  collaborators: collaboratorsInput,
  attachmentAlts: z.array(z.string().trim().max(240)).max(5).default([])
});
export const editFeedText = z.object({ body, audience });
export const scheduleUpdate = z.object({ publishAt: dateTime });
export type FeedPostInput = z.output<typeof feedPostInput>;
type Attachment = { filename: string; mime: string; alt: string; data: Buffer };
type PublishedInput = Omit<FeedPostInput, 'publishAt' | 'attachmentAlts'>;
const logger = new Logger('FeedPublishing');

function validateFuture(value: string) {
  if (Date.parse(value) <= Date.now()) throw new BadRequestException('Choose a publish time in the future.');
}

function validateAttachments(files: ResumeUpload[], alts: string[]): Attachment[] {
  const attachments = files.map((file, index) => {
    if (file.originalname.toLowerCase().endsWith('.pdf') || file.mimetype === 'application/pdf') {
      const pdf = validatePdf(file, 'document');
      return { filename: pdf.filename, mime: 'application/pdf', data: pdf.content, alt: '' };
    }
    const image = validateCover(file)!;
    const extension = image.mime.split('/')[1];
    return { filename: `image-${index + 1}.${extension}`, mime: image.mime, data: image.content, alt: alts[index] ?? '' };
  });
  if (attachments.length > 1 && attachments.some((file) => file.mime === 'application/pdf')) {
    throw new BadRequestException('Attach one PDF or up to five photos.');
  }
  return attachments;
}

async function saveAttachments(client: PoolClient, attachments: Attachment[], postId: number | null, scheduleId: number | null) {
  for (const [position, file] of attachments.entries()) {
    await client.query(`INSERT INTO feed_attachments(post_id,scheduled_id,position,filename,content_type,alt,content)
      VALUES ($1,$2,$3,$4,$5,$6,$7)`, [postId,scheduleId,position,file.filename,file.mime,file.alt,file.data]);
  }
}

async function publishPost(client: PoolClient, member: string, input: PublishedInput) {
  const { rows: [post] } = await client.query<{ id: number }>(`
    INSERT INTO posts(author_id,body,audience,comment_audience,group_id,link_url,video_url,shared_job_id,celebration,mentioned_members,mentioned_companies)
    VALUES ($1,$2,$3,$4,$5,NULLIF($6,''),NULLIF($7,''),
      (SELECT id FROM jobs WHERE id=$8),$9,
      ARRAY(SELECT id FROM "user" WHERE id=ANY($10::text[]) AND ($12 OR "emailVerified") AND id<>$1),
      ARRAY(SELECT id FROM professional_companies WHERE id=ANY($11::int[]))) RETURNING id`,
  [member,input.body,input.audience,input.commentAudience,input.groupId ?? null,input.link,input.video,input.jobId ?? null,input.celebration ?? null,
    input.mentionedMembers ?? [],input.mentionedCompanies ?? [],!emailEnabled]);
  if (input.poll) {
    await client.query(`INSERT INTO post_polls(post_id,question,options,closes_at)
      VALUES ($1,$2,$3,now()+make_interval(days => $4))`, [post.id,input.poll.question,input.poll.options,input.poll.days]);
  }
  const mentions = await client.query<{ user_id: string }>(`INSERT INTO notifications(user_id,message,category,post_id)
    SELECT items.id,author.name || ' mentioned you in a post.','Mentions',post.id
    FROM posts post JOIN "user" author ON author.id=post.author_id CROSS JOIN LATERAL unnest(post.mentioned_members) items(id)
    WHERE post.id=$1 AND (post.group_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM group_member_preferences preference WHERE preference.group_id=post.group_id AND preference.user_id=items.id
        AND (NOT preference.allow_mentions OR NOT preference.notify_mentions OR preference.muted OR preference.notification_frequency='none')
    )) AND (post.audience='members' OR EXISTS(SELECT 1 FROM connections c WHERE c.accepted
      AND least(c.sender,c.recipient)=least(items.id,post.author_id) AND greatest(c.sender,c.recipient)=greatest(items.id,post.author_id)))
    RETURNING user_id`, [post.id]);
  const collaborationRecipients = await inviteCollaborators(client,post.id,member,input.collaborators ?? []);
  const groupRecipients = input.groupId ? (await client.query<{ user_id:string }>(`
    INSERT INTO notifications(user_id,message,category,post_id)
    SELECT gm.user_id,author.name || ' posted in ' || groups.name || '.','Groups',post.id
    FROM posts post JOIN "user" author ON author.id=post.author_id
      JOIN professional_groups groups ON groups.id=post.group_id
      JOIN group_members gm ON gm.group_id=groups.id
    LEFT JOIN group_member_preferences preference ON preference.group_id=gm.group_id AND preference.user_id=gm.user_id
    WHERE post.id=$1 AND gm.membership='active' AND gm.notify_posts AND gm.user_id<>$2
      AND COALESCE(preference.notify_new_posts,true) AND NOT COALESCE(preference.muted,false)
      AND COALESCE(preference.notification_frequency,'all')='all'
    RETURNING user_id`,[post.id,member])).rows.map((row) => row.user_id) : [];
  return { id: post.id, notified: [...new Set([...mentions.rows.map((row) => row.user_id),...collaborationRecipients,...groupRecipients])] };
}

async function canPostToGroup(client: PoolClient, member: string, groupId: number) {
  return Boolean((await client.query(
    "SELECT 1 FROM group_members WHERE group_id=$1 AND user_id=$2 AND membership='active'", [groupId,member]
  )).rowCount);
}

export async function createFeedPost(member: string, fields: FeedPostInput, files: ResumeUpload[]) {
  const { publishAt, attachmentAlts, ...input } = fields;
  const attachments = validateAttachments(files, attachmentAlts);
  if (!input.body && !input.poll && !input.link && !input.video && !input.jobId && !input.celebration && !attachments.length) {
    throw new BadRequestException('Write something or add content to your post.');
  }
  if (input.poll && (attachments.length || input.video || input.jobId || input.celebration)) {
    throw new BadRequestException('Publish the poll with text or a link.');
  }
  if (input.video && attachments.length) throw new BadRequestException('Add a video link or upload attachments.');
  if (publishAt) validateFuture(publishAt);

  const client = await db.connect();
  try {
    await client.query('BEGIN');
    if (input.groupId && !(await canPostToGroup(client, member, input.groupId))) {
      throw new ForbiddenException('Join this group before posting to it.');
    }
    if (input.jobId && !(await client.query(`SELECT 1 FROM jobs j WHERE id=$1 AND ${openJob}`, [input.jobId])).rowCount) {
      throw new NotFoundException('Choose an open job to share.');
    }
    if (publishAt) {
      const { rows: [schedule] } = await client.query<{ id: number }>(`
        INSERT INTO scheduled_feed_posts(user_id,publish_at,payload) VALUES($1,$2,$3) RETURNING id`,
      [member,publishAt,JSON.stringify(input)]);
      await saveAttachments(client, attachments, null, schedule.id);
      await client.query('COMMIT');
      return { id: schedule.id, scheduled: true };
    }
    const { id, notified } = await publishPost(client, member, input);
    await saveAttachments(client, attachments, id, null);
    await client.query('COMMIT');
    for (const recipient of notified) notifyMember(recipient);
    return { ok: true, id, scheduled: false };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function listScheduledPosts(member: string) {
  const { rows } = await db.query(`SELECT s.id,s.publish_at AS "publishAt",s.payload->>'body' AS body,
    s.payload->>'audience' AS audience,s.payload#>>'{poll,question}' AS question,
    s.payload->>'celebration' AS celebration,
    (SELECT count(*)::int FROM feed_attachments f WHERE f.scheduled_id=s.id) AS "attachmentCount"
    FROM scheduled_feed_posts s WHERE s.user_id=$1 ORDER BY s.publish_at,s.id LIMIT 100`, [member]);
  return rows;
}

export async function updateScheduledPost(member: string, id: number, publishAt: string) {
  validateFuture(publishAt);
  if (!(await db.query('UPDATE scheduled_feed_posts SET publish_at=$3 WHERE id=$1 AND user_id=$2', [id,member,publishAt])).rowCount) {
    throw new NotFoundException('This scheduled post is no longer available.');
  }
  return { ok: true };
}

export async function cancelScheduledPost(member: string, id: number) {
  if (!(await db.query('DELETE FROM scheduled_feed_posts WHERE id=$1 AND user_id=$2', [id,member])).rowCount) {
    throw new NotFoundException('This scheduled post is no longer available.');
  }
  return { ok: true };
}

export async function editPostText(owner: string, id: number, fields: z.output<typeof editFeedText>) {
  const result = await db.query(`UPDATE posts post SET body=$3,audience=$4,edited_at=now()
    WHERE id=$1 AND author_id=$2 AND post.group_id IS NULL AND post.event_id IS NULL AND post.company_id IS NULL AND ${visiblePosts}
      AND ($3<>'' OR image IS NOT NULL OR link_url IS NOT NULL OR video_url IS NOT NULL OR shared_job_id IS NOT NULL OR celebration IS NOT NULL
        OR EXISTS(SELECT 1 FROM post_polls WHERE post_id=$1)
        OR EXISTS(SELECT 1 FROM feed_attachments WHERE post_id=$1))`, [id,owner,fields.body,fields.audience]);
  if (!result.rowCount) throw new NotFoundException('This post is unavailable for editing. Text-only posts need a message.');
  return { ok: true };
}

export async function voteInPoll(member: string, id: number, choice: number) {
  const result = await db.query(`INSERT INTO post_poll_votes(post_id,user_id,choice)
    SELECT post.id,$1,$3 FROM post_polls poll JOIN posts post ON post.id=poll.post_id
    WHERE poll.post_id=$2 AND poll.closes_at>now() AND $3>=0 AND $3<cardinality(poll.options)
      AND ${visiblePosts} AND ${canReadPost} AND (${canParticipate})
    ON CONFLICT(post_id,user_id) DO UPDATE SET choice=EXCLUDED.choice`, [member,id,choice]);
  if (!result.rowCount) throw new NotFoundException('This poll is closed or unavailable.');
  return { ok: true };
}

export async function feedAttachment(member: string, id: number, attachment: number) {
  const { rows: [file] } = await db.query<{ filename: string; mime: string; content: Buffer }>(`
    SELECT f.filename,f.content_type AS mime,f.content FROM feed_attachments f JOIN posts post ON post.id=f.post_id
    WHERE post.id=$2 AND f.id=$3 AND ${visiblePosts} AND ${canReadPost}`, [member,id,attachment]);
  if (!file) throw new NotFoundException('This attachment is unavailable.');
  return file;
}

export async function publishDuePosts() {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query<{ id: number; user_id: string; payload: PublishedInput }>(`
      SELECT id,user_id,payload FROM scheduled_feed_posts WHERE publish_at<=now()
      ORDER BY publish_at,id LIMIT 20 FOR UPDATE SKIP LOCKED`);
    const recipients = new Set<string>();
    for (const item of rows) {
      if (item.payload.groupId && !(await canPostToGroup(client, item.user_id, item.payload.groupId))) {
        await client.query('DELETE FROM scheduled_feed_posts WHERE id=$1', [item.id]);
        await client.query("INSERT INTO notifications(user_id,message,category) VALUES ($1,'Your scheduled group post was cancelled because you are no longer a member.','Posts')", [item.user_id]);
        recipients.add(item.user_id);
        continue;
      }
      const { id, notified } = await publishPost(client, item.user_id, item.payload);
      await client.query('UPDATE feed_attachments SET post_id=$2,scheduled_id=NULL WHERE scheduled_id=$1', [item.id,id]);
      await client.query('DELETE FROM scheduled_feed_posts WHERE id=$1', [item.id]);
      await client.query("INSERT INTO notifications(user_id,message,category) VALUES ($1,'Your scheduled post was published.','Posts')", [item.user_id]);
      recipients.add(item.user_id);
      for (const recipient of notified) recipients.add(recipient);
    }
    await client.query('COMMIT');
    for (const recipient of recipients) notifyMember(recipient);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function startScheduledPosts() {
  let running = false;
  async function tick() {
    if (running) return;
    running = true;
    try { await monitorOperation('Scheduled posts','',publishDuePosts); }
    catch (error) { logger.error('Scheduled posts could not be published.', error instanceof Error ? error.stack : String(error)); }
    finally { running = false; }
  }
  void tick();
  setInterval(() => void tick(), 10_000).unref();
}
