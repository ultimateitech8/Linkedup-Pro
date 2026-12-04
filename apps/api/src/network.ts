import { z } from 'zod';
import { db, demoAdminEmail, emailEnabled } from './database.js';
import { openJob } from './jobs-query.js';
import { canReadPost, visiblePosts } from './posts.js';

export const memberId = z.string().trim().min(1).max(128);
const term = z.string().trim().max(120).default('');
export const offsetField = z.coerce.number().int().min(0).max(100_000).default(0);
export const peopleQuery = z.object({
  view: z.enum(['discover','connections','received','sent','following','followers']).default('discover'),
  q: term, company: term, school: term, location: term, skill: term, project: term,
  open: z.enum(['yes','']).default(''), verified: z.enum(['yes','']).default(''),
  sort: z.enum(['relevant','name','recent']).default('relevant'),
  offset: offsetField
});

export function eligibleMember(alias: string) {
  return `(${alias}."emailVerified" OR NOT ${emailEnabled})
    AND ${alias}.email <> '${demoAdminEmail}'
    AND NOT EXISTS(SELECT 1 FROM platform_suspensions suspended WHERE suspended.member_id=${alias}.id)`;
}

export const paired = (left: string, right: string) => `least(c.sender,c.recipient)=least(${left}::text,${right}::text)
  AND greatest(c.sender,c.recipient)=greatest(${left}::text,${right}::text)`;

export const acceptedPair = (left: string, right: string) =>
  `EXISTS(SELECT 1 FROM connections c WHERE c.accepted AND ${paired(left,right)})`;

const connections = `SELECT recipient AS id FROM connections WHERE sender=$1 AND accepted
  UNION ALL SELECT sender FROM connections WHERE recipient=$1 AND accepted`;

const viewConditions = {
  discover: "relationship.sender IS NULL AND NOT EXISTS(SELECT 1 FROM hidden_network_suggestions h WHERE h.viewer_id=$1 AND h.member_id=u.id)",
  connections: 'relationship.accepted',
  received: 'relationship.recipient=$1 AND NOT relationship.accepted AND relationship.ignored_at IS NULL',
  sent: 'relationship.sender=$1 AND NOT relationship.accepted',
  following: 'following.followed_id IS NOT NULL',
  followers: 'follower.follower_id IS NOT NULL'
};
const sortOrders = {
  relevant: 'COALESCE(mutual.count,0) DESC, (shared.company_match IS NOT NULL) DESC, (shared.school_match IS NOT NULL) DESC, similarities.count DESC, proof.id DESC NULLS LAST, lower(u.name), u.id',
  recent: '"relationshipAt" DESC NULLS LAST, lower(u.name), u.id',
  name: 'lower(u.name), u.id'
};
const pageSize = 12;
function pageOf<T>(rows: T[], offset: number) {
  return { items: rows.slice(0, pageSize), next: rows.length > pageSize && offset + pageSize <= 100_000 ? offset + pageSize : null };
}

