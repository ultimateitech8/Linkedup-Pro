import { monitorOperation } from './platform-health.js';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { db } from './database.js';
import { listGroupPosts } from './posts.js';
import { notifyMember } from './realtime.js';
import type { Cover } from './publication-cover.js';

type Membership = 'none' | 'active' | 'pending' | 'invited';
type GroupRole = 'member' | 'admin' | 'owner';
type GroupInput = { name: string; description: string; industry: string; location: string; visibility: 'public' | 'private';
  profileImage?: Cover; backgroundImage?: Cover };
type GroupSummary = Omit<GroupInput, 'profileImage' | 'backgroundImage'> & {
  id: number; membership: Membership; role: GroupRole | null; memberCount: number; hasProfileImage: boolean; hasBackgroundImage: boolean;
  notifyPosts: boolean; createdAt: string; activityCount: number;
};
type LockedGroup = Pick<GroupInput, 'name' | 'visibility'> & { ownerId: string; membership: Membership; role: GroupRole | null };
export type MemberDecision = 'invite' | 'approve' | 'decline' | 'promote' | 'demote' | 'transfer' | 'remove';
export type GroupPreferences = {
  allowMemberMessages:boolean; allowMemberConnections:boolean; allowEventInvites:boolean; allowMentions:boolean;
  showMembershipProfile:boolean; showMembershipSearch:boolean; showInDirectory:boolean; showActivityProfile:boolean;
  notifyNewPosts:boolean; notifyComments:boolean; notifyAnnouncements:boolean; notifyMentions:boolean; notifyEvents:boolean; notifyActivity:boolean;
  notificationFrequency:'all'|'important'|'daily'|'weekly'|'none'; showInFeed:boolean; prioritizeContent:boolean; muted:boolean;
  defaultSort:'latest'|'popular'|'recommended';
};

const membershipFields = `COALESCE(m.membership,'none') AS membership,
  CASE WHEN g.owner_id=$1 THEN 'owner' ELSE m.role END AS role,
  COALESCE(m.notify_posts,true) AS "notifyPosts"`;
const viewerMembership = 'LEFT JOIN group_members m ON m.group_id=g.id AND m.user_id=$1';
const groupsQuery = `
  SELECT g.id,g.name,g.description,g.industry,g.location,g.visibility,g.created_at AS "createdAt",
    g.profile_image IS NOT NULL AS "hasProfileImage",g.background_image IS NOT NULL AS "hasBackgroundImage",${membershipFields},
    (SELECT count(*)::int FROM group_members gm WHERE gm.group_id=g.id AND gm.membership='active') AS "memberCount",
    (SELECT count(*)::int FROM posts gp WHERE gp.group_id=g.id AND gp.hidden_at IS NULL AND gp.group_hidden_at IS NULL) AS "activityCount"
  FROM professional_groups g ${viewerMembership}`;
const memberFields = 'u.id,u.name,u.image,COALESCE(p.headline,\'\') AS headline';
const groupPeople = `FROM group_members m JOIN "user" u ON u.id=m.user_id LEFT JOIN profiles p ON p.user_id=u.id`;

function canManage(group: Pick<LockedGroup, 'membership' | 'role'>) {
  return group.membership === 'active' && (group.role === 'admin' || group.role === 'owner');
}

async function withGroup<T>(member: string, id: number, operation: (client: PoolClient, group: LockedGroup) => Promise<T>) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const group = (await client.query<LockedGroup>(
      `SELECT g.name,g.visibility,g.owner_id AS "ownerId",${membershipFields}
      FROM professional_groups g ${viewerMembership} WHERE g.id=$2 FOR UPDATE OF g`, [member, id]
    )).rows[0];
    if (!group) throw new NotFoundException('This group is unavailable.');
    const result = await operation(client, group);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function listGroups(member: string) {
  return (await db.query<GroupSummary>(
    `${groupsQuery} ORDER BY (m.membership='active') DESC NULLS LAST,g.name,g.id LIMIT 200`, [member]
  )).rows;
}

export async function createGroup(member: string, input: GroupInput) {
  return (await db.query<{ id: number }>(
    `WITH created AS (
      INSERT INTO professional_groups(owner_id,name,description,industry,location,visibility,
        profile_image,profile_image_type,background_image,background_image_type)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id
    ), joined AS (
      INSERT INTO group_members(group_id,user_id,membership) SELECT id,$1,'active' FROM created
    ) SELECT id FROM created`, [member, input.name, input.description, input.industry, input.location, input.visibility,
      input.profileImage?.content ?? null,input.profileImage?.mime ?? null,input.backgroundImage?.content ?? null,input.backgroundImage?.mime ?? null]
  )).rows[0];
}

