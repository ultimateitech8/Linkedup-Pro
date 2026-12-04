import { monitorOperation } from './platform-health.js';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { db } from './database.js';
import { companyCapability } from './company-access.js';
import { eligibleMember, paired } from './network.js';
import { listEventPosts } from './posts.js';
import { notifyMember } from './realtime.js';
import type { Cover } from './publication-cover.js';

export type EventInput = {
  title: string; description: string; category: 'Meetup' | 'Webinar' | 'Conference';
  format: 'online' | 'in-person'; startsAt: string; endsAt: string; venue?: string; meetingUrl?: string;
  coverImage?: Cover;
};
type LockedEvent = {
  hostId: string; title: string; format: EventInput['format']; startsAt: Date; endsAt: Date;
  venue: string | null; meetingUrl: string | null; cancelled: boolean; canCheckIn: boolean;
  liveStarted: boolean; liveEnded: boolean; status: 'none' | 'invited' | 'registered' | 'declined';
};
type EventSummary = {
  id: number; title: string; description: string; category: EventInput['category']; format: EventInput['format'];
  startsAt: Date; endsAt: Date; venue: string | null; isHost: boolean; cancelled: boolean; ended: boolean; live: boolean;
  registration: LockedEvent['status']; checkedInAt: Date | null; registeredCount: number; hasCover: boolean;
  saved: boolean;
  host: { id: string; name: string; image: string | null; headline: string };
};
type EventDetails = EventSummary & {
  hostLink: string | null; canCheckIn: boolean; canStartLive: boolean; canEndLive: boolean; canEdit: boolean;
  invitedCount: number; checkedInCount: number;
  reminderMinutes: number | null;
};

type EventSpeaker = { name: string; headline: string; bio: string };
type AgendaItem = { title: string; description: string; speakerId?: number; startsAt: string; endsAt: string };
export type InviteAudience = { memberIds: string[] } | { groupId: number } | { companyId: number };

const canCheckIn = `(e.cancelled_at IS NULL AND e.ends_at>now()
  AND (e.starts_at<=now() + interval '15 minutes' OR e.live_started_at IS NOT NULL)
  AND e.live_ended_at IS NULL)`;

const eventSummary = `
  SELECT e.id,e.title,e.description,e.category,e.format,e.starts_at AS "startsAt",e.ends_at AS "endsAt",e.venue,
    e.cover_image IS NOT NULL AS "hasCover",
    EXISTS(SELECT 1 FROM saved_events s WHERE s.event_id=e.id AND s.user_id=$1) AS saved,
    e.host_id=$1 AS "isHost",e.cancelled_at IS NOT NULL AS cancelled,(e.ends_at<=now() OR e.live_ended_at IS NOT NULL) AS ended,
    (e.cancelled_at IS NULL AND e.live_started_at IS NOT NULL AND e.live_ended_at IS NULL AND e.ends_at>now()) AS live,
    COALESCE(a.status,'none') AS registration,a.checked_in_at AS "checkedInAt",
    (SELECT count(*)::int FROM event_attendees r WHERE r.event_id=e.id AND r.status='registered') AS "registeredCount",
    json_build_object('id',u.id,'name',u.name,'image',u.image,'headline',COALESCE(p.headline,'')) AS host
  FROM professional_events e JOIN "user" u ON u.id=e.host_id LEFT JOIN profiles p ON p.user_id=u.id
  LEFT JOIN event_attendees a ON a.event_id=e.id AND a.user_id=$1
`;

const canInviteGroup = (group: string, member: string) => `EXISTS (
  SELECT 1 FROM professional_groups g WHERE g.id=${group} AND (g.owner_id=${member} OR EXISTS (
    SELECT 1 FROM group_members admin WHERE admin.group_id=g.id AND admin.user_id=${member}
      AND admin.membership='active' AND admin.role='admin'
  ))
)`;

const allowsConnectionInvite = (viewer: string, recipient: string) => `NOT EXISTS (
  SELECT 1 FROM group_members mine JOIN group_members theirs
    ON theirs.group_id=mine.group_id AND theirs.user_id=${recipient}
  JOIN group_member_preferences preference ON preference.group_id=theirs.group_id AND preference.user_id=theirs.user_id
  WHERE mine.user_id=${viewer} AND mine.membership='active' AND theirs.membership='active'
    AND NOT preference.allow_event_invites
)`;