export async function networkPeople(viewer: string, filter: z.output<typeof peopleQuery>) {
  const switches = filter.view === 'discover' ? filter.sort : filter.sort === 'relevant' ? 'recent' : filter.sort;
  const { rows } = await db.query(`WITH my_connections AS MATERIALIZED (${connections}),
    mutual_connections AS (
      SELECT CASE WHEN edge.sender=peer.id THEN edge.recipient ELSE edge.sender END AS member_id,
        count(*)::int AS count,min(peer.id) AS sample_id
      FROM my_connections peer JOIN "user" mutual_user ON mutual_user.id=peer.id
      JOIN connections edge ON edge.accepted AND (edge.sender=peer.id OR edge.recipient=peer.id)
      WHERE ${eligibleMember('mutual_user')} GROUP BY 1
    ),
    my_entries AS MATERIALIZED (
      SELECT DISTINCT kind,lower(btrim(organization)) AS name FROM profile_entries
      WHERE user_id=$1 AND kind IN ('experience','education') AND btrim(organization)<>''
    )
    SELECT u.id,u.name,u.image,COALESCE(p.headline,'') AS headline,COALESCE(p.location,'') AS location,
      CASE WHEN $11='discover' THEN EXISTS(SELECT 1 FROM profile_media media WHERE media.user_id=u.id AND media.kind='banner') END AS "hasBanner",
      CASE WHEN relationship.accepted THEN 'connected' WHEN relationship.sender=$1 THEN 'sent'
        WHEN relationship.recipient=$1 AND relationship.ignored_at IS NULL THEN 'received' ELSE 'none' END AS connection,
      following.followed_id IS NOT NULL AS following, COALESCE(p.open_to_collaborate,false) AS "openToCollaborate",
      COALESCE(mutual.count,0) AS "mutualCount", shared.company_match AS "sharedCompany", shared.school_match AS "sharedSchool",
      CASE WHEN mutual_contact.id IS NOT NULL THEN json_build_object('name',mutual_contact.name,'image',mutual_contact.image) END AS "mutualContact",
      similarities.skill AS "sharedSkill",
      CASE WHEN $11 IN ('received','sent') THEN relationship.invitation_note END AS note,
      CASE $11 WHEN 'discover' THEN u."createdAt" WHEN 'connections' THEN relationship.accepted_at WHEN 'following' THEN following.followed_at
        WHEN 'followers' THEN follower.followed_at ELSE relationship.requested_at END AS "relationshipAt",
      CASE WHEN proof.id IS NOT NULL THEN json_build_object('id',proof.id,'title',proof.title,'contribution',proof.contribution,
        'verifier',proof.verifier,'url',proof.url) END AS project
    FROM "user" u LEFT JOIN profiles p ON p.user_id=u.id
    LEFT JOIN connections relationship
      ON least(relationship.sender,relationship.recipient)=least($1::text,u.id)
      AND greatest(relationship.sender,relationship.recipient)=greatest($1::text,u.id)
    LEFT JOIN member_followers following ON following.follower_id=$1 AND following.followed_id=u.id
    LEFT JOIN member_followers follower ON follower.follower_id=u.id AND follower.followed_id=$1
    LEFT JOIN mutual_connections mutual ON mutual.member_id=u.id
    LEFT JOIN "user" mutual_contact ON $11='discover' AND mutual_contact.id=mutual.sample_id
    CROSS JOIN LATERAL (
      SELECT min(e.organization) FILTER (WHERE e.kind='experience') AS company_match,
        min(e.organization) FILTER (WHERE e.kind='education') AS school_match
      FROM profile_entries e JOIN my_entries mine ON mine.kind=e.kind AND mine.name=lower(btrim(e.organization))
      WHERE e.user_id=u.id
    ) shared
    CROSS JOIN LATERAL (
      SELECT min(skill) AS skill,count(*)::int AS count FROM unnest(p.skills) AS member_skill(skill)
      WHERE EXISTS(SELECT 1 FROM profiles own CROSS JOIN LATERAL unnest(own.skills) AS my_skill(skill)
        WHERE own.user_id=$1 AND lower(my_skill.skill)=lower(member_skill.skill))
    ) similarities
    LEFT JOIN LATERAL (
      SELECT pr.id,pr.title,pr.contribution,pr.url,verifier.name AS verifier FROM projects pr
      JOIN "user" verifier ON verifier.id=pr.verifier_id
      WHERE pr.owner_id=u.id AND pr.is_public AND pr.verified_at IS NOT NULL AND ${eligibleMember('verifier')}
        AND ($7='' OR strpos(lower(concat_ws(' ',pr.title,pr.contribution)),lower($7))>0)
      ORDER BY pr.verified_at DESC,pr.id DESC LIMIT 1
    ) proof ON true
    WHERE u.id<>$1 AND ${eligibleMember('u')} AND ${viewConditions[filter.view]}
      AND ($2='' OR strpos(lower(concat_ws(' ',u.name,p.headline)),lower($2))>0)
      AND ($3='' OR EXISTS(SELECT 1 FROM profile_entries e WHERE e.user_id=u.id AND e.kind='experience'
        AND strpos(lower(e.organization),lower($3))>0))
      AND ($4='' OR EXISTS(SELECT 1 FROM profile_entries e WHERE e.user_id=u.id AND e.kind='education'
        AND strpos(lower(e.organization),lower($4))>0))
      AND ($5='' OR strpos(lower(p.location),lower($5))>0)
      AND ($6='' OR EXISTS(SELECT 1 FROM unnest(p.skills) AS s(skill) WHERE strpos(lower(s.skill),lower($6))>0))
      AND (($7='' AND NOT $8) OR proof.id IS NOT NULL) AND (NOT $9 OR p.open_to_collaborate)
    ORDER BY ${sortOrders[switches]} LIMIT ${pageSize + 1} OFFSET $10`,
  [viewer,filter.q,filter.company,filter.school,filter.location,filter.skill,filter.project,filter.verified === 'yes',
    filter.open === 'yes',filter.offset,filter.view]);
  return pageOf(rows,filter.offset);
}