export async function groupImage(id: number, kind: 'profile' | 'background') {
  const column = kind === 'profile' ? 'profile_image' : 'background_image';
  const image = (await db.query<{ content: Buffer; mime: string }>(
    `SELECT ${column} AS content,${column}_type AS mime FROM professional_groups WHERE id=$1 AND ${column} IS NOT NULL`,[id]
  )).rows[0];
  if (!image) throw new NotFoundException('This group image is unavailable.');
  return image;
}

export async function viewGroup(member: string, id: number) {
  const group = (await db.query<GroupSummary>(`${groupsQuery} WHERE g.id=$2`, [member, id])).rows[0];
  if (!group) throw new NotFoundException('This group is unavailable.');

  const visible = group.visibility === 'public' || group.membership === 'active';
  const manage = canManage(group);
  const [posts, members, requests, invitees, hidden] = await Promise.all([
    visible ? listGroupPosts(member, id) : null,
    group.membership === 'active' ? db.query(
      `SELECT ${memberFields},CASE WHEN u.id=g.owner_id THEN 'owner' ELSE m.role END AS role
       ${groupPeople} JOIN professional_groups g ON g.id=m.group_id
       LEFT JOIN group_member_preferences preference ON preference.group_id=m.group_id AND preference.user_id=m.user_id
       WHERE m.group_id=$1 AND m.membership='active' AND (m.user_id=$2 OR $3 OR COALESCE(preference.show_in_directory,true))
       ORDER BY (u.id=g.owner_id) DESC,(m.role='admin') DESC,u.name,u.id LIMIT 150`, [id,member,manage]
    ) : null,
    manage ? db.query(
      `SELECT ${memberFields},m.created_at AS "requestedAt"
       ${groupPeople} WHERE m.group_id=$1 AND m.membership='pending' ORDER BY m.created_at,u.id LIMIT 100`, [id]
    ) : null,
    group.membership === 'active' ? db.query(
      `SELECT ${memberFields},COALESCE(p.location,'') AS location,
        COALESCE((SELECT experience.organization FROM profile_entries experience
          WHERE experience.user_id=u.id AND experience.kind='experience' AND btrim(experience.organization)<>''
          ORDER BY experience.current DESC,experience.id DESC LIMIT 1),'') AS company
       FROM connections c JOIN "user" u ON u.id=CASE WHEN c.sender=$1 THEN c.recipient ELSE c.sender END
       LEFT JOIN profiles p ON p.user_id=u.id
       WHERE c.accepted AND (c.sender=$1 OR c.recipient=$1) AND NOT EXISTS (
         SELECT 1 FROM group_members target WHERE target.group_id=$2 AND target.user_id=u.id
       ) ORDER BY u.name,u.id LIMIT 100`, [member, id]
    ) : null,
    manage ? db.query(
      `SELECT post.id,post.group_topic AS topic,post.body,u.name AS author FROM posts post JOIN "user" u ON u.id=post.author_id
       WHERE post.group_id=$1 AND post.group_hidden_at IS NOT NULL AND post.hidden_at IS NULL
       ORDER BY post.group_hidden_at DESC LIMIT 100`, [id]
    ) : null
  ]);
  return {
    group, posts: posts?.rows ?? [], members: members?.rows ?? [],
    requests: requests?.rows ?? [], invitees: invitees?.rows ?? [], hidden: hidden?.rows ?? []
  };
}

export async function changeMembership(member: { id: string; name: string }, id: number, action: 'join' | 'leave') {
  const recipients = await withGroup(member.id, id, async (client, group) => {
    if (action === 'leave') {
      if (group.ownerId === member.id) throw new ConflictException('Transfer ownership before leaving this group.');
      await client.query('DELETE FROM group_members WHERE group_id=$1 AND user_id=$2', [id, member.id]);
      return [];
    }
    if (group.membership === 'active' || group.membership === 'pending') return [];
    const status = group.visibility === 'public' || group.membership === 'invited' ? 'active' : 'pending';
    await client.query(
      `INSERT INTO group_members(group_id,user_id,membership) VALUES($1,$2,$3)
       ON CONFLICT(group_id,user_id) DO UPDATE SET membership=EXCLUDED.membership,created_at=now()`, [id, member.id, status]
    );
    if (status === 'active') return [];
    const notices = await client.query<{ user_id: string }>(
      `INSERT INTO notifications(user_id,message,category)
       SELECT user_id,$4,'Groups' FROM group_members WHERE group_id=$1 AND membership='active' AND user_id<>$2
         AND (role='admin' OR user_id=$3) RETURNING user_id`,
      [id, member.id, group.ownerId, `${member.name} requested to join ${group.name}.`]
    );
    return notices.rows.map((notice) => notice.user_id);
  });
  recipients.forEach(notifyMember);
}