function validateSchedule(input: EventInput) {
  const start = new Date(input.startsAt).getTime();
  const end = new Date(input.endsAt).getTime();
  if (start <= Date.now()) throw new BadRequestException('Choose a start date and time in the future.');
  if (end <= start) throw new BadRequestException('The end time must come after the start time.');
  if (input.format === 'online' && !input.meetingUrl) throw new BadRequestException('Add a secure meeting or livestream link.');
  if (input.format === 'in-person' && !input.venue) throw new BadRequestException('Enter the venue or address.');
}

function values(input: EventInput) {
  return [input.title, input.description, input.category, input.format, input.startsAt, input.endsAt,
    input.format === 'in-person' ? input.venue : null, input.format === 'online' ? input.meetingUrl : null];
}

async function withEvent<T>(viewer: string, id: number, operation: (client: PoolClient, event: LockedEvent) => Promise<T>) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const event = (await client.query<LockedEvent>(
      `SELECT e.host_id AS "hostId",e.title,e.format,e.starts_at AS "startsAt",e.ends_at AS "endsAt",e.venue,e.meeting_url AS "meetingUrl",
        e.cancelled_at IS NOT NULL AS cancelled, e.live_started_at IS NOT NULL AS "liveStarted",
        e.live_ended_at IS NOT NULL AS "liveEnded",${canCheckIn} AS "canCheckIn",
        COALESCE(a.status,'none') AS status
       FROM professional_events e LEFT JOIN event_attendees a ON a.event_id=e.id AND a.user_id=$1
       WHERE e.id=$2 FOR UPDATE OF e`, [viewer, id]
    )).rows[0];
    if (!event) throw new NotFoundException('This event is unavailable.');
    const result = await operation(client, event);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

function requireHost(member: string, event: LockedEvent) {
  if (event.hostId !== member) throw new ForbiddenException('Only the host can manage this event.');
}

export async function listEvents(member: string, savedOnly = false) {
  if (savedOnly) return (await db.query<EventSummary>(
    `${eventSummary} JOIN saved_events bookmark ON bookmark.event_id=e.id AND bookmark.user_id=$1
      ORDER BY bookmark.saved_at DESC,e.id DESC`, [member]
  )).rows;
  return (await db.query<EventSummary>(
    `${eventSummary} WHERE (e.cancelled_at IS NULL AND e.ends_at>now() AND e.live_ended_at IS NULL)
      OR e.host_id=$1 OR a.status='registered'
    ORDER BY (e.ends_at<=now() OR e.cancelled_at IS NOT NULL OR e.live_ended_at IS NOT NULL), e.starts_at,e.id LIMIT 200`, [member]
  )).rows;
}