export async function networkSummary(viewer: string) {
  const { rows: [counts] } = await db.query(`SELECT
    (SELECT count(*)::int FROM connections c JOIN "user" peer ON peer.id=CASE WHEN c.sender=$1 THEN c.recipient ELSE c.sender END
      WHERE (c.sender=$1 OR c.recipient=$1) AND c.accepted AND ${eligibleMember('peer')}) AS connections,
    (SELECT count(*)::int FROM connections c JOIN "user" peer ON peer.id=c.sender
      WHERE c.recipient=$1 AND NOT c.accepted AND c.ignored_at IS NULL AND ${eligibleMember('peer')}) AS received,
    (SELECT count(*)::int FROM connections c JOIN "user" peer ON peer.id=c.recipient
      WHERE c.sender=$1 AND NOT c.accepted AND ${eligibleMember('peer')}) AS sent,
    (SELECT count(*)::int FROM member_followers f JOIN "user" peer ON peer.id=f.followed_id
      WHERE f.follower_id=$1 AND ${eligibleMember('peer')}) AS following,
    (SELECT count(*)::int FROM member_followers f JOIN "user" peer ON peer.id=f.follower_id
      WHERE f.followed_id=$1 AND ${eligibleMember('peer')}) AS followers,
    (SELECT count(*)::int FROM network_introductions WHERE introducer_id=$1 AND status='pending') AS introductions,
    COALESCE((SELECT open_to_collaborate FROM profiles WHERE user_id=$1),false) AS "openToCollaborate"`, [viewer]);
  return counts;
}

export async function networkMemberships(viewer: string) {
  const [companies,groups,events,newsletters] = await Promise.all([
    db.query(`SELECT c.id,c.name FROM company_followers f JOIN professional_companies c ON c.id=f.company_id WHERE f.user_id=$1
      ORDER BY f.followed_at DESC NULLS LAST,c.id DESC LIMIT 5`,[viewer]),
    db.query(`SELECT g.id,g.name FROM group_members m JOIN professional_groups g ON g.id=m.group_id
      WHERE m.user_id=$1 AND m.membership='active' ORDER BY m.created_at DESC,g.id DESC LIMIT 5`,[viewer]),
    db.query(`SELECT e.id,e.title AS name FROM event_attendees a JOIN professional_events e ON e.id=a.event_id
      WHERE a.user_id=$1 AND a.status IN ('invited','registered') AND e.cancelled_at IS NULL AND e.ends_at>now()
      ORDER BY e.starts_at,e.id LIMIT 5`,[viewer]),
    db.query(`SELECT n.id,n.title AS name FROM newsletter_subscriptions s JOIN newsletters n ON n.id=s.newsletter_id
      WHERE s.user_id=$1 ORDER BY s.subscribed_at DESC NULLS LAST,n.id DESC LIMIT 5`,[viewer])
  ]);
  return { companies: companies.rows, groups: groups.rows, events: events.rows, newsletters: newsletters.rows };
}

