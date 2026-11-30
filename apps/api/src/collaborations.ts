import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { positiveId } from './access.js';
import { managesCompany } from './company-access.js';
import { db } from './database.js';
import { notifyMember } from './realtime.js';

const memberId = z.string().trim().min(1).max(128);
export const collaboratorTarget = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('person'), id: memberId }),
  z.object({ kind: z.literal('company'), id: positiveId })
]);
export const collaboratorsInput = z.array(collaboratorTarget).max(5).default([]).superRefine((items, context) => {
  const keys = items.map((item) => `${item.kind}:${item.id}`);
  if (new Set(keys).size !== keys.length) context.addIssue({ code: 'custom', message: 'Choose each collaborator once.' });
});
export type CollaboratorTarget = z.output<typeof collaboratorTarget>;

export async function searchCollaborators(viewer: string, type: 'people' | 'companies', query: string) {
  if (type === 'people') {
    return (await db.query(`SELECT 'person' AS kind,u.id,u.name,u.image,COALESCE(p.headline,'') AS headline
      FROM "user" u LEFT JOIN profiles p ON p.user_id=u.id
      LEFT JOIN connections connection ON connection.accepted AND (
        (connection.sender=$1 AND connection.recipient=u.id) OR (connection.recipient=$1 AND connection.sender=u.id))
      WHERE u.id<>$1 AND ($2='' OR strpos(lower(concat_ws(' ',u.name,p.headline)),lower($2))>0)
      ORDER BY (connection.sender IS NOT NULL) DESC,lower(u.name),u.id LIMIT 20`, [viewer,query])).rows;
  }
  return (await db.query(`SELECT 'company' AS kind,company.id,company.name,company.industry AS headline,
      company.logo IS NOT NULL AS "hasLogo",company.updated_at AS "updatedAt"
    FROM professional_companies company
    WHERE $2='' OR strpos(lower(concat_ws(' ',company.name,company.industry,company.description)),lower($2))>0
    ORDER BY ${managesCompany('company.id','$1')} DESC,
      EXISTS(SELECT 1 FROM company_followers follower WHERE follower.company_id=company.id AND follower.user_id=$1) DESC,
      lower(company.name),company.id LIMIT 20`, [viewer,query])).rows;
}

export async function inviteCollaborators(client: PoolClient, postId: number, authorId: string, targets: CollaboratorTarget[]) {
  if (!targets.length) return [] as string[];
  const author = (await client.query<{ name: string }>('SELECT name FROM "user" WHERE id=$1', [authorId])).rows[0];
  const notified = new Set<string>();
  for (const target of targets) {
    if (target.kind === 'person') {
      if (target.id === authorId) throw new ConflictException('You are already the author of this post.');
      const { rows: [invitation] } = await client.query<{ id: number; user_id: string }>(`
        INSERT INTO post_collaborators(post_id,kind,user_id,invited_by)
        SELECT $1,'person',id,$2 FROM "user" WHERE id=$3
        RETURNING id,user_id`, [postId,authorId,target.id]);
      if (!invitation) throw new NotFoundException('A selected collaborator is no longer available.');
      await client.query(`INSERT INTO notifications(user_id,message,category,post_id,post_collaborator_id)
        VALUES($1,$2,'Collaboration',$3,$4)`, [invitation.user_id,`${author?.name ?? 'A member'} invited you to co-author a post.`,postId,invitation.id]);
      notified.add(invitation.user_id);
      continue;
    }
    const { rows: [invitation] } = await client.query<{ id: number; company_id: number; name: string }>(`
      WITH created AS (
        INSERT INTO post_collaborators(post_id,kind,company_id,invited_by)
        SELECT $1,'company',id,$2 FROM professional_companies WHERE id=$3
        RETURNING id,company_id
      ) SELECT created.id,created.company_id,company.name FROM created
        JOIN professional_companies company ON company.id=created.company_id`, [postId,authorId,target.id]);
    if (!invitation) throw new NotFoundException('A selected company page is no longer available.');
    const recipients = await client.query<{ user_id: string }>(`
      WITH recipients AS (
        SELECT owner_id AS user_id FROM professional_companies WHERE id=$1
        UNION SELECT user_id FROM company_members WHERE company_id=$1 AND role='admin'
      ) INSERT INTO notifications(user_id,message,category,post_id,post_collaborator_id)
        SELECT user_id,$2,'Collaboration',$3,$4 FROM recipients RETURNING user_id`,
    [invitation.company_id,`${author?.name ?? 'A member'} invited ${invitation.name} to co-author a post.`,postId,invitation.id]);
    recipients.rows.forEach((recipient) => notified.add(recipient.user_id));
  }
  return [...notified];
}