export async function createEvent(member: string, input: EventInput) {
  validateSchedule(input);
  return (await db.query<{ id: number }>(
    `INSERT INTO professional_events(host_id,title,description,category,format,starts_at,ends_at,venue,meeting_url,cover_image,cover_image_type)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
    [member, ...values(input), input.coverImage?.content ?? null, input.coverImage?.mime ?? null]
  )).rows[0];
}

export async function eventCover(id: number) {
  const cover = (await db.query<{ content: Buffer; mime: string }>(
    `SELECT cover_image AS content,cover_image_type AS mime FROM professional_events
     WHERE id=$1 AND cover_image IS NOT NULL`,[id]
  )).rows[0];
  if (!cover) throw new NotFoundException('This event cover is unavailable.');
  return cover;
}

export async function viewEvent(member: string, id: number) {
  const event = (await db.query<EventDetails>(
    `SELECT summary.*, e.meeting_url AS "hostLink", ${canCheckIn} AS "canCheckIn",
      (e.format='online' AND e.cancelled_at IS NULL AND e.live_started_at IS NULL AND e.ends_at>now()
        AND e.starts_at<=now() + interval '30 minutes') AS "canStartLive",
      (e.cancelled_at IS NULL AND e.live_started_at IS NOT NULL AND e.live_ended_at IS NULL) AS "canEndLive",
      (e.cancelled_at IS NULL AND e.live_started_at IS NULL AND e.starts_at>now()) AS "canEdit",
      (SELECT a.reminder_minutes FROM event_attendees a WHERE a.event_id=e.id AND a.user_id=$1 AND a.status='registered') AS "reminderMinutes",
      (SELECT count(*)::int FROM event_attendees a WHERE a.event_id=e.id AND a.status='invited') AS "invitedCount",
      (SELECT count(*)::int FROM event_attendees a WHERE a.event_id=e.id AND a.checked_in_at IS NOT NULL) AS "checkedInCount"
     FROM (${eventSummary} WHERE e.id=$2) summary JOIN professional_events e ON e.id=summary.id`, [member, id]
  )).rows[0];
  if (!event) throw new NotFoundException('This event is unavailable.');
  const registered = event.registration === 'registered';
  const allowed = event.isHost || registered;
  const { hostLink, canCheckIn: inWindow, invitedCount, checkedInCount, reminderMinutes, ...publicEvent } = event;
  const [posts, attendees, invitees, groups, companies, hidden, speakers, agenda, announcements, similar, feedback, responses] = await Promise.all([
    allowed ? listEventPosts(member, id) : null,
    allowed ? db.query(
      `SELECT u.id,u.name,u.image,COALESCE(p.headline,'') AS headline,
        CASE WHEN c.accepted THEN 'connected' WHEN c.sender=$3 THEN 'sent'
          WHEN c.recipient=$3 THEN 'received' ELSE 'none' END AS connection,
        CASE WHEN $2 THEN a.checked_in_at END AS "checkedInAt"
       FROM event_attendees a JOIN "user" u ON u.id=a.user_id LEFT JOIN profiles p ON p.user_id=u.id
       LEFT JOIN connections c ON ${paired('u.id','$3')} AND c.ignored_at IS NULL
       WHERE a.event_id=$1 AND a.status='registered' AND ${eligibleMember('u')} ORDER BY u.name,u.id LIMIT 150`, [id, event.isHost, member]
    ) : null,
    event.isHost ? db.query(
      `SELECT u.id,u.name,u.image,COALESCE(p.headline,'') AS headline
       FROM connections c JOIN "user" u ON u.id=CASE WHEN c.sender=$1 THEN c.recipient ELSE c.sender END
       LEFT JOIN profiles p ON p.user_id=u.id
       WHERE c.accepted AND (c.sender=$1 OR c.recipient=$1) AND ${eligibleMember('u')} AND ${allowsConnectionInvite('$1','u.id')} AND NOT EXISTS (
         SELECT 1 FROM event_attendees a WHERE a.event_id=$2 AND a.user_id=u.id
       ) ORDER BY u.name,u.id`, [member, id]
    ) : null,
    event.isHost ? db.query(`SELECT g.id,g.name FROM professional_groups g WHERE ${canInviteGroup('g.id','$1')} ORDER BY g.name,g.id`, [member]) : null,
    event.isHost ? db.query(`SELECT co.id,co.name FROM professional_companies co WHERE ${companyCapability('co.id','$1','content')}
      ORDER BY co.name,co.id`, [member]) : null,
    event.isHost ? db.query(
      `SELECT post.id,post.event_topic AS topic,post.body,u.name AS author FROM posts post JOIN "user" u ON u.id=post.author_id
       WHERE post.event_id=$1 AND post.event_hidden_at IS NOT NULL AND post.hidden_at IS NULL
       ORDER BY post.event_hidden_at DESC LIMIT 100`, [id]
    ) : null,
    db.query(`SELECT id,name,headline,bio FROM event_speakers WHERE event_id=$1 ORDER BY id`, [id]),
    db.query(`SELECT a.id,a.title,a.description,a.starts_at AS "startsAt",a.ends_at AS "endsAt",
      a.speaker_id AS "speakerId",s.name AS "speakerName" FROM event_agenda_items a
      LEFT JOIN event_speakers s ON s.id=a.speaker_id AND s.event_id=a.event_id
      WHERE a.event_id=$1 ORDER BY a.starts_at,a.id`, [id]),
    db.query(`SELECT id,body,created_at AS "createdAt" FROM event_announcements WHERE event_id=$1 ORDER BY id DESC`, [id]),
    db.query<EventSummary>(`${eventSummary} WHERE e.id<>$2 AND e.cancelled_at IS NULL AND e.live_ended_at IS NULL AND e.ends_at>now()
      AND (e.category=$3 OR e.format=$4) ORDER BY (e.category=$3) DESC,(e.format=$4) DESC,e.starts_at,e.id LIMIT 4`,
      [member, id, event.category, event.format]),
    registered ? db.query(`SELECT rating,comment FROM event_feedback WHERE event_id=$1 AND user_id=$2`, [id, member]) : null,
    event.isHost ? db.query(`SELECT rating,comment,updated_at AS "updatedAt" FROM event_feedback WHERE event_id=$1 ORDER BY updated_at DESC`, [id]) : null
  ]);
  return {
    event: publicEvent,
    meetingUrl: !event.cancelled && (event.isHost || (registered && inWindow)) ? hostLink : null,
    canCheckIn: registered && inWindow,
    canSetReminder: registered && !event.cancelled && !event.live && !event.ended && event.startsAt.getTime() > Date.now(),
    reminderMinutes,
    analytics: event.isHost ? { invitedCount, checkedInCount, registeredCount: event.registeredCount } : null,
    posts: posts?.rows ?? [], attendees: attendees?.rows ?? [], invitees: invitees?.rows ?? [], hidden: hidden?.rows ?? [],
    inviteGroups: groups?.rows ?? [], inviteCompanies: companies?.rows ?? [], speakers: speakers.rows, agenda: agenda.rows,
    announcements: announcements.rows, similar: similar.rows, feedback: feedback?.rows[0] ?? null, feedbackResponses: responses?.rows ?? []
  };
}

async function notifyAttendees(client: PoolClient, id: number, message: string) {
  const notices = await client.query<{ user_id: string }>(
    `INSERT INTO notifications(user_id,message,category,event_id)
     SELECT user_id,$2,'Events',$1 FROM event_attendees WHERE event_id=$1 AND status IN ('registered','invited')
     RETURNING user_id`, [id, message]
  );
  return notices.rows.map((notice) => notice.user_id);
}

export async function editEvent(member: string, id: number, input: EventInput) {
  validateSchedule(input);
  const recipients = await withEvent(member, id, async (client, event) => {
    requireHost(member, event);
    if (event.cancelled || event.liveStarted || event.startsAt.getTime() <= Date.now()) {
      throw new ConflictException('Event details can be edited before the event starts.');
    }
    const shift = new Date(input.startsAt).getTime() - event.startsAt.getTime();
    const invalidAgenda = await client.query(`SELECT 1 FROM event_agenda_items WHERE event_id=$1
      AND ends_at + ($2::double precision * interval '1 millisecond') > $3::timestamptz LIMIT 1`, [id, shift, input.endsAt]);
    if (invalidAgenda.rowCount) throw new ConflictException('Update your agenda before shortening the event.');
    if (shift) await client.query(`UPDATE event_agenda_items SET
      starts_at=starts_at + ($2::double precision * interval '1 millisecond'),
      ends_at=ends_at + ($2::double precision * interval '1 millisecond') WHERE event_id=$1`, [id, shift]);
    await client.query(
      `UPDATE professional_events SET title=$2,description=$3,category=$4,format=$5,starts_at=$6,ends_at=$7,venue=$8,meeting_url=$9,
        cover_image=COALESCE($10,cover_image),cover_image_type=COALESCE($11,cover_image_type)
       WHERE id=$1`, [id, ...values(input),input.coverImage?.content ?? null,input.coverImage?.mime ?? null]
    );
    const startChanged = shift !== 0;
    if (startChanged) await client.query('UPDATE event_attendees SET reminded_at=NULL WHERE event_id=$1', [id]);
    const logisticsChanged = startChanged || event.endsAt.getTime() !== new Date(input.endsAt).getTime() ||
      event.format !== input.format || event.venue !== (input.format === 'in-person' ? input.venue : null) ||
      event.meetingUrl !== (input.format === 'online' ? input.meetingUrl : null);
    return logisticsChanged ? notifyAttendees(client, id, `The time or location of ${input.title} was updated.`) : [];
  });
  recipients.forEach(notifyMember);
}

export async function changeAttendance(member: string, id: number, action: 'register' | 'withdraw' | 'decline' | 'check-in') {
  await withEvent(member, id, async (client, event) => {
    if (event.hostId === member) throw new BadRequestException('You host this event.');
    if (event.cancelled || event.liveEnded || event.endsAt.getTime() <= Date.now()) throw new ConflictException('This event is closed.');
    if (action === 'register') {
      if (event.status !== 'registered') await client.query(
        `INSERT INTO event_attendees(event_id,user_id,status) VALUES($1,$2,'registered')
         ON CONFLICT(event_id,user_id) DO UPDATE SET status='registered',updated_at=now()`, [id, member]
      );
      return;
    }
    if (action === 'decline') {
      await client.query("UPDATE event_attendees SET status='declined',updated_at=now() WHERE event_id=$1 AND user_id=$2 AND status='invited'",
        [id, member]);
      return;
    }
    if (event.status !== 'registered') throw new ForbiddenException('Register for this event first.');
    if (action === 'check-in') {
      if (!event.canCheckIn) throw new ConflictException('Check-in is available around the event start.');
      await client.query('UPDATE event_attendees SET checked_in_at=COALESCE(checked_in_at,now()) WHERE event_id=$1 AND user_id=$2', [id, member]);
      return;
    }
    await client.query('DELETE FROM event_attendees WHERE event_id=$1 AND user_id=$2', [id, member]);
  });
}

export async function inviteToEvent(member: { id: string; name: string }, id: number, audience: InviteAudience) {
  const recipients = await withEvent(member.id, id, async (client, event) => {
    requireHost(member.id, event);
    if (event.cancelled || event.liveEnded || event.endsAt.getTime() <= Date.now()) throw new ConflictException('This event is closed.');
    let candidates: string;
    let selection: string[] | number;
    if ('memberIds' in audience) {
      candidates = `SELECT CASE WHEN c.sender=$2 THEN c.recipient ELSE c.sender END AS user_id FROM connections c
        WHERE c.accepted AND ((c.sender=$2 AND c.recipient=ANY($3::text[])) OR (c.recipient=$2 AND c.sender=ANY($3::text[])))
          AND ${allowsConnectionInvite('$2', '(CASE WHEN c.sender=$2 THEN c.recipient ELSE c.sender END)')}`;
      selection = audience.memberIds;
    } else if ('groupId' in audience) {
      candidates = `SELECT gm.user_id FROM group_members gm LEFT JOIN group_member_preferences pref USING (group_id,user_id)
        WHERE gm.group_id=$3 AND gm.membership='active' AND COALESCE(pref.allow_event_invites,true) AND ${canInviteGroup('$3','$2')}`;
      selection = audience.groupId;
    } else {
      candidates = `SELECT user_id FROM company_followers WHERE company_id=$3 AND ${companyCapability('$3','$2','content')}`;
      selection = audience.companyId;
    }
    const result = await client.query<{ user_id: string }>(
      `WITH invited AS (
        INSERT INTO event_attendees(event_id,user_id,status)
        SELECT $1,u.id,'invited' FROM (${candidates}) candidates JOIN "user" u ON u.id=candidates.user_id
        WHERE u.id<>$2 AND ${eligibleMember('u')}
        ON CONFLICT DO NOTHING RETURNING user_id
       ) INSERT INTO notifications(user_id,message,category,event_id)
       SELECT user_id,$4,'Events',$1 FROM invited RETURNING user_id`,
      [id, member.id, selection, `${member.name} invited you to ${event.title}.`]
    );
    if (!result.rowCount) throw new BadRequestException('No eligible members in this selection can be invited to this event.');
    return result.rows.map(({ user_id }) => user_id);
  });
  recipients.forEach(notifyMember);
  return { sent: recipients.length };
}

export async function saveEvent(member: string, id: number, saved: boolean) {
  await withEvent(member, id, async (client) => {
    if (saved) await client.query(`INSERT INTO saved_events(event_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING`, [id, member]);
    else await client.query(`DELETE FROM saved_events WHERE event_id=$1 AND user_id=$2`, [id, member]);
  });
}

export async function setEventReminder(member: string, id: number, minutes: number | null) {
  await withEvent(member, id, async (client, event) => {
    if (event.status !== 'registered') throw new ForbiddenException('Register to set an event reminder.');
    if (event.cancelled || event.liveStarted || event.liveEnded || event.startsAt.getTime() <= Date.now()) {
      throw new ConflictException('Reminders are available before the event starts.');
    }
    await client.query(`UPDATE event_attendees SET reminder_minutes=$3,
      reminded_at=CASE WHEN reminder_minutes IS DISTINCT FROM $3 AND $4::timestamptz - make_interval(mins => $3) > now()
        THEN NULL ELSE reminded_at END WHERE event_id=$1 AND user_id=$2`, [id, member, minutes, event.startsAt]);
  });
}

export async function writeEventSpeaker(member: string, eventId: number, speaker: EventSpeaker, speakerId?: number) {
  return withEvent(member, eventId, async (client, event) => {
    requireHost(member, event);
    if (event.cancelled) throw new ConflictException('This event was cancelled.');
    const fields = [eventId, speaker.name, speaker.headline, speaker.bio];
    const result = speakerId === undefined
      ? await client.query<{ id: number }>(`INSERT INTO event_speakers(event_id,name,headline,bio) VALUES($1,$2,$3,$4) RETURNING id`, fields)
      : await client.query<{ id: number }>(`UPDATE event_speakers SET name=$2,headline=$3,bio=$4 WHERE event_id=$1 AND id=$5 RETURNING id`,
        [...fields, speakerId]);
    if (!result.rows[0]) throw new NotFoundException('This speaker is unavailable.');
    return result.rows[0];
  });
}

export async function writeEventAgendaItem(member: string, eventId: number, item: AgendaItem, itemId?: number) {
  return withEvent(member, eventId, async (client, event) => {
    requireHost(member, event);
    if (event.cancelled) throw new ConflictException('This event was cancelled.');
    const start = new Date(item.startsAt).getTime();
    const end = new Date(item.endsAt).getTime();
    if (end <= start || start < event.startsAt.getTime() || end > event.endsAt.getTime()) {
      throw new BadRequestException('Set agenda times within the event, with the end after the start.');
    }
    if (item.speakerId) {
      const speaker = await client.query(`SELECT 1 FROM event_speakers WHERE event_id=$1 AND id=$2`, [eventId, item.speakerId]);
      if (!speaker.rowCount) throw new BadRequestException('Choose a speaker from this event.');
    }
    const fields = [eventId, item.title, item.description, item.startsAt, item.endsAt, item.speakerId ?? null];
    const result = itemId === undefined
      ? await client.query<{ id: number }>(`INSERT INTO event_agenda_items(event_id,title,description,starts_at,ends_at,speaker_id)
        VALUES($1,$2,$3,$4,$5,$6) RETURNING id`, fields)
      : await client.query<{ id: number }>(`UPDATE event_agenda_items SET title=$2,description=$3,starts_at=$4,ends_at=$5,speaker_id=$6
        WHERE event_id=$1 AND id=$7 RETURNING id`, [...fields, itemId]);
    if (!result.rows[0]) throw new NotFoundException('This agenda item is unavailable.');
    return result.rows[0];
  });
}

export async function removeEventProgramItem(member: string, eventId: number, itemId: number, kind: 'speaker' | 'agenda') {
  return withEvent(member, eventId, async (client, event) => {
    requireHost(member, event);
    const table = kind === 'speaker' ? 'event_speakers' : 'event_agenda_items';
    const result = await client.query(`DELETE FROM ${table} WHERE event_id=$1 AND id=$2`, [eventId, itemId]);
    if (!result.rowCount) throw new NotFoundException('This item is unavailable.');
  });
}

export async function publishEventAnnouncement(member: string, id: number, body: string) {
  const recipients = await withEvent(member, id, async (client, event) => {
    requireHost(member, event);
    if (event.cancelled) throw new ConflictException('This event was cancelled.');
    await client.query(`INSERT INTO event_announcements(event_id,body) VALUES($1,$2)`, [id, body]);
    return notifyAttendees(client, id, `The host posted an update for ${event.title}.`);
  });
  recipients.forEach(notifyMember);
}

export async function submitEventFeedback(member: string, id: number, rating: number, comment: string) {
  await withEvent(member, id, async (client, event) => {
    if (event.hostId === member || event.status !== 'registered') throw new ForbiddenException('Only registered attendees can submit feedback.');
    if (event.cancelled || (!event.liveEnded && event.endsAt.getTime() > Date.now())) {
      throw new ConflictException('Feedback is available after the event ends.');
    }
    await client.query(`INSERT INTO event_feedback(event_id,user_id,rating,comment) VALUES($1,$2,$3,$4)
      ON CONFLICT(event_id,user_id) DO UPDATE SET rating=EXCLUDED.rating,comment=EXCLUDED.comment,updated_at=now()`,
      [id, member, rating, comment]);
  });
}

export async function hostEvent(member: string, id: number, action: 'cancel' | 'start-live' | 'end-live') {
  const recipients = await withEvent(member, id, async (client, event) => {
    requireHost(member, event);
    if (event.cancelled) return [];
    if (action === 'cancel') {
      if (event.liveEnded || event.endsAt.getTime() <= Date.now()) throw new ConflictException('This event has ended.');
      await client.query('UPDATE professional_events SET cancelled_at=now() WHERE id=$1', [id]);
      return notifyAttendees(client, id, `${event.title} was cancelled.`);
    }
    if (event.format !== 'online') throw new BadRequestException('Live sessions are available for online events.');
    if (action === 'start-live') {
      if (event.liveStarted) throw new ConflictException('The session has already started.');
      if (event.endsAt.getTime() <= Date.now() || event.startsAt.getTime() > Date.now() + 30 * 60_000) {
        throw new ConflictException('Start the live session within 30 minutes of the scheduled start.');
      }
      await client.query('UPDATE professional_events SET live_started_at=now() WHERE id=$1', [id]);
      return notifyAttendees(client, id, `${event.title} is live.`);
    }
    if (!event.liveStarted || event.liveEnded) throw new ConflictException('There is no live session to end.');
    await client.query('UPDATE professional_events SET live_ended_at=now() WHERE id=$1', [id]);
    return [];
  });
  recipients.forEach(notifyMember);
}

export async function startEventDiscussion(member: string, id: number, topic: string, body: string) {
  return withEvent(member, id, async (client, event) => {
    if (event.cancelled) throw new ConflictException('This event was cancelled.');
    if (event.status !== 'registered' && event.hostId !== member) throw new ForbiddenException('Register to join the discussion.');
    return (await client.query<{ id: number }>(
      'INSERT INTO posts(author_id,event_id,event_topic,body) VALUES($1,$2,$3,$4) RETURNING id', [member, id, topic, body]
    )).rows[0];
  });
}

export async function moderateEventDiscussion(member: string, id: number, post: number, action: 'hide' | 'restore') {
  await withEvent(member, id, async (client, event) => {
    requireHost(member, event);
    const result = await client.query(
      `UPDATE posts SET event_hidden_at=CASE WHEN $3 THEN now() ELSE NULL END
       WHERE id=$1 AND event_id=$2 AND hidden_at IS NULL AND (event_hidden_at IS NULL)=$3`, [post, id, action === 'hide']
    );
    if (!result.rowCount) throw new NotFoundException('This discussion is unavailable.');
  });
}

export async function sendEventReminders() {
  const notices = await db.query<{ user_id: string }>(`
    WITH due AS (
      SELECT a.event_id,a.user_id,e.title
      FROM event_attendees a JOIN professional_events e ON e.id=a.event_id
      WHERE a.status='registered' AND a.reminder_minutes IS NOT NULL AND a.reminded_at IS NULL AND e.cancelled_at IS NULL
        AND e.live_started_at IS NULL AND e.live_ended_at IS NULL AND e.starts_at>now()
        AND e.starts_at<=now() + make_interval(mins => a.reminder_minutes)
      ORDER BY e.starts_at,a.event_id,a.user_id LIMIT 100 FOR UPDATE OF e SKIP LOCKED
    ), sent AS (
      UPDATE event_attendees a SET reminded_at=now() FROM due
      WHERE a.event_id=due.event_id AND a.user_id=due.user_id AND a.status='registered' AND a.reminded_at IS NULL
      RETURNING a.user_id,a.event_id,due.title
    ) INSERT INTO notifications(user_id,message,category,event_id)
      SELECT user_id,title || ' is coming up. Open the event for the start time.','Events',event_id FROM sent RETURNING user_id
  `);
  notices.rows.forEach((notice) => notifyMember(notice.user_id));
}

export function startEventReminders() {
  const deliver = () => void monitorOperation('Event reminders','',sendEventReminders).catch((error: unknown) => {
    console.error('Event reminder delivery failed.', error instanceof Error ? error.message : '');
  });
  deliver();
  setInterval(deliver, 30_000).unref();
}
