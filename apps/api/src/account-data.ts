import { createHash, randomBytes } from 'node:crypto';
import { ConflictException, ForbiddenException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { PoolClient, QueryResult } from 'pg';
import { appOrigin, db, demoMode, sendAccountLink } from './database.js';
import { disconnectMember } from './realtime.js';

export async function accountArchive(member: string) {
  const dataQueries: Record<string,string> = {
    profile: `SELECT to_jsonb(p) AS record FROM profiles p WHERE p.user_id=$1`,
    onboarding: `SELECT to_jsonb(item)-'user_id' AS record FROM member_onboarding item WHERE item.user_id=$1`,
    profileEntries: `SELECT to_jsonb(entry) AS record FROM profile_entries entry WHERE entry.user_id=$1`,
    profileMedia: `SELECT to_jsonb(media)-'content' AS record FROM profile_media media WHERE media.user_id=$1`,
    projects: `SELECT to_jsonb(p) AS record FROM projects p WHERE p.owner_id=$1`,
    skillsEndorsements: `SELECT to_jsonb(item) AS record FROM profile_endorsements item WHERE subject_id=$1 OR endorser_id=$1`,
    recommendations: `SELECT to_jsonb(item) AS record FROM profile_recommendations item WHERE subject_id=$1 OR author_id=$1`,
    connections: `SELECT CASE WHEN item.recipient=$1 THEN to_jsonb(item) ELSE to_jsonb(item)-'ignored_at' END AS record
      FROM connections item WHERE item.sender=$1 OR item.recipient=$1`,
    memberFollows: `SELECT to_jsonb(item) AS record FROM member_followers item WHERE item.follower_id=$1 OR item.followed_id=$1`,
    hiddenNetworkSuggestions: `SELECT to_jsonb(item) AS record FROM hidden_network_suggestions item WHERE item.viewer_id=$1`,
    introductions: `SELECT to_jsonb(item) AS record FROM network_introductions item WHERE item.requester_id=$1 OR item.introducer_id=$1`,
    posts: `SELECT to_jsonb(p) AS record FROM posts p WHERE p.author_id=$1 ORDER BY p.id`,
    postFiles: `SELECT to_jsonb(f)-'content' AS record FROM feed_attachments f
      LEFT JOIN posts p ON p.id=f.post_id LEFT JOIN scheduled_feed_posts s ON s.id=f.scheduled_id WHERE p.author_id=$1 OR s.user_id=$1`,
    scheduledPosts: `SELECT to_jsonb(item) AS record FROM scheduled_feed_posts item WHERE user_id=$1`,
    comments: `SELECT to_jsonb(item) AS record FROM comments item WHERE author_id=$1`,
    bookmarks: `SELECT to_jsonb(item) AS record FROM bookmarks item WHERE user_id=$1`,
    reactions: `SELECT to_jsonb(item) AS record FROM reactions item WHERE user_id=$1`,
    votes: `SELECT to_jsonb(item) AS record FROM post_poll_votes item WHERE user_id=$1`,
    messagesSent: `SELECT to_jsonb(m)||jsonb_build_object('attachment',f.filename) AS record FROM messages m
      LEFT JOIN message_files f ON f.message_id=m.id WHERE m.sender=$1 AND m.deleted_at IS NULL ORDER BY m.id`,
    inboxPreferences: `SELECT to_jsonb(item)-'typing_until' AS record FROM inbox_members item WHERE user_id=$1`,
    savedJobs: `SELECT to_jsonb(item) AS record FROM saved_jobs item WHERE user_id=$1`,
    jobAlerts: `SELECT to_jsonb(item) AS record FROM job_alerts item WHERE user_id=$1`,
    jobsPosted: `SELECT to_jsonb(item) AS record FROM jobs item WHERE owner_id=$1`,
    applications: `SELECT to_jsonb(a)||jsonb_build_object('resumeFile',f.filename,'timeline',(SELECT COALESCE(jsonb_agg(
      jsonb_build_object('status',e.status,'createdAt',e.created_at) ORDER BY e.id),'[]') FROM application_events e WHERE e.application_id=a.id))
      AS record FROM applications a LEFT JOIN application_resumes f ON f.application_id=a.id WHERE a.user_id=$1`,
    notifications: `SELECT to_jsonb(item) AS record FROM notifications item WHERE user_id=$1 ORDER BY id`,
    groupMemberships: `SELECT to_jsonb(item) AS record FROM group_members item WHERE user_id=$1`,
    companyMemberships: `SELECT to_jsonb(item) AS record FROM company_members item WHERE user_id=$1`,
    companyInterest: `SELECT to_jsonb(item) AS record FROM company_interest item WHERE user_id=$1`,
    companyConversations: `SELECT to_jsonb(t)||jsonb_build_object('messages',COALESCE((SELECT jsonb_agg(
      jsonb_build_object('body',m.body,'asCompany',m.as_company,'createdAt',m.created_at) ORDER BY m.id)
      FROM company_messages m WHERE m.thread_id=t.id),'[]')) AS record FROM company_threads t WHERE t.member_id=$1`,
    eventRegistrations: `SELECT to_jsonb(item) AS record FROM event_attendees item WHERE user_id=$1`,
    articles: `SELECT to_jsonb(item)-'cover' AS record FROM publication_articles item WHERE author_id=$1`,
    newsletterSubscriptions: `SELECT to_jsonb(item) AS record FROM newsletter_subscriptions item WHERE user_id=$1`,
    learning: `SELECT to_jsonb(item) AS record FROM learning_enrollments item WHERE user_id=$1`,
    learningNotes: `SELECT to_jsonb(item) AS record FROM learning_notes item WHERE user_id=$1`,
    learningProgress: `SELECT to_jsonb(item) AS record FROM learning_lesson_progress item WHERE user_id=$1`,
    learningAssessments: `SELECT to_jsonb(item)-'question_indices'-'result' AS record FROM learning_assessment_attempts item WHERE user_id=$1`,
    learningPreferences: `SELECT to_jsonb(item) AS record FROM learning_preferences item WHERE user_id=$1`,
    learningPaths: `SELECT to_jsonb(item) AS record FROM learning_path_members item WHERE user_id=$1`,
    learningProjects: `SELECT to_jsonb(item)-'reviewed_by' AS record FROM learning_submissions item WHERE user_id=$1`,
    learningProjectRevisions: `SELECT to_jsonb(item) AS record FROM learning_project_revisions item
      JOIN learning_submissions s ON s.id=item.submission_id WHERE s.user_id=$1`,
    learningDiscussions: `SELECT to_jsonb(item) AS record FROM learning_discussions item WHERE author_id=$1`,
    learningRatings: `SELECT to_jsonb(item) AS record FROM learning_ratings item WHERE user_id=$1`,
    learningAssignments: `SELECT to_jsonb(item) AS record FROM learning_assignments item WHERE employee_id=$1`,
    leads: `SELECT to_jsonb(item) AS record FROM sales_leads item WHERE user_id=$1`,
    salesAccounts: `SELECT to_jsonb(item) AS record FROM sales_accounts item WHERE user_id=$1`,
    salesLists: `SELECT to_jsonb(item) AS record FROM sales_lists item WHERE user_id=$1`,
    submittedReports: `SELECT to_jsonb(item)-'reviewed_by' AS record FROM platform_reports item WHERE reporter_id=$1`,
    subscription: `SELECT jsonb_build_object('plan',plan_id,'status',status,'periodEnd',period_end,'cancelAt',cancel_at) AS record
      FROM billing_accounts WHERE member_id=$1`,
    connectedApps: `SELECT jsonb_build_object('name',name,'kind',kind,'company',company_id,'createdAt',created_at,
      'lastUsedAt',last_used_at,'expiresAt',expires_at,'revokedAt',revoked_at) AS record FROM connected_integrations WHERE owner_id=$1`
  };
  const client = await db.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const { rows: [account] } = await client.query(`SELECT id,name,email,"emailVerified",image,"createdAt","updatedAt","twoFactorEnabled","onboardingStatus"
      FROM "user" WHERE id=$1`, [member]);
    const records: Record<string,unknown[]> = {};
    for (const [name,query] of Object.entries(dataQueries)) {
      const result: QueryResult<{ record: unknown }> = await client.query(query,[member]);
      records[name] = result.rows.map((row) => row.record);
    }
    await client.query('COMMIT');
    return { schemaVersion: 1, exportedAt: new Date().toISOString(), account, ...records };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function checkDeletion(client: PoolClient, member: string) {
  if (!(await client.query('SELECT id FROM "user" WHERE id=$1 FOR UPDATE',[member])).rowCount) {
    throw new UnauthorizedException('Sign in to continue.');
  }
  await client.query('SELECT id FROM billing_accounts WHERE member_id=$1 FOR UPDATE',[member]);
  const { rows: [checks] } = await client.query(`SELECT
    EXISTS(SELECT 1 FROM professional_companies WHERE owner_id=$1) AS "ownsCompany",
    EXISTS(SELECT 1 FROM billing_accounts WHERE member_id=$1 AND subscription_id IS NOT NULL
      AND COALESCE(status,'incomplete') NOT IN ('canceled','incomplete_expired')) AS subscribed,
    EXISTS(SELECT 1 FROM billing_accounts b JOIN billing_checkouts checkout ON checkout.account_id=b.id
      WHERE b.member_id=$1 AND checkout.state='open') AS "openCheckout"`, [member]);
  if (checks.ownsCompany) throw new ConflictException('Transfer ownership of your company pages before deleting your account.');
  if (checks.subscribed || checks.openCheckout) throw new ConflictException(
    'Complete or cancel pending checkouts and end your subscription before deleting your account.');
}

const deletionDigest = (token: string) => createHash('sha256').update(token).digest('hex');
export async function removeAccount(user: { id: string; email: string }, token?: string) {
  if (token && !sendAccountLink) throw new NotFoundException('This confirmation is unavailable.');
  if (demoMode && ['alex','maya','jordan','priya','daniel'].some((name) => user.email===name+'@example.test')) {
    throw new ForbiddenException('Demo accounts are shared.');
  }
  const client = await db.connect();
  const confirmation = !token && sendAccountLink ? randomBytes(32).toString('base64url') : null;
  try {
    await client.query('BEGIN');
    await checkDeletion(client,user.id);
    if (confirmation) {
      await client.query(`INSERT INTO account_deletion_requests(member_id,token_hash,expires_at) VALUES($1,$2,now()+interval '1 hour')
        ON CONFLICT(member_id) DO UPDATE SET token_hash=EXCLUDED.token_hash,expires_at=EXCLUDED.expires_at`, [user.id,deletionDigest(confirmation)]);
    } else {
      if (sendAccountLink && (!token || !(await client.query(`SELECT 1 FROM account_deletion_requests
        WHERE member_id=$1 AND token_hash=$2 AND expires_at>now()`, [user.id,deletionDigest(token)])).rowCount)) {
        throw new NotFoundException('This confirmation expired or is unavailable.');
      }
      await client.query('DELETE FROM "session" WHERE "userId"=$1',[user.id]);
      await client.query('DELETE FROM account WHERE "userId"=$1',[user.id]);
      await client.query('DELETE FROM "twoFactor" WHERE "userId"=$1',[user.id]);
      await client.query('DELETE FROM "user" WHERE id=$1',[user.id]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  if (confirmation && sendAccountLink) {
    await sendAccountLink(user.email,'Confirm deletion of your Linkedup Pro account',
      'Open this link while signed in to confirm deletion of your account and its linked data.',`${appOrigin}/account/deletion#${confirmation}`);
  } else disconnectMember(user.id);
  return { confirmationRequired: Boolean(confirmation) };
}