export async function respondToCollaboration(viewer: string, id: number, action: 'accept' | 'decline' | 'remove') {
  const client = await db.connect();
  const notified = new Set<string>();
  try {
    await client.query('BEGIN');
    const invitation = (await client.query<{
      id: number; post_id: number; author_id: string; user_id: string | null; company_id: number | null;
      status: 'pending' | 'accepted' | 'declined'; target_name: string;
    }>(`SELECT collaboration.id,collaboration.post_id,post.author_id,collaboration.user_id,collaboration.company_id,
        collaboration.status,COALESCE(member.name,company.name) AS target_name
      FROM post_collaborators collaboration JOIN posts post ON post.id=collaboration.post_id
      LEFT JOIN "user" member ON member.id=collaboration.user_id
      LEFT JOIN professional_companies company ON company.id=collaboration.company_id
      WHERE collaboration.id=$1 FOR UPDATE OF collaboration`, [id])).rows[0];
    if (!invitation) throw new NotFoundException('This collaboration invitation is no longer available.');

    if (action === 'remove') {
      if (invitation.author_id !== viewer) throw new ForbiddenException('Only the original author can remove collaborators.');
      if (invitation.status === 'declined') throw new ConflictException('This invitation was already declined.');
      await client.query('DELETE FROM notifications WHERE post_collaborator_id=$1', [id]);
      await client.query('DELETE FROM post_collaborators WHERE id=$1', [id]);
      const message = invitation.status === 'pending'
        ? 'A collaboration invitation was withdrawn.' : 'You were removed from a collaborative post.';
      if (invitation.user_id) {
        await client.query("INSERT INTO notifications(user_id,message,category,post_id) VALUES($1,$2,'Collaboration',$3)",
          [invitation.user_id,message,invitation.post_id]);
        notified.add(invitation.user_id);
      } else if (invitation.company_id) {
        const recipients = await client.query<{ user_id: string }>(`
          WITH recipients AS (SELECT owner_id AS user_id FROM professional_companies WHERE id=$1
            UNION SELECT user_id FROM company_members WHERE company_id=$1 AND role='admin')
          INSERT INTO notifications(user_id,message,category,post_id) SELECT user_id,$2,'Collaboration',$3 FROM recipients
          RETURNING user_id`, [invitation.company_id,message,invitation.post_id]);
        recipients.rows.forEach((recipient) => notified.add(recipient.user_id));
      }
    } else {
      const managesTarget = invitation.company_id ? Boolean((await client.query(`SELECT 1 WHERE ${managesCompany('$1','$2')}`,
        [invitation.company_id,viewer])).rowCount) : invitation.user_id === viewer;
      if (!managesTarget) throw new ForbiddenException('This invitation was not sent to you.');
      if (invitation.status !== 'pending') throw new ConflictException('This invitation has already been answered.');
      await client.query(`UPDATE post_collaborators SET status=$2,responded_at=now() WHERE id=$1`,
        [id,action === 'accept' ? 'accepted' : 'declined']);
      await client.query('UPDATE notifications SET seen=true WHERE post_collaborator_id=$1', [id]);
      const actor = invitation.company_id ? invitation.target_name :
        (await client.query<{ name: string }>('SELECT name FROM "user" WHERE id=$1', [viewer])).rows[0]?.name;
      await client.query("INSERT INTO notifications(user_id,message,category,post_id) VALUES($1,$2,'Collaboration',$3)",
        [invitation.author_id,`${actor ?? 'A collaborator'} ${action === 'accept' ? 'accepted' : 'declined'} your collaboration invitation.`,invitation.post_id]);
      notified.add(invitation.author_id);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  notified.add(viewer);
  notified.forEach(notifyMember);
  return { ok: true };
}