export async function updateGroupSettings(member: string, id: number, notifyPosts: boolean) {
  const result = await db.query(
    "UPDATE group_members SET notify_posts=$3 WHERE group_id=$1 AND user_id=$2 AND membership='active'",[id,member,notifyPosts]
  );
  if (!result.rowCount) throw new ForbiddenException('Join this group before updating group settings.');
  return { ok:true };
}

const preferenceSelect = `
  COALESCE(p.allow_member_messages,true) AS "allowMemberMessages",
  COALESCE(p.allow_member_connections,true) AS "allowMemberConnections",
  COALESCE(p.allow_event_invites,true) AS "allowEventInvites",COALESCE(p.allow_mentions,true) AS "allowMentions",
  COALESCE(p.show_membership_profile,true) AS "showMembershipProfile",
  COALESCE(p.show_membership_search,true) AS "showMembershipSearch",COALESCE(p.show_in_directory,true) AS "showInDirectory",
  COALESCE(p.show_activity_profile,true) AS "showActivityProfile",COALESCE(p.notify_new_posts,true) AS "notifyNewPosts",
  COALESCE(p.notify_comments,true) AS "notifyComments",COALESCE(p.notify_announcements,true) AS "notifyAnnouncements",
  COALESCE(p.notify_mentions,true) AS "notifyMentions",COALESCE(p.notify_events,true) AS "notifyEvents",
  COALESCE(p.notify_activity,false) AS "notifyActivity",COALESCE(p.notification_frequency,'all') AS "notificationFrequency",
  COALESCE(p.show_in_feed,true) AS "showInFeed",COALESCE(p.prioritize_content,false) AS "prioritizeContent",
  COALESCE(p.muted,false) AS muted,COALESCE(p.default_sort,'latest') AS "defaultSort"`;

export async function getGroupPreferences(member:string,id:number) {
  const result = (await db.query(`${`SELECT g.id,g.name,g.rules,m.membership,m.created_at AS "joinedAt",
    CASE WHEN g.owner_id=$1 THEN 'owner' ELSE m.role END AS role,g.owner_id AS "ownerId",owner.name AS "ownerName",${preferenceSelect}
    FROM professional_groups g JOIN group_members m ON m.group_id=g.id AND m.user_id=$1
    JOIN "user" owner ON owner.id=g.owner_id LEFT JOIN group_member_preferences p ON p.group_id=g.id AND p.user_id=$1
    WHERE g.id=$2 AND m.membership='active'`}`,[member,id])).rows[0];
  if (!result) throw new ForbiddenException('Join this group to manage personal group settings.');
  return result;
}

const preferenceColumns: Record<keyof GroupPreferences,string> = {
  allowMemberMessages:'allow_member_messages',allowMemberConnections:'allow_member_connections',allowEventInvites:'allow_event_invites',
  allowMentions:'allow_mentions',showMembershipProfile:'show_membership_profile',showMembershipSearch:'show_membership_search',
  showInDirectory:'show_in_directory',showActivityProfile:'show_activity_profile',notifyNewPosts:'notify_new_posts',
  notifyComments:'notify_comments',notifyAnnouncements:'notify_announcements',notifyMentions:'notify_mentions',notifyEvents:'notify_events',
  notifyActivity:'notify_activity',notificationFrequency:'notification_frequency',showInFeed:'show_in_feed',
  prioritizeContent:'prioritize_content',muted:'muted',defaultSort:'default_sort'
};

export async function saveGroupPreferences(member:string,id:number,changes:Partial<GroupPreferences>) {
  const entries = Object.entries(changes) as [keyof GroupPreferences,GroupPreferences[keyof GroupPreferences]][];
  if (!entries.length) return getGroupPreferences(member,id);
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const membership = await client.query("SELECT 1 FROM group_members WHERE group_id=$1 AND user_id=$2 AND membership='active' FOR UPDATE",[id,member]);
    if (!membership.rowCount) throw new ForbiddenException('Join this group to manage personal group settings.');
    await client.query(`INSERT INTO group_member_preferences(group_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING`,[id,member]);
    const updates = entries.map(([key],index) => `${preferenceColumns[key]}=$${index+3}`).join(',');
    await client.query(`UPDATE group_member_preferences SET ${updates},updated_at=now() WHERE group_id=$1 AND user_id=$2`,
      [id,member,...entries.map(([,value]) => value)]);
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
  return getGroupPreferences(member,id);
}