export async function networkUpdates(viewer: string, offset: number) {
  const { rows } = await db.query(`WITH connected AS MATERIALIZED (${connections}),
    updates AS (
      SELECT post.author_id,post.id,post.created_at AS occurred_at,
        CASE WHEN post.celebration IS NULL THEN 'Hiring' ELSE post.celebration END AS kind,
        left(post.body,420) AS detail, CASE WHEN post.celebration IS NULL THEN j.title END AS title,
        NULL::text AS verifier,'post'::text AS source,reaction.kind='celebrate' AS congratulated
      FROM connected c JOIN posts post ON post.author_id=c.id
      LEFT JOIN jobs j ON j.id=post.shared_job_id AND ${openJob}
      LEFT JOIN reactions reaction ON reaction.user_id=$1 AND reaction.post_id=post.id
      WHERE (post.celebration IS NOT NULL OR j.id IS NOT NULL) AND post.created_at>now()-interval '90 days'
        AND post.group_id IS NULL AND post.event_id IS NULL AND post.company_id IS NULL AND ${visiblePosts} AND ${canReadPost}
      UNION ALL
      SELECT p.owner_id,p.id,p.verified_at,'Verified project',left(p.contribution,420),p.title,v.name,'project',false
      FROM connected c JOIN projects p ON p.owner_id=c.id
      JOIN "user" v ON v.id=p.verifier_id
      WHERE p.is_public AND p.verified_at>now()-interval '90 days' AND ${eligibleMember('v')}
    )
    SELECT updates.id,updates.kind,updates.source,updates.title,updates.detail,updates.verifier,
      updates.occurred_at AS "occurredAt",COALESCE(updates.congratulated,false) AS congratulated,u.name,u.image,u.id AS "memberId"
    FROM updates JOIN "user" u ON u.id=updates.author_id WHERE ${eligibleMember('u')}
    ORDER BY updates.occurred_at DESC,updates.source,updates.id DESC LIMIT ${pageSize + 1} OFFSET $2`, [viewer,offset]);
  return pageOf(rows,offset);
}

export const mutualPageSize = 20;

export async function mutualContacts(viewer: string, target: string, offset = 0) {
  if (viewer === target) return [];
  const { rows } = await db.query<{ id: string; name: string; image: string | null; total: number }>(`WITH peers AS (${connections})
    SELECT u.id,u.name,u.image,count(*) OVER ()::int AS total FROM peers JOIN "user" u ON u.id=peers.id
    WHERE ${eligibleMember('u')} AND ${acceptedPair('u.id','$2')}
      AND EXISTS(SELECT 1 FROM "user" target WHERE target.id=$2 AND ${eligibleMember('target')})
    ORDER BY lower(u.name),u.id LIMIT ${mutualPageSize} OFFSET $3`,[viewer,target,offset]);
  return rows;
}

export async function networkIntroductions(viewer: string, offset: number) {
  const { rows } = await db.query(`SELECT i.id,CASE WHEN i.target_id<>$1 THEN i.note END AS note,i.status,i.thread_id AS "threadId",i.created_at AS "createdAt",
    i.introducer_id=$1 AS incoming,i.requester_id=$1 AS outgoing,requester.name AS requester,introducer.name AS introducer,target.name AS target
    FROM network_introductions i JOIN "user" requester ON requester.id=i.requester_id
    JOIN "user" introducer ON introducer.id=i.introducer_id JOIN "user" target ON target.id=i.target_id
    WHERE i.requester_id=$1 OR i.introducer_id=$1 OR (i.target_id=$1 AND i.status='accepted')
    ORDER BY CASE WHEN i.status='pending' THEN 0 ELSE 1 END,i.id DESC LIMIT ${pageSize + 1} OFFSET $2`,[viewer,offset]);
  return pageOf(rows,offset);
}