export async function reportGroup(member:string,id:number,reason:string) {
  const { rows:[result] } = await db.query(`WITH target AS (SELECT id FROM professional_groups WHERE id=$1), reported AS (
    INSERT INTO group_reports(group_id,user_id,reason) SELECT id,$2,$3 FROM target ON CONFLICT DO NOTHING
  ) SELECT EXISTS(SELECT 1 FROM target) AS found`,[id,member,reason]);
  if (!result.found) throw new NotFoundException('This group is unavailable.');
  return { ok:true };
}

export async function inviteConnections(member:{ id:string; name:string },id:number,targets:string[]) {
  const recipients = await withGroup(member.id,id,async (client,group) => {
    if (group.membership !== 'active') throw new ForbiddenException('Join this group before inviting connections.');
    if (!targets.length || targets.includes(member.id)) throw new BadRequestException('Choose one or more of your connections.');
    const invited = await client.query<{ user_id:string }>(`WITH selected AS (
      SELECT DISTINCT unnest($3::text[]) AS user_id
    ), eligible AS (
      SELECT selected.user_id FROM selected WHERE EXISTS (
        SELECT 1 FROM connections connection WHERE connection.accepted AND
          ((connection.sender=$2 AND connection.recipient=selected.user_id) OR
           (connection.sender=selected.user_id AND connection.recipient=$2))
      ) AND NOT EXISTS (
        SELECT 1 FROM group_members existing WHERE existing.group_id=$1 AND existing.user_id=selected.user_id
      )
    ) INSERT INTO group_members(group_id,user_id,membership)
      SELECT $1,user_id,'invited' FROM eligible ON CONFLICT DO NOTHING RETURNING user_id`,[id,member.id,targets]);
    if (invited.rows.length !== targets.length) {
      throw new ConflictException('One or more selected connections are already members, pending, invited, or unavailable.');
    }
    await client.query(`INSERT INTO notifications(user_id,message,category)
      SELECT unnest($1::text[]),$2,'Groups'`,[invited.rows.map((row) => row.user_id),`${member.name} invited you to ${group.name}.`]);
    return invited.rows.map((row) => row.user_id);
  });
  recipients.forEach(notifyMember);
  return { invited:recipients.length };
}

export async function sendGroupDigests() {
  const notices = await db.query<{ user_id:string }>(`WITH due AS (
    SELECT preference.group_id,preference.user_id,preference.notification_frequency,
      COALESCE(preference.last_digest_at,CASE WHEN preference.notification_frequency='daily'
        THEN now()-interval '1 day' ELSE now()-interval '7 days' END) AS since
    FROM group_member_preferences preference JOIN group_members membership
      ON membership.group_id=preference.group_id AND membership.user_id=preference.user_id
    WHERE membership.membership='active' AND preference.notify_new_posts AND NOT preference.muted
      AND preference.notification_frequency IN ('daily','weekly')
      AND (preference.last_digest_at IS NULL OR preference.last_digest_at<=now()-CASE
        WHEN preference.notification_frequency='daily' THEN interval '1 day' ELSE interval '7 days' END)
  ), counted AS (
    SELECT due.group_id,due.user_id,count(post.id)::int AS total
    FROM due LEFT JOIN posts post ON post.group_id=due.group_id AND post.author_id<>due.user_id
      AND post.created_at>due.since AND post.hidden_at IS NULL AND post.group_hidden_at IS NULL
    GROUP BY due.group_id,due.user_id
  ), marked AS (
    UPDATE group_member_preferences preference SET last_digest_at=now() FROM due
    WHERE preference.group_id=due.group_id AND preference.user_id=due.user_id
    RETURNING preference.group_id,preference.user_id
  ) INSERT INTO notifications(user_id,message,category)
    SELECT counted.user_id,counted.total || ' new group ' || CASE WHEN counted.total=1 THEN 'post' ELSE 'posts' END ||
      ' in ' || groups.name || '.','Groups'
    FROM counted JOIN marked USING(group_id,user_id) JOIN professional_groups groups ON groups.id=counted.group_id
    WHERE counted.total>0 RETURNING user_id`);
  notices.rows.forEach((notice) => notifyMember(notice.user_id));
}

export function startGroupDigests() {
  const deliver = () => void monitorOperation('Group digests','',sendGroupDigests).catch((error:unknown) => {
    console.error('Group digest delivery failed.',error instanceof Error ? error.message : '');
  });
  deliver();
  setInterval(deliver,60_000).unref();
}

export async function reviewMember(member: { id: string; name: string }, id: number, target: string, action: MemberDecision) {
  if (target === member.id) throw new BadRequestException('Choose another member of the group.');
  await withGroup(member.id, id, async (client, group) => {
    if (!canManage(group)) throw new ForbiddenException('Group admin access is required.');
    const entry = (await client.query<{ membership: Membership; role: GroupRole }>(
      'SELECT membership,role FROM group_members WHERE group_id=$1 AND user_id=$2', [id, target]
    )).rows[0];

    if (action === 'invite') {
      if (entry) throw new ConflictException('This person already has a membership, request, or invitation.');
      const invited = await client.query(
        `INSERT INTO group_members(group_id,user_id,membership)
         SELECT $1,$3,'invited' FROM connections WHERE accepted
           AND ((sender=$2 AND recipient=$3) OR (sender=$3 AND recipient=$2))`, [id, member.id, target]
      );
      if (!invited.rowCount) throw new BadRequestException('Choose one of your accepted connections.');
      await client.query("INSERT INTO notifications(user_id,message,category) VALUES($1,$2,'Groups')",
        [target, `${member.name} invited you to ${group.name}.`]);
      return;
    }

    if (action === 'approve' || action === 'decline') {
      if (entry?.membership !== 'pending') throw new ConflictException('This membership request is no longer pending.');
      if (action === 'approve') {
        await client.query("UPDATE group_members SET membership='active' WHERE group_id=$1 AND user_id=$2", [id, target]);
      } else {
        await client.query('DELETE FROM group_members WHERE group_id=$1 AND user_id=$2', [id, target]);
      }
      const message = action === 'approve' ? `Your request to join ${group.name} was approved.` :
        `Your request to join ${group.name} was declined.`;
      await client.query("INSERT INTO notifications(user_id,message,category) VALUES($1,$2,'Groups')", [target, message]);
      return;
    }

    if (entry?.membership !== 'active') throw new NotFoundException('This member is no longer in the group.');
    if (target === group.ownerId) throw new ForbiddenException('Group ownership can only be changed by the owner.');
    if (action === 'remove') {
      if (entry.role === 'admin' && group.role !== 'owner') throw new ForbiddenException('Only the owner can remove an admin.');
      await client.query('DELETE FROM group_members WHERE group_id=$1 AND user_id=$2', [id, target]);
      await client.query("INSERT INTO notifications(user_id,message,category) VALUES($1,$2,'Groups')",
        [target, `You were removed from ${group.name}.`]);
      return;
    }

    if (group.role !== 'owner') throw new ForbiddenException('Only the owner can change group roles.');
    if (action === 'transfer') {
      await client.query('UPDATE professional_groups SET owner_id=$2 WHERE id=$1', [id, target]);
      await client.query("UPDATE group_members SET role='admin' WHERE group_id=$1 AND user_id=$2", [id, member.id]);
      await client.query("INSERT INTO notifications(user_id,message,category) VALUES($1,$2,'Groups')",
        [target, `${member.name} transferred ownership of ${group.name} to you.`]);
      return;
    }
    await client.query('UPDATE group_members SET role=$3 WHERE group_id=$1 AND user_id=$2',
      [id, target, action === 'promote' ? 'admin' : 'member']);
    const message = action === 'promote' ? `You’re now an admin of ${group.name}.` : `Your role in ${group.name} changed to member.`;
    await client.query("INSERT INTO notifications(user_id,message,category) VALUES($1,$2,'Groups')", [target, message]);
  });
  notifyMember(target);
}

export async function startDiscussion(member: string, id: number, topic: string, body: string) {
  return withGroup(member, id, async (client, group) => {
    if (group.membership !== 'active') throw new ForbiddenException('Join this group to start a discussion.');
    return (await client.query<{ id: number }>(
      'INSERT INTO posts(author_id,group_id,group_topic,body) VALUES($1,$2,$3,$4) RETURNING id', [member, id, topic, body]
    )).rows[0];
  });
}

export async function moderateDiscussion(member: string, id: number, post: number, action: 'hide' | 'restore') {
  await withGroup(member, id, async (client, group) => {
    if (!canManage(group)) throw new ForbiddenException('Group admin access is required.');
    const result = await client.query(
      `UPDATE posts SET group_hidden_at=CASE WHEN $3 THEN now() ELSE NULL END
       WHERE id=$1 AND group_id=$2 AND hidden_at IS NULL AND (group_hidden_at IS NULL)=$3`, [post, id, action === 'hide']
    );
    if (!result.rowCount) throw new NotFoundException('This discussion is unavailable.');
  });
}
