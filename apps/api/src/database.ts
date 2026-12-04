import { config } from 'dotenv';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { getMigrations } from 'better-auth/db/migration';
import { twoFactor } from 'better-auth/plugins';
import pg from 'pg';
import { createAccountMailer } from './email.js';
import { learningSchema } from './learning-schema.js';
import { adminOperationsSchema } from './admin-operations-schema.js';

config({ path: fileURLToPath(new URL('../../../.env', import.meta.url)), quiet: true });

const production = process.env.NODE_ENV === 'production';
const secret = process.env.BETTER_AUTH_SECRET;
if (production && (!secret || secret.length < 32)) {
  throw new Error('Set BETTER_AUTH_SECRET to a random secret of at least 32 characters.');
}
if (production && process.env.DEMO_MODE === 'true') {
  throw new Error('Demo mode is only available in development.');
}

export const demoMode = !production && process.env.DEMO_MODE !== 'false';
export const demoEmail = 'alex@example.test';
export const demoPassword = 'local-demo-linkup-2026';
export const demoAdminEmail = 'admin@example.test';
export const demoAdminPassword = 'local-admin-linkup-2026';
export const appUrl = process.env.APP_URL ?? 'http://localhost:3000';
export const appOrigin = new URL(appUrl).origin;
export const adminDemoMode = demoMode && ['localhost','127.0.0.1','[::1]'].includes(new URL(appOrigin).hostname);
function socialCredentials(id?: string, secret?: string) {
  const clientId = id?.trim();
  const clientSecret = secret?.trim();
  return clientId && clientSecret ? { clientId,clientSecret,disableSignUp: true,disableIdTokenSignIn: true } : undefined;
}
const google = socialCredentials(process.env.GOOGLE_CLIENT_ID,process.env.GOOGLE_CLIENT_SECRET);
const apple = appOrigin.startsWith('https:') ? socialCredentials(process.env.APPLE_CLIENT_ID,process.env.APPLE_CLIENT_SECRET) : undefined;
export const loginProviders = [...(google ? ['google'] as const : []),...(apple ? ['apple'] as const : [])];
const demoAccounts = new Set([demoEmail, demoAdminEmail, 'maya@example.test', 'jordan@example.test', 'priya@example.test', 'daniel@example.test']);
const emailList = (value?: string) => new Set(value?.split(',').map((email) => email.trim().toLowerCase()).filter(Boolean));
const invited = emailList(process.env.BETA_INVITE_EMAILS);
const moderators = emailList(process.env.MODERATOR_EMAILS);
const platformAdmins = emailList(process.env.PLATFORM_ADMIN_EMAILS);
export const configuredStaffEmails = [...new Set([...moderators,...platformAdmins,...(adminDemoMode ? [demoAdminEmail] : [])])];
const instructors = emailList(process.env.LEARNING_INSTRUCTOR_EMAILS);
export const sendAccountLink = createAccountMailer(production);
export const emailEnabled = Boolean(sendAccountLink);
export const inviteOnly = process.env.BETA_INVITE_ONLY === undefined ? production : process.env.BETA_INVITE_ONLY === 'true';
export const adReviewRequired = process.env.AD_REVIEW_REQUIRED === undefined ? production : process.env.AD_REVIEW_REQUIRED === 'true';
if (inviteOnly && !emailEnabled) throw new Error('Configure SMTP to verify each invitation email.');
if (inviteOnly && !invited.size) throw new Error('Set BETA_INVITE_EMAILS for the invite-only beta.');

export function registrationAddressError(email: string, allowDemo = demoMode) {
  if (email===demoAdminEmail && !adminDemoMode) return 'This email address is unavailable.';
  if (demoAccounts.has(email)) return allowDemo ? undefined : 'This email address is unavailable.';
  if (inviteOnly && !invited.has(email)) {
    return 'This beta is invite-only. Use the email address that was invited.';
  }
}

export function registrationProof(key: unknown) {
  return typeof key === 'string' && /^[a-f0-9]{64}$/.test(key) ? createHash('sha256').update(key).digest('hex') : undefined;
}

export function canUseAccount(user: { email: string; emailVerified: boolean }) {
  if (user.email===demoAdminEmail) return user.emailVerified && isDemoAdmin(user);
  return (demoMode || !demoAccounts.has(user.email)) && (!emailEnabled || user.emailVerified);
}

export function isDemoAdmin(user: { email:string }) {
  return adminDemoMode && user.email===demoAdminEmail;
}

export function isPlatformAdmin(user: { email: string; emailVerified: boolean }) {
  if (user.email===demoAdminEmail) return isDemoAdmin(user);
  return user.emailVerified && platformAdmins.has(user.email.toLowerCase());
}

export const managedStaffRoles = ['operations','moderator','finance'] as const;
export type ManagedStaffRole = typeof managedStaffRoles[number];
export type PlatformStaffRole = 'owner' | ManagedStaffRole;
export type StaffAccount = { email:string; emailVerified:boolean; platformStaffAccess?:string | null };

export function staffRole(user:StaffAccount):PlatformStaffRole | null {
  if (isPlatformAdmin(user)) return 'owner';
  if (!user.emailVerified) return null;
  const access = user.platformStaffAccess;
  if (access==='operations' || access==='moderator' || access==='finance') return access;
  return access==null && moderators.has(user.email.toLowerCase()) ? 'moderator' : null;
}

export function isModerator(user:StaffAccount) {
  const role = staffRole(user);
  return role==='owner' || role==='operations' || role==='moderator';
}

export async function isAccountSuspended(id: string) {
  return Boolean((await db.query('SELECT 1 FROM platform_suspensions WHERE member_id=$1', [id])).rowCount);
}

export type LearningInstructorAccount = { email: string; emailVerified: boolean; learningInstructorAccess?: boolean | null };

export function isLearningInstructor(user: LearningInstructorAccount) {
  const demoInstructor = demoMode && user.email === 'maya@example.test';
  return (user.emailVerified || demoInstructor) &&
    (user.learningInstructorAccess ?? (demoInstructor || instructors.has(user.email.toLowerCase())));
}

export const db = new pg.Pool({
  connectionString: process.env.DATABASE_URL ?? 'postgres://linkedup@127.0.0.1:55433/linkedup'
});
export const auth = betterAuth({
  database: db,
  baseURL: appUrl,
  secret: secret ?? 'linkedup-local-development-secret-use-env-in-production',
  trustedOrigins: apple ? ['https://appleid.apple.com'] : [],
  socialProviders: { ...(google ? { google } : {}),...(apple ? { apple } : {}) },
  account: { encryptOAuthTokens: true, accountLinking: { disableImplicitLinking: true, allowDifferentEmails: false } },
  user: { additionalFields: {
    onboardingStatus: { type: 'string', defaultValue: 'complete', input: false, returned: false },
    registrationProof: { type: 'string', required: false, unique: true, input: false, returned: false },
    learningInstructorAccess: { type: 'boolean', required: false, input: false },
    platformStaffAccess: { type: 'string', required: false, input: false }
  } },
  session: { additionalFields: {
    staffFactorVerified: { type: 'boolean', defaultValue: false, input: false }
  } },
  hooks: {
    before: createAuthMiddleware(async (context) => {
      if (context.path === '/two-factor/disable' || context.path === '/two-factor/enable' ||
        context.path === '/two-factor/get-totp-uri' || context.path === '/two-factor/generate-backup-codes') {
        const session = await getSessionFromCtx(context, { disableCookieCache: true });
        if (session && staffRole(session.user)) {
          if (context.path === '/two-factor/disable') {
            throw new APIError('FORBIDDEN', { message: 'Two-step verification is required for staff accounts.' });
          }
          if (session.user.twoFactorEnabled && !session.session.staffFactorVerified) {
            throw new APIError('FORBIDDEN', { message: 'Sign in with two-step verification to manage your authenticator.' });
          }
        }
      }
      if (context.path !== '/sign-up/email' && context.path !== '/sign-in/email') return;
      const email = typeof context.body?.email === 'string' ? context.body.email.trim().toLowerCase() : '';
      if ((!demoMode && demoAccounts.has(email)) || (!adminDemoMode && email===demoAdminEmail)) {
        throw new APIError('FORBIDDEN', { message: 'This email address is unavailable.' });
      }
      const unavailable = context.path === '/sign-up/email' ? registrationAddressError(email) : undefined;
      if (unavailable) throw new APIError('FORBIDDEN', { message: unavailable });
    })
  },
  databaseHooks: {
    user: { create: { before: async (user, context) => {
      if (context?.path === '/sign-up/email' && !(demoMode && demoAccounts.has(user.email))) {
        return { data: { ...user, onboardingStatus: 'pending',
          registrationProof: emailEnabled ? registrationProof(context.body?.registrationKey) : undefined } };
      }
    } } },
    session: {
      create: { before: async (session, context) => {
        if (await isAccountSuspended(session.userId)) throw new APIError('FORBIDDEN', { message: 'This account is suspended.' });
        if (loginProviders.length && (context?.path.startsWith('/callback') || context?.path==='/sign-in/social')) {
          const { rows: [account] } = await db.query(`SELECT email,"emailVerified","twoFactorEnabled","platformStaffAccess" FROM "user" WHERE id=$1`, [session.userId]);
          if (account && (account.twoFactorEnabled || staffRole(account))) {
            throw new APIError('FORBIDDEN', { message: 'Sign in with your Linkedup Pro password to use this account.' });
          }
        }
        // Enrollment and sign-in issue a new session after a successful factor check.
        return { data: { ...session,
          staffFactorVerified: context?.path === '/two-factor/verify-totp' || context?.path === '/two-factor/verify-backup-code'
        } };
      } }
    }
  },
  emailAndPassword: {
    enabled: true, minPasswordLength: 12, requireEmailVerification: emailEnabled,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: sendAccountLink ? async ({ user, url }) => {
      if (demoAccounts.has(user.email)) return;
      const current = await db.query('SELECT 1 FROM "user" WHERE id=$1 AND email=$2', [user.id, user.email]);
      if (current.rowCount) await sendAccountLink(user.email, 'Reset your Linkedup Pro password',
        'Use the link below to reset your Linkedup Pro password.', url);
    } : undefined
  },
  emailVerification: sendAccountLink ? {
    sendOnSignUp: true,
    afterEmailVerification: async (user) => {
      await db.query('UPDATE "user" SET "registrationProof"=NULL WHERE id=$1 AND "registrationProof" IS NOT NULL', [user.id]);
    },
    sendVerificationEmail: async ({ user, url }) => {
      if (!demoAccounts.has(user.email)) await sendAccountLink(user.email, 'Verify your Linkedup Pro email',
        'Use the link below to verify your email and sign in to Linkedup Pro.', url);
    }
  } : undefined,
  plugins: [twoFactor({ issuer: 'Linkedup Pro' })]
});

export async function migrate() {
  const lock = await db.connect();
  try {
    await lock.query("SELECT pg_advisory_lock(77124831)");
    const migrations = await getMigrations(auth.options);
    await migrations.runMigrations();
    await lock.query(`
      CREATE TABLE IF NOT EXISTS profiles (
        user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
        headline text NOT NULL DEFAULT '',
        location text NOT NULL DEFAULT '',
        about text NOT NULL DEFAULT '',
        skills text[] NOT NULL DEFAULT '{}'
      );
      CREATE TABLE IF NOT EXISTS posts (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        author_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        body text NOT NULL,
        image text,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS reactions (
        post_id integer REFERENCES posts(id) ON DELETE CASCADE,
        user_id text REFERENCES "user"(id) ON DELETE CASCADE,
        PRIMARY KEY (post_id, user_id)
      );
      CREATE TABLE IF NOT EXISTS bookmarks (
        post_id integer REFERENCES posts(id) ON DELETE CASCADE,
        user_id text REFERENCES "user"(id) ON DELETE CASCADE,
        PRIMARY KEY (post_id, user_id)
      );
      CREATE TABLE IF NOT EXISTS post_dismissals (
        post_id integer REFERENCES posts(id) ON DELETE CASCADE,
        user_id text REFERENCES "user"(id) ON DELETE CASCADE,
        dismissed_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (post_id, user_id)
      );
      CREATE TABLE IF NOT EXISTS comments (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        post_id integer NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        author_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        body text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS profile_activity_preferences (
        user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
        content_type text NOT NULL DEFAULT 'posts'
          CHECK (content_type IN ('posts','comments','videos','images','articles','newsletters','events','documents')),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS connections (
        sender text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        recipient text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        accepted boolean NOT NULL DEFAULT false,
        CHECK (sender <> recipient)
      );
      CREATE UNIQUE INDEX IF NOT EXISTS connection_pair ON connections
        (LEAST(sender, recipient), GREATEST(sender, recipient));
      CREATE TABLE IF NOT EXISTS projects (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        owner_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        title text NOT NULL,
        contribution text NOT NULL,
        url text,
        verifier_id text REFERENCES "user"(id) ON DELETE SET NULL,
        verified_at timestamptz,
        is_public boolean NOT NULL DEFAULT true
      );
      ALTER TABLE projects ADD COLUMN IF NOT EXISTS cover bytea;
      ALTER TABLE projects ADD COLUMN IF NOT EXISTS cover_type text;
      CREATE TABLE IF NOT EXISTS jobs (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        owner_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        title text NOT NULL,
        company text NOT NULL,
        location text NOT NULL,
        work_mode text NOT NULL,
        employment_type text NOT NULL,
        salary text NOT NULL,
        description text NOT NULL,
        response_date date,
        color text NOT NULL DEFAULT 'violet',
        closed boolean NOT NULL DEFAULT false,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS saved_jobs (
        job_id integer REFERENCES jobs(id) ON DELETE CASCADE,
        user_id text REFERENCES "user"(id) ON DELETE CASCADE,
        PRIMARY KEY (job_id, user_id)
      );
      CREATE TABLE IF NOT EXISTS applications (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        job_id integer NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        project_id integer REFERENCES projects(id) ON DELETE SET NULL,
        note text NOT NULL,
        resume_url text,
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE(job_id, user_id)
      );
      CREATE TABLE IF NOT EXISTS application_events (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        application_id integer NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
        status text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS application_resumes (
        application_id integer PRIMARY KEY REFERENCES applications(id) ON DELETE CASCADE,
        filename text NOT NULL,
        content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 5242880)
      );
      CREATE TABLE IF NOT EXISTS messages (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        sender text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        recipient text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        body text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CHECK (sender <> recipient)
      );
      CREATE TABLE IF NOT EXISTS notifications (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        message text NOT NULL,
        category text NOT NULL,
        seen boolean NOT NULL DEFAULT false,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS post_reports (
        post_id integer REFERENCES posts(id) ON DELETE CASCADE,
        user_id text REFERENCES "user"(id) ON DELETE CASCADE,
        PRIMARY KEY (post_id, user_id)
      );
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS hidden_at timestamptz;
      ALTER TABLE post_reports ADD COLUMN IF NOT EXISTS reason text NOT NULL DEFAULT 'Other';
      ALTER TABLE post_reports ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
      ALTER TABLE post_reports ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;
      CREATE TABLE IF NOT EXISTS professional_groups (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        owner_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        name text NOT NULL,
        description text NOT NULL,
        industry text NOT NULL,
        location text NOT NULL DEFAULT '',
        visibility text NOT NULL CHECK (visibility IN ('public','private')),
        profile_image bytea,
        profile_image_type text,
        background_image bytea,
        background_image_type text,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      ALTER TABLE professional_groups ADD COLUMN IF NOT EXISTS location text NOT NULL DEFAULT '';
      ALTER TABLE professional_groups ADD COLUMN IF NOT EXISTS profile_image bytea;
      ALTER TABLE professional_groups ADD COLUMN IF NOT EXISTS profile_image_type text;
      ALTER TABLE professional_groups ADD COLUMN IF NOT EXISTS background_image bytea;
      ALTER TABLE professional_groups ADD COLUMN IF NOT EXISTS background_image_type text;
      CREATE TABLE IF NOT EXISTS group_members (
        group_id integer NOT NULL REFERENCES professional_groups(id) ON DELETE CASCADE,
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        membership text NOT NULL CHECK (membership IN ('active','pending','invited')),
        role text NOT NULL DEFAULT 'member' CHECK (role IN ('member','admin')),
        notify_posts boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (group_id, user_id)
      );
      ALTER TABLE group_members ADD COLUMN IF NOT EXISTS notify_posts boolean NOT NULL DEFAULT true;
      ALTER TABLE professional_groups ADD COLUMN IF NOT EXISTS rules text NOT NULL DEFAULT 'Be respectful, keep discussions relevant, and do not share confidential or harmful content.';
      CREATE TABLE IF NOT EXISTS group_member_preferences (
        group_id integer NOT NULL,
        user_id text NOT NULL,
        allow_member_messages boolean NOT NULL DEFAULT true,
        allow_member_connections boolean NOT NULL DEFAULT true,
        allow_event_invites boolean NOT NULL DEFAULT true,
        allow_mentions boolean NOT NULL DEFAULT true,
        show_membership_profile boolean NOT NULL DEFAULT true,
        show_membership_search boolean NOT NULL DEFAULT true,
        show_in_directory boolean NOT NULL DEFAULT true,
        show_activity_profile boolean NOT NULL DEFAULT true,
        notify_new_posts boolean NOT NULL DEFAULT true,
        notify_comments boolean NOT NULL DEFAULT true,
        notify_announcements boolean NOT NULL DEFAULT true,
        notify_mentions boolean NOT NULL DEFAULT true,
        notify_events boolean NOT NULL DEFAULT true,
        notify_activity boolean NOT NULL DEFAULT false,
        notification_frequency text NOT NULL DEFAULT 'all' CHECK (notification_frequency IN ('all','important','daily','weekly','none')),
        show_in_feed boolean NOT NULL DEFAULT true,
        prioritize_content boolean NOT NULL DEFAULT false,
        muted boolean NOT NULL DEFAULT false,
        default_sort text NOT NULL DEFAULT 'latest' CHECK (default_sort IN ('latest','popular','recommended')),
        last_digest_at timestamptz,
        updated_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (group_id,user_id),
        FOREIGN KEY (group_id,user_id) REFERENCES group_members(group_id,user_id) ON DELETE CASCADE
      );
      ALTER TABLE group_member_preferences ADD COLUMN IF NOT EXISTS last_digest_at timestamptz;
      CREATE TABLE IF NOT EXISTS group_reports (
        group_id integer NOT NULL REFERENCES professional_groups(id) ON DELETE CASCADE,
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        reason text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (group_id,user_id)
      );
      CREATE INDEX IF NOT EXISTS group_members_by_user ON group_members(user_id, group_id);
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS group_id integer REFERENCES professional_groups(id) ON DELETE CASCADE;
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS group_topic text;
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS group_hidden_at timestamptz;
      CREATE INDEX IF NOT EXISTS group_discussions ON posts(group_id, created_at DESC) WHERE group_id IS NOT NULL;
      CREATE TABLE IF NOT EXISTS professional_events (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        host_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        title text NOT NULL,
        description text NOT NULL,
        category text NOT NULL CHECK (category IN ('Meetup','Webinar','Conference')),
        format text NOT NULL CHECK (format IN ('online','in-person')),
        starts_at timestamptz NOT NULL,
        ends_at timestamptz NOT NULL,
        venue text,
        meeting_url text,
        cover_image bytea,
        cover_image_type text,
        cancelled_at timestamptz,
        live_started_at timestamptz,
        live_ended_at timestamptz,
        CHECK (ends_at > starts_at),
        CHECK ((format='online' AND meeting_url IS NOT NULL AND venue IS NULL)
          OR (format='in-person' AND venue IS NOT NULL AND meeting_url IS NULL))
      );
      ALTER TABLE professional_events ADD COLUMN IF NOT EXISTS cover_image bytea;
      ALTER TABLE professional_events ADD COLUMN IF NOT EXISTS cover_image_type text;
      CREATE INDEX IF NOT EXISTS professional_events_starts ON professional_events(starts_at);
      CREATE TABLE IF NOT EXISTS event_attendees (
        event_id integer NOT NULL REFERENCES professional_events(id) ON DELETE CASCADE,
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        status text NOT NULL CHECK (status IN ('invited','registered','declined')),
        updated_at timestamptz NOT NULL DEFAULT now(),
        reminded_at timestamptz,
        checked_in_at timestamptz,
        PRIMARY KEY (event_id,user_id)
      );
      CREATE INDEX IF NOT EXISTS event_attendees_by_user ON event_attendees(user_id,event_id);
      ALTER TABLE event_attendees ADD COLUMN IF NOT EXISTS reminder_minutes integer DEFAULT 60
        CHECK (reminder_minutes IN (15, 60, 1440));
      ALTER TABLE notifications ADD COLUMN IF NOT EXISTS event_id integer REFERENCES professional_events(id) ON DELETE SET NULL;
      CREATE TABLE IF NOT EXISTS saved_events (
        event_id integer NOT NULL REFERENCES professional_events(id) ON DELETE CASCADE,
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        saved_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id,event_id)
      );
      CREATE TABLE IF NOT EXISTS event_speakers (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        event_id integer NOT NULL REFERENCES professional_events(id) ON DELETE CASCADE,
        name text NOT NULL,
        headline text NOT NULL DEFAULT '',
        bio text NOT NULL DEFAULT '',
        UNIQUE (event_id,id)
      );
      CREATE TABLE IF NOT EXISTS event_agenda_items (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        event_id integer NOT NULL REFERENCES professional_events(id) ON DELETE CASCADE,
        speaker_id integer,
        title text NOT NULL,
        description text NOT NULL DEFAULT '',
        starts_at timestamptz NOT NULL,
        ends_at timestamptz NOT NULL,
        CHECK (ends_at > starts_at),
        FOREIGN KEY (event_id,speaker_id) REFERENCES event_speakers(event_id,id) ON DELETE SET NULL (speaker_id)
      );
      CREATE INDEX IF NOT EXISTS event_agenda_by_event ON event_agenda_items(event_id,starts_at,id);
      CREATE TABLE IF NOT EXISTS event_announcements (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        event_id integer NOT NULL REFERENCES professional_events(id) ON DELETE CASCADE,
        body text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS event_announcements_by_event ON event_announcements(event_id,id DESC);
      CREATE TABLE IF NOT EXISTS event_feedback (
        event_id integer NOT NULL REFERENCES professional_events(id) ON DELETE CASCADE,
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
        comment text NOT NULL DEFAULT '',
        updated_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (event_id,user_id)
      );
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS event_id integer REFERENCES professional_events(id) ON DELETE CASCADE
        CHECK (group_id IS NULL OR event_id IS NULL);
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS event_topic text;
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS event_hidden_at timestamptz;
      CREATE INDEX IF NOT EXISTS event_discussions ON posts(event_id,created_at DESC) WHERE event_id IS NOT NULL;
      CREATE TABLE IF NOT EXISTS newsletters (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        owner_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        title text NOT NULL,
        description text NOT NULL,
        cadence text NOT NULL CHECK (cadence IN ('Weekly','Every two weeks','Monthly','Occasional')),
        cover bytea,
        cover_type text,
        cover_alt text NOT NULL DEFAULT '',
        edition_count integer NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL DEFAULT now(),
        CHECK ((cover IS NULL AND cover_type IS NULL) OR
          (cover_type IS NOT NULL AND cover_type IN ('image/jpeg','image/png','image/webp') AND octet_length(cover) BETWEEN 1 AND 5242880))
      );
      ALTER TABLE newsletters ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
      CREATE INDEX IF NOT EXISTS newsletters_by_owner ON newsletters(owner_id,id DESC);
      CREATE TABLE IF NOT EXISTS publication_articles (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        author_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        newsletter_id integer REFERENCES newsletters(id) ON DELETE CASCADE,
        edition_number integer,
        title text NOT NULL DEFAULT '',
        excerpt text NOT NULL DEFAULT '',
        body jsonb NOT NULL,
        cover bytea,
        cover_type text,
        cover_alt text NOT NULL DEFAULT '',
        published_at timestamptz,
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (newsletter_id,edition_number),
        CHECK (edition_number IS NULL OR (newsletter_id IS NOT NULL AND published_at IS NOT NULL)),
        CHECK ((cover IS NULL AND cover_type IS NULL) OR
          (cover_type IS NOT NULL AND cover_type IN ('image/jpeg','image/png','image/webp') AND octet_length(cover) BETWEEN 1 AND 5242880))
      );
      CREATE INDEX IF NOT EXISTS publication_articles_published ON publication_articles(published_at DESC) WHERE published_at IS NOT NULL;
      CREATE INDEX IF NOT EXISTS publication_articles_by_author ON publication_articles(author_id,updated_at DESC);
      CREATE INDEX IF NOT EXISTS publication_articles_by_newsletter ON publication_articles(newsletter_id,published_at DESC);
      CREATE TABLE IF NOT EXISTS newsletter_subscriptions (
        newsletter_id integer NOT NULL REFERENCES newsletters(id) ON DELETE CASCADE,
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        PRIMARY KEY (newsletter_id,user_id)
      );
      CREATE INDEX IF NOT EXISTS newsletter_subscriptions_by_user ON newsletter_subscriptions(user_id,newsletter_id);
      CREATE TABLE IF NOT EXISTS article_reads (
        article_id integer NOT NULL REFERENCES publication_articles(id) ON DELETE CASCADE,
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        PRIMARY KEY (article_id,user_id)
      );
      ALTER TABLE notifications ADD COLUMN IF NOT EXISTS publication_article_id integer REFERENCES publication_articles(id) ON DELETE SET NULL;
      CREATE TABLE IF NOT EXISTS professional_companies (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        owner_id text NOT NULL REFERENCES "user"(id),
        name text NOT NULL,
        description text NOT NULL,
        industry text NOT NULL,
        size text NOT NULL,
        headquarters text NOT NULL,
        locations text[] NOT NULL DEFAULT '{}',
        workplace text NOT NULL CHECK (workplace IN ('On-site','Hybrid','Remote','Varies by role')),
        website text,
        culture text NOT NULL DEFAULT '',
        cta_label text,
        cta_url text,
        logo bytea,
        logo_type text,
        logo_alt text NOT NULL DEFAULT '',
        banner bytea,
        banner_type text,
        banner_alt text NOT NULL DEFAULT '',
        updated_at timestamptz NOT NULL DEFAULT now(),
        CHECK ((cta_label IS NULL) = (cta_url IS NULL)),
        CHECK ((logo IS NULL AND logo_type IS NULL) OR
          (logo_type IS NOT NULL AND logo_type IN ('image/jpeg','image/png','image/webp') AND octet_length(logo) BETWEEN 1 AND 2097152)),
        CHECK ((banner IS NULL AND banner_type IS NULL) OR
          (banner_type IS NOT NULL AND banner_type IN ('image/jpeg','image/png','image/webp') AND octet_length(banner) BETWEEN 1 AND 5242880))
      );
      CREATE INDEX IF NOT EXISTS professional_companies_name ON professional_companies(name);
      ALTER TABLE professional_companies ADD COLUMN IF NOT EXISTS tagline text NOT NULL DEFAULT '';
      ALTER TABLE professional_companies ADD COLUMN IF NOT EXISTS slug text;
      CREATE UNIQUE INDEX IF NOT EXISTS professional_companies_slug ON professional_companies(slug);
      CREATE OR REPLACE FUNCTION allocate_company_slug(company_name text) RETURNS text LANGUAGE plpgsql AS $$
        DECLARE base text; candidate text; suffix integer := 1;
        BEGIN
          PERFORM pg_advisory_xact_lock(77124832);
          base := trim(both '-' from left(trim(both '-' from regexp_replace(lower(company_name COLLATE "C"), '[^a-z0-9]+', '-', 'g')), 85));
          IF base !~ '[a-z]' OR base IN ('directory') THEN base := CASE WHEN base = '' THEN 'company' ELSE 'company-' || base END; END IF;
          candidate := base;
          WHILE EXISTS(SELECT 1 FROM professional_companies WHERE slug=candidate) LOOP
            suffix := suffix+1;
            candidate := base || '-' || suffix;
          END LOOP;
          RETURN candidate;
        END $$;
      DO $$
        DECLARE company record;
        BEGIN
          PERFORM pg_advisory_xact_lock(77124832);
          FOR company IN SELECT id,name FROM professional_companies WHERE slug IS NULL ORDER BY id LOOP
            UPDATE professional_companies SET slug=allocate_company_slug(company.name) WHERE id=company.id;
          END LOOP;
        END $$;
      CREATE OR REPLACE FUNCTION set_company_slug() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          NEW.slug := allocate_company_slug(NEW.name);
          RETURN NEW;
        END $$;
      CREATE OR REPLACE TRIGGER professional_companies_assign_slug BEFORE INSERT ON professional_companies
        FOR EACH ROW EXECUTE FUNCTION set_company_slug();
      ALTER TABLE professional_companies ALTER COLUMN slug SET NOT NULL;
      CREATE TABLE IF NOT EXISTS company_members (
        company_id integer NOT NULL REFERENCES professional_companies(id) ON DELETE CASCADE,
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        role text NOT NULL CHECK (role IN ('requested','employee','admin')),
        requested_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (company_id,user_id)
      );
      CREATE INDEX IF NOT EXISTS company_members_by_user ON company_members(user_id,company_id);
      CREATE TABLE IF NOT EXISTS company_followers (
        company_id integer NOT NULL REFERENCES professional_companies(id) ON DELETE CASCADE,
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        PRIMARY KEY (company_id,user_id)
      );
      CREATE INDEX IF NOT EXISTS company_followers_by_user ON company_followers(user_id,company_id);
      CREATE TABLE IF NOT EXISTS company_visits (
        company_id integer NOT NULL REFERENCES professional_companies(id) ON DELETE CASCADE,
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        PRIMARY KEY (company_id,user_id)
      );
      CREATE TABLE IF NOT EXISTS company_showcases (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        company_id integer NOT NULL REFERENCES professional_companies(id) ON DELETE CASCADE,
        kind text NOT NULL CHECK (kind IN ('Product','Showcase')),
        title text NOT NULL,
        description text NOT NULL,
        url text
      );
      CREATE INDEX IF NOT EXISTS company_showcases_by_company ON company_showcases(company_id,id DESC);
      ALTER TABLE jobs ADD COLUMN IF NOT EXISTS company_id integer REFERENCES professional_companies(id) ON DELETE SET NULL;
      CREATE INDEX IF NOT EXISTS jobs_by_company ON jobs(company_id,created_at DESC) WHERE company_id IS NOT NULL;
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS company_id integer REFERENCES professional_companies(id) ON DELETE CASCADE
        CHECK (company_id IS NULL OR (group_id IS NULL AND event_id IS NULL));
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS company_hidden_at timestamptz;
      CREATE INDEX IF NOT EXISTS company_updates ON posts(company_id,created_at DESC) WHERE company_id IS NOT NULL;
      ALTER TABLE notifications ADD COLUMN IF NOT EXISTS company_id integer REFERENCES professional_companies(id) ON DELETE SET NULL;
      CREATE TABLE IF NOT EXISTS learning_courses (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        instructor_id text REFERENCES "user"(id) ON DELETE SET NULL,
        title text NOT NULL,
        description text NOT NULL,
        category text NOT NULL CHECK (category IN ('Technical','Business','Soft skills','Certification prep')),
        level text NOT NULL CHECK (level IN ('Beginner','Intermediate','Advanced')),
        skills text[] NOT NULL DEFAULT '{}',
        lessons jsonb NOT NULL CHECK (jsonb_typeof(lessons)='array' AND jsonb_array_length(lessons) BETWEEN 1 AND 16),
        published_at timestamptz
      );
      CREATE INDEX IF NOT EXISTS learning_courses_instructor ON learning_courses(instructor_id,id DESC);
      ALTER TABLE learning_courses ADD COLUMN IF NOT EXISTS premium_only boolean NOT NULL DEFAULT false;
      CREATE TABLE IF NOT EXISTS learning_bookmarks (
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        course_id integer NOT NULL REFERENCES learning_courses(id) ON DELETE CASCADE,
        PRIMARY KEY (user_id,course_id)
      );
      CREATE TABLE IF NOT EXISTS learning_enrollments (
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        course_id integer NOT NULL REFERENCES learning_courses(id) ON DELETE CASCADE,
        completed_lessons integer[] NOT NULL DEFAULT '{}',
        completed_at timestamptz,
        certificate_id uuid UNIQUE,
        profile_visible boolean NOT NULL DEFAULT false,
        PRIMARY KEY (user_id,course_id),
        CHECK ((completed_at IS NULL) = (certificate_id IS NULL)),
        CHECK (NOT profile_visible OR certificate_id IS NOT NULL)
      );
      CREATE TABLE IF NOT EXISTS learning_paths (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        title text NOT NULL,
        description text NOT NULL
      );
      CREATE TABLE IF NOT EXISTS learning_path_courses (
        path_id integer NOT NULL REFERENCES learning_paths(id) ON DELETE CASCADE,
        position integer NOT NULL CHECK (position > 0),
        course_id integer NOT NULL REFERENCES learning_courses(id),
        PRIMARY KEY(path_id,position),
        UNIQUE(path_id,course_id)
      );
      ${learningSchema}
      CREATE TABLE IF NOT EXISTS service_providers (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        owner_id text NOT NULL UNIQUE REFERENCES "user"(id) ON DELETE CASCADE,
        headline text NOT NULL,
        about text NOT NULL,
        work_mode text NOT NULL CHECK (work_mode IN ('Remote','On-site','Both')),
        location text NOT NULL DEFAULT '',
        accepting boolean NOT NULL DEFAULT true,
        CHECK (work_mode='Remote' OR length(location)>0)
      );
      CREATE TABLE IF NOT EXISTS service_offerings (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        provider_id integer NOT NULL REFERENCES service_providers(id) ON DELETE CASCADE,
        title text NOT NULL,
        description text NOT NULL,
        category text NOT NULL CHECK (category IN ('Design','Development','Marketing','Writing','Business consulting','Career coaching','Other')),
        pricing_note text NOT NULL DEFAULT '',
        active boolean NOT NULL DEFAULT true,
        UNIQUE (id,provider_id)
      );
      CREATE INDEX IF NOT EXISTS service_offerings_provider ON service_offerings(provider_id,id);
      ALTER TABLE service_offerings ADD COLUMN IF NOT EXISTS starting_price integer CHECK (starting_price BETWEEN 1 AND 100000000);
      ALTER TABLE service_offerings ADD COLUMN IF NOT EXISTS price_currency text CHECK (price_currency IN ('USD','INR','EUR','GBP','CAD','AUD'));
      ALTER TABLE service_offerings ADD COLUMN IF NOT EXISTS delivery_days integer CHECK (delivery_days BETWEEN 1 AND 365);
      ALTER TABLE service_offerings ADD COLUMN IF NOT EXISTS location text NOT NULL DEFAULT '' CHECK (length(location)<=120);
      CREATE TABLE IF NOT EXISTS saved_service_offerings (
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        offering_id integer NOT NULL REFERENCES service_offerings(id) ON DELETE CASCADE,
        PRIMARY KEY (user_id,offering_id)
      );
      CREATE TABLE IF NOT EXISTS service_case_studies (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        provider_id integer NOT NULL REFERENCES service_providers(id) ON DELETE CASCADE,
        offering_id integer,
        project_id integer REFERENCES projects(id) ON DELETE SET NULL,
        title text NOT NULL,
        summary text NOT NULL,
        outcome text NOT NULL DEFAULT '',
        sample_url text,
        FOREIGN KEY (offering_id,provider_id) REFERENCES service_offerings(id,provider_id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS service_case_studies_by_provider ON service_case_studies(provider_id,id DESC);
      CREATE TABLE IF NOT EXISTS service_project_briefs (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        client_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        client_key uuid NOT NULL,
        title text NOT NULL,
        description text NOT NULL,
        category text NOT NULL CHECK (category IN ('Design','Development','Marketing','Writing','Business consulting','Career coaching','Other')),
        budget integer CHECK (budget BETWEEN 1 AND 100000000),
        currency text CHECK (currency IN ('USD','INR','EUR','GBP','CAD','AUD')),
        deadline date NOT NULL,
        status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','awarded','closed')),
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (client_id,client_key),
        CHECK ((budget IS NULL) = (currency IS NULL))
      );
      CREATE INDEX IF NOT EXISTS service_briefs_open ON service_project_briefs(id DESC) WHERE status='open';
      CREATE TABLE IF NOT EXISTS service_requests (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        provider_id integer NOT NULL REFERENCES service_providers(id) ON DELETE CASCADE,
        client_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        client_key uuid NOT NULL,
        offering_id integer,
        offering_title text,
        kind text NOT NULL CHECK (kind IN ('inquiry','proposal')),
        title text NOT NULL,
        brief text NOT NULL,
        budget text NOT NULL DEFAULT '',
        status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','quoted','accepted','delivered','completed','declined','cancelled')),
        quote_amount integer CHECK (quote_amount>0),
        quote_currency text CHECK (quote_currency IN ('USD','INR','EUR','GBP','CAD','AUD')),
        quote_scope text,
        quote_delivery date,
        quote_version integer NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        FOREIGN KEY (offering_id,provider_id) REFERENCES service_offerings(id,provider_id) ON DELETE CASCADE,
        UNIQUE (client_id,client_key),
        CHECK ((offering_id IS NULL) = (offering_title IS NULL)),
        CHECK ((quote_version=0 AND quote_amount IS NULL AND quote_currency IS NULL AND quote_scope IS NULL AND quote_delivery IS NULL)
          OR (quote_version>0 AND quote_amount IS NOT NULL AND quote_currency IS NOT NULL AND quote_scope IS NOT NULL AND quote_delivery IS NOT NULL)),
        CHECK (status NOT IN ('quoted','accepted','delivered','completed') OR quote_version>0)
      );
      CREATE INDEX IF NOT EXISTS service_requests_provider ON service_requests(provider_id,updated_at DESC);
      CREATE INDEX IF NOT EXISTS service_requests_client ON service_requests(client_id,updated_at DESC);
      ALTER TABLE service_requests ADD COLUMN IF NOT EXISTS project_brief_id integer REFERENCES service_project_briefs(id) ON DELETE SET NULL;
      ALTER TABLE service_requests ADD COLUMN IF NOT EXISTS request_details jsonb;
      ALTER TABLE service_requests ADD COLUMN IF NOT EXISTS service_category text;
      ALTER TABLE service_requests ADD COLUMN IF NOT EXISTS changes_requested boolean NOT NULL DEFAULT false;
      CREATE TABLE IF NOT EXISTS service_quote_groups (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        client_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        client_key uuid NOT NULL,
        title text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE(client_id,client_key),
        UNIQUE(id,client_id)
      );
      ALTER TABLE service_requests ADD COLUMN IF NOT EXISTS quote_group_id integer;
      DO $$ BEGIN
        ALTER TABLE service_requests ADD CONSTRAINT service_request_quote_group_owner
          FOREIGN KEY (quote_group_id,client_id) REFERENCES service_quote_groups(id,client_id) ON DELETE CASCADE;
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
      CREATE UNIQUE INDEX IF NOT EXISTS service_quote_group_provider ON service_requests(quote_group_id,provider_id)
        WHERE quote_group_id IS NOT NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS service_quote_group_award ON service_requests(quote_group_id)
        WHERE quote_group_id IS NOT NULL AND status IN ('accepted','delivered','completed');
      CREATE TABLE IF NOT EXISTS service_proposal_changes (
        request_id integer NOT NULL REFERENCES service_requests(id) ON DELETE CASCADE,
        quote_version integer NOT NULL CHECK (quote_version>0),
        body text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (request_id,quote_version)
      );
      CREATE TABLE IF NOT EXISTS service_request_files (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        request_id integer NOT NULL REFERENCES service_requests(id) ON DELETE CASCADE,
        filename text NOT NULL,
        mime text NOT NULL CHECK (mime IN ('application/pdf','image/jpeg','image/png','image/webp')),
        content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 5242880)
      );
      CREATE INDEX IF NOT EXISTS service_request_files_request ON service_request_files(request_id,id);
      CREATE UNIQUE INDEX IF NOT EXISTS service_proposal_per_brief_provider ON service_requests(project_brief_id,provider_id) WHERE project_brief_id IS NOT NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS service_brief_award ON service_requests(project_brief_id)
        WHERE project_brief_id IS NOT NULL AND status IN ('accepted','delivered','completed');
      CREATE TABLE IF NOT EXISTS service_request_messages (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        request_id integer NOT NULL REFERENCES service_requests(id) ON DELETE CASCADE,
        sender_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        kind text NOT NULL CHECK (kind IN ('message','activity')),
        body text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS service_request_thread ON service_request_messages(request_id,id);
      CREATE TABLE IF NOT EXISTS service_reviews (
        request_id integer PRIMARY KEY REFERENCES service_requests(id) ON DELETE CASCADE,
        rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
        body text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      ALTER TABLE notifications ADD COLUMN IF NOT EXISTS service_request_id integer REFERENCES service_requests(id) ON DELETE CASCADE;
      CREATE TABLE IF NOT EXISTS service_projects (
        request_id integer PRIMARY KEY REFERENCES service_requests(id) ON DELETE CASCADE,
        accepted_at timestamptz NOT NULL DEFAULT now(),
        started_at timestamptz,
        delivered_at timestamptz,
        completed_at timestamptz,
        cancelled_at timestamptz
      );
      INSERT INTO service_projects(request_id,accepted_at,started_at,delivered_at,completed_at)
        SELECT r.id,COALESCE(activity.accepted_at,r.updated_at),
          CASE WHEN r.status IN ('delivered','completed') THEN COALESCE(activity.accepted_at,r.updated_at) END,
          CASE WHEN r.status IN ('delivered','completed') THEN COALESCE(activity.delivered_at,r.updated_at) END,
          CASE WHEN r.status='completed' THEN COALESCE(activity.completed_at,r.updated_at) END
        FROM service_requests r LEFT JOIN LATERAL (
          SELECT min(created_at) FILTER (WHERE body='accepted the proposal.') AS accepted_at,
            min(created_at) FILTER (WHERE body='marked the work as delivered.') AS delivered_at,
            min(created_at) FILTER (WHERE body='confirmed the work was completed.') AS completed_at
          FROM service_request_messages WHERE request_id=r.id AND kind='activity'
        ) activity ON true WHERE r.status IN ('accepted','delivered','completed') ON CONFLICT DO NOTHING;
      CREATE TABLE IF NOT EXISTS sales_leads (
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        lead_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        stage text NOT NULL DEFAULT 'Prospect' CHECK (stage IN ('Prospect','Contacted','Qualified','Won','Lost')),
        notes text NOT NULL DEFAULT '',
        follow_up_at timestamptz,
        alerted_at timestamptz,
        updated_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY(user_id,lead_id),
        CHECK (user_id<>lead_id)
      );
      CREATE INDEX IF NOT EXISTS sales_leads_due ON sales_leads(follow_up_at) WHERE follow_up_at IS NOT NULL AND alerted_at IS NULL;
      CREATE TABLE IF NOT EXISTS sales_accounts (
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        company_id integer NOT NULL REFERENCES professional_companies(id) ON DELETE CASCADE,
        watched_at timestamptz,
        saved_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY(user_id,company_id)
      );
      CREATE INDEX IF NOT EXISTS sales_accounts_watched ON sales_accounts(company_id,watched_at) WHERE watched_at IS NOT NULL;
      CREATE TABLE IF NOT EXISTS sales_lists (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        name text NOT NULL,
        UNIQUE(id,user_id)
      );
      CREATE UNIQUE INDEX IF NOT EXISTS sales_list_names ON sales_lists(user_id,lower(name));
      CREATE TABLE IF NOT EXISTS sales_list_leads (
        list_id integer NOT NULL,
        user_id text NOT NULL,
        lead_id text NOT NULL,
        PRIMARY KEY(list_id,lead_id),
        FOREIGN KEY(list_id,user_id) REFERENCES sales_lists(id,user_id) ON DELETE CASCADE,
        FOREIGN KEY(user_id,lead_id) REFERENCES sales_leads(user_id,lead_id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS sales_list_leads_saved ON sales_list_leads(user_id,lead_id);
      CREATE TABLE IF NOT EXISTS sales_list_accounts (
        list_id integer NOT NULL,
        user_id text NOT NULL,
        company_id integer NOT NULL,
        PRIMARY KEY(list_id,company_id),
        FOREIGN KEY(list_id,user_id) REFERENCES sales_lists(id,user_id) ON DELETE CASCADE,
        FOREIGN KEY(user_id,company_id) REFERENCES sales_accounts(user_id,company_id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS sales_list_accounts_saved ON sales_list_accounts(user_id,company_id);
      CREATE TABLE IF NOT EXISTS sales_job_alerts (
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        job_id integer NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
        PRIMARY KEY(user_id,job_id)
      );
      CREATE TABLE IF NOT EXISTS ad_campaigns (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        company_id integer NOT NULL REFERENCES professional_companies(id) ON DELETE CASCADE,
        name text NOT NULL,
        format text NOT NULL CHECK (format IN ('Sponsored post','Single image','Text')),
        post_id integer REFERENCES posts(id) ON DELETE SET NULL,
        headline text NOT NULL DEFAULT '',
        body text NOT NULL DEFAULT '',
        image bytea,
        image_type text,
        image_alt text NOT NULL DEFAULT '',
        objective text NOT NULL CHECK (objective IN ('company','website','lead')),
        destination text,
        button_label text NOT NULL,
        target_location text NOT NULL DEFAULT '',
        target_skills text[] NOT NULL DEFAULT '{}',
        followers_only boolean NOT NULL DEFAULT false,
        budget integer NOT NULL CHECK (budget BETWEEN 1 AND 1000000),
        delivered integer NOT NULL DEFAULT 0 CHECK (delivered>=0 AND delivered<=budget),
        starts_at timestamptz,
        ends_at timestamptz,
        state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft','active','paused','ended')),
        created_at timestamptz NOT NULL DEFAULT now(),
        CHECK ((objective='website') = (destination IS NOT NULL)),
        CHECK (starts_at IS NULL OR ends_at IS NULL OR starts_at<ends_at),
        CHECK ((image IS NULL AND image_type IS NULL) OR (image IS NOT NULL AND image_type IS NOT NULL
          AND image_type IN ('image/jpeg','image/png','image/webp') AND octet_length(image) BETWEEN 1 AND 5242880)),
        CHECK ((format='Single image') = (image IS NOT NULL))
      );
      CREATE INDEX IF NOT EXISTS ad_campaigns_by_company ON ad_campaigns(company_id,id DESC);
      CREATE INDEX IF NOT EXISTS ad_campaigns_running ON ad_campaigns(starts_at,id) WHERE state='active' AND delivered<budget;
      CREATE TABLE IF NOT EXISTS ad_deliveries (
        id uuid PRIMARY KEY,
        campaign_id integer NOT NULL REFERENCES ad_campaigns(id) ON DELETE CASCADE,
        viewer_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        delivery_day date NOT NULL,
        delivered_at timestamptz NOT NULL DEFAULT now(),
        clicked_at timestamptz,
        UNIQUE(campaign_id,viewer_id,delivery_day),
        UNIQUE(id,campaign_id,viewer_id)
      );
      CREATE INDEX IF NOT EXISTS ad_deliveries_reporting ON ad_deliveries(campaign_id,delivered_at);
      CREATE TABLE IF NOT EXISTS ad_leads (
        campaign_id integer NOT NULL,
        member_id text NOT NULL,
        delivery_id uuid NOT NULL UNIQUE,
        name text NOT NULL,
        email text NOT NULL,
        message text NOT NULL DEFAULT '',
        consented_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY(campaign_id,member_id),
        FOREIGN KEY(delivery_id,campaign_id,member_id) REFERENCES ad_deliveries(id,campaign_id,viewer_id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS analytics_installation (
        singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
        started_at timestamptz NOT NULL DEFAULT now()
      );
      INSERT INTO analytics_installation DEFAULT VALUES ON CONFLICT DO NOTHING;
      CREATE TABLE IF NOT EXISTS analytics_profile_activity (
        subject_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        viewer_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        day date NOT NULL,
        kind text NOT NULL CHECK (kind IN ('profile','search')),
        PRIMARY KEY(subject_id,day,kind,viewer_id),
        CHECK (subject_id<>viewer_id)
      );
      CREATE INDEX IF NOT EXISTS analytics_profile_viewer ON analytics_profile_activity(viewer_id);
      CREATE TABLE IF NOT EXISTS analytics_post_impressions (
        post_id integer NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        viewer_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        day date NOT NULL,
        PRIMARY KEY(post_id,day,viewer_id)
      );
      CREATE INDEX IF NOT EXISTS analytics_post_viewer ON analytics_post_impressions(viewer_id);
      CREATE TABLE IF NOT EXISTS analytics_article_views (
        article_id integer NOT NULL REFERENCES publication_articles(id) ON DELETE CASCADE,
        viewer_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        day date NOT NULL,
        PRIMARY KEY(article_id,day,viewer_id)
      );
      CREATE INDEX IF NOT EXISTS analytics_article_viewer ON analytics_article_views(viewer_id);
      CREATE TABLE IF NOT EXISTS analytics_company_views (
        company_id integer NOT NULL REFERENCES professional_companies(id) ON DELETE CASCADE,
        viewer_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        day date NOT NULL,
        PRIMARY KEY(company_id,day,viewer_id)
      );
      CREATE INDEX IF NOT EXISTS analytics_company_viewer ON analytics_company_views(viewer_id);
      ALTER TABLE reactions ADD COLUMN IF NOT EXISTS created_at timestamptz;
      ALTER TABLE reactions ALTER COLUMN created_at SET DEFAULT now();
      ALTER TABLE reactions ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'like';
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='reaction_kind' AND conrelid='reactions'::regclass) THEN
          ALTER TABLE reactions ADD CONSTRAINT reaction_kind CHECK (kind IN ('like','celebrate','support','love','insightful','funny'));
        END IF;
      END $$;
      CREATE TABLE IF NOT EXISTS post_reposts (
        post_id integer NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY(post_id,user_id)
      );
      ALTER TABLE post_reposts ADD COLUMN IF NOT EXISTS thoughts text NOT NULL DEFAULT '';
      CREATE INDEX IF NOT EXISTS post_reposts_recent ON post_reposts(created_at DESC,post_id);
      ALTER TABLE comments ADD COLUMN IF NOT EXISTS media bytea;
      ALTER TABLE comments ADD COLUMN IF NOT EXISTS media_type text;
      ALTER TABLE comments ADD COLUMN IF NOT EXISTS media_filename text;
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS comment_audience text NOT NULL DEFAULT 'members';
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='post_comment_audience' AND conrelid='posts'::regclass) THEN
          ALTER TABLE posts ADD CONSTRAINT post_comment_audience CHECK (comment_audience IN ('members','connections','none'));
        END IF;
      END $$;
      CREATE TABLE IF NOT EXISTS post_collaborators (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        post_id integer NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        kind text NOT NULL CHECK (kind IN ('person','company')),
        user_id text REFERENCES "user"(id) ON DELETE CASCADE,
        company_id integer REFERENCES professional_companies(id) ON DELETE CASCADE,
        status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined')),
        invited_by text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        created_at timestamptz NOT NULL DEFAULT now(),
        responded_at timestamptz,
        CHECK ((kind='person' AND user_id IS NOT NULL AND company_id IS NULL) OR
          (kind='company' AND company_id IS NOT NULL AND user_id IS NULL)),
        UNIQUE(post_id,user_id),
        UNIQUE(post_id,company_id)
      );
      CREATE INDEX IF NOT EXISTS post_collaborators_post ON post_collaborators(post_id,status,id);
      CREATE INDEX IF NOT EXISTS post_collaborators_user ON post_collaborators(user_id,status) WHERE user_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS post_collaborators_company ON post_collaborators(company_id,status) WHERE company_id IS NOT NULL;
      ALTER TABLE notifications ADD COLUMN IF NOT EXISTS post_collaborator_id integer REFERENCES post_collaborators(id) ON DELETE SET NULL;
      CREATE TABLE IF NOT EXISTS member_followers (
        follower_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        followed_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        followed_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY(follower_id,followed_id),
        CHECK (follower_id<>followed_id)
      );
      CREATE INDEX IF NOT EXISTS member_followers_followed ON member_followers(followed_id,followed_at DESC);
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='comment_media' AND conrelid='comments'::regclass) THEN
          ALTER TABLE comments ADD CONSTRAINT comment_media CHECK (
            (media IS NULL AND media_type IS NULL AND media_filename IS NULL) OR
            (media IS NOT NULL AND media_type IN ('image/jpeg','image/png','image/webp','image/gif')
              AND media_filename IS NOT NULL AND octet_length(media) BETWEEN 1 AND 5242880)
          );
        END IF;
      END $$;
      ALTER TABLE company_followers ADD COLUMN IF NOT EXISTS followed_at timestamptz;
      ALTER TABLE company_followers ALTER COLUMN followed_at SET DEFAULT now();
      ALTER TABLE newsletter_subscriptions ADD COLUMN IF NOT EXISTS subscribed_at timestamptz;
      ALTER TABLE newsletter_subscriptions ALTER COLUMN subscribed_at SET DEFAULT now();
      CREATE INDEX IF NOT EXISTS analytics_posts_by_author ON posts(author_id,created_at DESC) WHERE group_id IS NULL AND event_id IS NULL AND company_id IS NULL;
      CREATE INDEX IF NOT EXISTS analytics_applications_date ON applications(job_id,created_at);
      CREATE INDEX IF NOT EXISTS analytics_campaign_leads_date ON ad_leads(campaign_id,consented_at);
      ALTER TABLE jobs ADD COLUMN IF NOT EXISTS required_skills text[] NOT NULL DEFAULT '{}';
      ALTER TABLE jobs ADD COLUMN IF NOT EXISTS publicly_listed boolean NOT NULL DEFAULT false;
      ALTER TABLE professional_companies ADD COLUMN IF NOT EXISTS publicly_listed boolean NOT NULL DEFAULT false;
      ALTER TABLE profiles ADD COLUMN IF NOT EXISTS public_profile boolean NOT NULL DEFAULT false;
      ALTER TABLE profiles ADD COLUMN IF NOT EXISTS public_sections text[] NOT NULL DEFAULT '{}';
      ALTER TABLE profiles ADD COLUMN IF NOT EXISTS public_slug text;
      ALTER TABLE profiles ADD COLUMN IF NOT EXISTS contact_email text NOT NULL DEFAULT '';
      ALTER TABLE profiles ADD COLUMN IF NOT EXISTS website text NOT NULL DEFAULT '';
      ALTER TABLE profiles ADD COLUMN IF NOT EXISTS career_status text NOT NULL DEFAULT '';
      CREATE UNIQUE INDEX IF NOT EXISTS profile_public_slug ON profiles(public_slug) WHERE public_slug IS NOT NULL;
      CREATE TABLE IF NOT EXISTS member_onboarding (
        user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
        details jsonb,
        goal text CHECK (goal IN ('jobs','hiring','network','portfolio')),
        professional_status text CHECK (professional_status IN ('employed','student','self-employed','between-jobs','starting-career')),
        target_role text NOT NULL DEFAULT ''
      );
      CREATE TABLE IF NOT EXISTS profile_entries (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        kind text NOT NULL CHECK (kind IN ('experience','education','credential','volunteering','award','language','career-break','featured','translation')),
        title text NOT NULL,
        organization text NOT NULL DEFAULT '',
        description text NOT NULL DEFAULT '',
        start_month text,
        end_month text,
        current boolean NOT NULL DEFAULT false,
        url text NOT NULL DEFAULT ''
      );
      CREATE INDEX IF NOT EXISTS profile_entries_by_member ON profile_entries(user_id,kind,id DESC);
      CREATE TABLE IF NOT EXISTS profile_media (
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        kind text NOT NULL CHECK (kind IN ('photo','banner')),
        content bytea NOT NULL,
        content_type text NOT NULL CHECK (content_type IN ('image/jpeg','image/png','image/webp')),
        PRIMARY KEY (user_id,kind)
      );
      CREATE TABLE IF NOT EXISTS profile_endorsements (
        subject_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        endorser_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        skill text NOT NULL,
        PRIMARY KEY (subject_id,skill,endorser_id),
        CHECK (subject_id<>endorser_id)
      );
      CREATE TABLE IF NOT EXISTS profile_recommendations (
        subject_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        author_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        body text NOT NULL,
        visible boolean NOT NULL DEFAULT false,
        created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (subject_id,author_id),
        CHECK (subject_id<>author_id)
      );
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS audience text NOT NULL DEFAULT 'members' CHECK (audience IN ('members','connections'));
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS edited_at timestamptz;
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS link_url text;
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS video_url text;
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS shared_job_id integer REFERENCES jobs(id) ON DELETE SET NULL;
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS celebration text;
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS mentioned_members text[] NOT NULL DEFAULT '{}';
      ALTER TABLE posts ADD COLUMN IF NOT EXISTS mentioned_companies integer[] NOT NULL DEFAULT '{}';
      ALTER TABLE notifications ADD COLUMN IF NOT EXISTS post_id integer REFERENCES posts(id) ON DELETE SET NULL;
      CREATE TABLE IF NOT EXISTS scheduled_feed_posts (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        publish_at timestamptz NOT NULL,
        payload jsonb NOT NULL
      );
      CREATE INDEX IF NOT EXISTS scheduled_feed_posts_due ON scheduled_feed_posts(publish_at,id);
      CREATE INDEX IF NOT EXISTS scheduled_feed_posts_owner ON scheduled_feed_posts(user_id,publish_at);
      CREATE TABLE IF NOT EXISTS feed_attachments (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        post_id integer REFERENCES posts(id) ON DELETE CASCADE,
        scheduled_id integer REFERENCES scheduled_feed_posts(id) ON DELETE CASCADE,
        position integer NOT NULL CHECK (position BETWEEN 0 AND 4),
        filename text NOT NULL,
        content_type text NOT NULL,
        alt text NOT NULL DEFAULT '',
        content bytea NOT NULL,
        CHECK (num_nonnulls(post_id,scheduled_id)=1),
        UNIQUE (post_id,position),
        UNIQUE (scheduled_id,position)
      );
      CREATE TABLE IF NOT EXISTS post_polls (
        post_id integer PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
        question text NOT NULL,
        options text[] NOT NULL CHECK (cardinality(options) BETWEEN 2 AND 4),
        closes_at timestamptz NOT NULL
      );
      CREATE TABLE IF NOT EXISTS post_poll_votes (
        post_id integer NOT NULL REFERENCES post_polls(post_id) ON DELETE CASCADE,
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        choice integer NOT NULL CHECK (choice BETWEEN 0 AND 3),
        PRIMARY KEY (post_id,user_id)
      );
      CREATE INDEX IF NOT EXISTS guest_open_jobs ON jobs(created_at DESC,id DESC) WHERE publicly_listed AND NOT closed;
      CREATE INDEX IF NOT EXISTS guest_company_jobs ON jobs(company_id,created_at DESC,id DESC) WHERE publicly_listed AND NOT closed;
      CREATE INDEX IF NOT EXISTS guest_companies ON professional_companies(lower(name),id) WHERE publicly_listed;
      CREATE TABLE IF NOT EXISTS ai_daily_usage (
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        day date NOT NULL,
        requests integer NOT NULL CHECK (requests>0),
        PRIMARY KEY(user_id,day)
      );
      CREATE TABLE IF NOT EXISTS billing_accounts (
        id uuid PRIMARY KEY,
        member_id text REFERENCES "user"(id) ON DELETE CASCADE,
        company_id integer REFERENCES professional_companies(id) ON DELETE CASCADE,
        live_mode boolean NOT NULL,
        customer_id text,
        subscription_id text,
        price_id text,
        status text,
        period_end timestamptz,
        cancel_at timestamptz,
        CHECK (num_nonnulls(member_id,company_id)=1),
        UNIQUE(member_id,live_mode),
        UNIQUE(company_id,live_mode),
        UNIQUE(customer_id,live_mode)
      );
      CREATE TABLE IF NOT EXISTS billing_checkouts (
        id uuid PRIMARY KEY,
        account_id uuid NOT NULL REFERENCES billing_accounts(id) ON DELETE CASCADE,
        price_id text NOT NULL,
        session_id text UNIQUE,
        state text NOT NULL DEFAULT 'open' CHECK (state IN ('open','complete','expired')),
        created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL
      );
      ALTER TABLE billing_accounts ADD COLUMN IF NOT EXISTS plan_id text;
      ALTER TABLE billing_checkouts ADD COLUMN IF NOT EXISTS plan_id text;
      CREATE UNIQUE INDEX IF NOT EXISTS billing_one_open_checkout ON billing_checkouts(account_id) WHERE state='open';
      CREATE TABLE IF NOT EXISTS billing_webhook_events (
        id text PRIMARY KEY,
        account_id uuid NOT NULL REFERENCES billing_accounts(id) ON DELETE CASCADE,
        received_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS daily_game_puzzles (
        day date NOT NULL,
        game text NOT NULL CHECK (game IN ('handoff-order','portfolio-mix')),
        puzzle jsonb NOT NULL,
        solution text[] NOT NULL,
        PRIMARY KEY (day,game)
      );
      CREATE TABLE IF NOT EXISTS daily_game_rounds (
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        day date NOT NULL,
        game text NOT NULL,
        attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
        status text NOT NULL DEFAULT 'playing' CHECK (status IN ('playing','solved','failed')),
        score integer NOT NULL DEFAULT 0 CHECK (score BETWEEN 0 AND 1000),
        PRIMARY KEY (user_id,day,game),
        FOREIGN KEY (day,game) REFERENCES daily_game_puzzles(day,game),
        CHECK ((status='solved' AND attempts>0 AND score>0) OR (status='failed' AND attempts=5 AND score=0)
          OR (status='playing' AND attempts<5 AND score=0))
      );
      ALTER TABLE daily_game_puzzles ADD COLUMN IF NOT EXISTS reveal text;
      ALTER TABLE daily_game_rounds ADD COLUMN IF NOT EXISTS moves integer NOT NULL DEFAULT 0 CHECK (moves>=0);
      ALTER TABLE daily_game_rounds ADD COLUMN IF NOT EXISTS circuit_board smallint[];
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='daily_game_puzzles'::regclass AND conname='daily_game_supported_puzzle') THEN
          ALTER TABLE daily_game_puzzles DROP CONSTRAINT IF EXISTS daily_game_puzzles_game_check;
          ALTER TABLE daily_game_puzzles ADD CONSTRAINT daily_game_supported_puzzle
            CHECK (game IN ('handoff-order','portfolio-mix','case-of-the-day','circuit-shift'));
        END IF;
      END $$;
      CREATE INDEX IF NOT EXISTS daily_game_leaderboard ON daily_game_rounds(day,game,score DESC,user_id) WHERE status='solved';
      CREATE INDEX IF NOT EXISTS daily_game_user_history ON daily_game_rounds(user_id,game,day DESC) WHERE status<>'playing';
      CREATE TABLE IF NOT EXISTS daily_game_attempts (
        user_id text NOT NULL,
        day date NOT NULL,
        game text NOT NULL,
        number integer NOT NULL CHECK (number BETWEEN 1 AND 5),
        request_id uuid NOT NULL,
        guess text[] NOT NULL,
        feedback jsonb NOT NULL,
        PRIMARY KEY (user_id,day,game,number),
        UNIQUE (user_id,day,game,request_id),
        FOREIGN KEY (user_id,day,game) REFERENCES daily_game_rounds(user_id,day,game) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS daily_game_preferences (
        user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
        share_scores boolean NOT NULL DEFAULT false
      );
      CREATE TABLE IF NOT EXISTS split_clue_matches (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        keeper_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        solver_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        status text NOT NULL DEFAULT 'invited' CHECK (status IN ('invited','playing','solved','failed','declined','cancelled')),
        puzzle jsonb NOT NULL,
        solution text[] NOT NULL,
        hints text[] NOT NULL DEFAULT '{}',
        guesses jsonb NOT NULL DEFAULT '[]',
        updated_at timestamptz NOT NULL DEFAULT now(),
        CHECK (keeper_id<>solver_id)
      );
      CREATE UNIQUE INDEX IF NOT EXISTS split_clue_open_pair ON split_clue_matches(least(keeper_id,solver_id),greatest(keeper_id,solver_id))
        WHERE status IN ('invited','playing');
      CREATE INDEX IF NOT EXISTS split_clue_keeper ON split_clue_matches(keeper_id,updated_at DESC);
      CREATE INDEX IF NOT EXISTS split_clue_solver ON split_clue_matches(solver_id,updated_at DESC);
      ALTER TABLE notifications ADD COLUMN IF NOT EXISTS split_clue_match_id integer REFERENCES split_clue_matches(id) ON DELETE CASCADE;
      CREATE TABLE IF NOT EXISTS discovery_news_items (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        external_key text NOT NULL UNIQUE,
        title text NOT NULL,
        source text NOT NULL,
        summary text NOT NULL,
        url text NOT NULL,
        category text NOT NULL,
        published_at timestamptz NOT NULL,
        fetched_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS discovery_news_recent ON discovery_news_items(published_at DESC,id DESC);
      CREATE TABLE IF NOT EXISTS discovery_news_reads (
        news_id integer NOT NULL REFERENCES discovery_news_items(id) ON DELETE CASCADE,
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        read_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY(news_id,user_id)
      );
      CREATE INDEX IF NOT EXISTS discovery_news_reads_item ON discovery_news_reads(news_id,read_at DESC);
      CREATE TABLE IF NOT EXISTS post_reviews (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        post_id integer REFERENCES posts(id) ON DELETE SET NULL,
        moderator_id text REFERENCES "user"(id) ON DELETE SET NULL,
        action text NOT NULL CHECK (action IN ('dismiss','hide','restore')),
        report_count int NOT NULL CHECK (report_count >= 0),
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS open_post_reports ON post_reports (post_id, created_at DESC) WHERE reviewed_at IS NULL;
      CREATE INDEX IF NOT EXISTS post_reviews_post ON post_reviews (post_id, id DESC);
      CREATE INDEX IF NOT EXISTS posts_created_at ON posts (created_at DESC);
      CREATE INDEX IF NOT EXISTS comments_post ON comments (post_id, id);
      CREATE INDEX IF NOT EXISTS notifications_user ON notifications (user_id, id DESC);
      CREATE INDEX IF NOT EXISTS messages_participants ON messages (sender, recipient, id DESC);
      CREATE TABLE IF NOT EXISTS inbox_threads (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        title text NOT NULL DEFAULT '',
        direct_first text REFERENCES "user"(id) ON DELETE CASCADE,
        direct_second text REFERENCES "user"(id) ON DELETE CASCADE,
        request_sender text REFERENCES "user"(id) ON DELETE SET NULL,
        request_status text NOT NULL DEFAULT 'accepted' CHECK (request_status IN ('pending','accepted','declined')),
        request_kind text NOT NULL DEFAULT 'connection' CHECK (request_kind IN ('connection','inmail','hiring')),
        created_at timestamptz NOT NULL DEFAULT now(),
        CHECK ((direct_first IS NULL AND direct_second IS NULL) OR (direct_first IS NOT NULL AND direct_second IS NOT NULL AND direct_first<>direct_second)),
        UNIQUE(direct_first,direct_second)
      );
      CREATE TABLE IF NOT EXISTS inbox_members (
        thread_id integer NOT NULL REFERENCES inbox_threads(id) ON DELETE CASCADE,
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        read_through integer NOT NULL DEFAULT 0,
        archived boolean NOT NULL DEFAULT false,
        muted boolean NOT NULL DEFAULT false,
        typing_until timestamptz,
        PRIMARY KEY(thread_id,user_id)
      );
      CREATE INDEX IF NOT EXISTS inbox_members_user ON inbox_members(user_id,thread_id);
      ALTER TABLE inbox_members ADD COLUMN IF NOT EXISTS pinned_at timestamptz;
      ALTER TABLE inbox_members ADD COLUMN IF NOT EXISTS marked_unread_at timestamptz;
      ALTER TABLE inbox_members ADD COLUMN IF NOT EXISTS follow_up_at timestamptz;
      ALTER TABLE inbox_members ADD COLUMN IF NOT EXISTS cleared_through integer;
      CREATE INDEX IF NOT EXISTS inbox_members_follow_up ON inbox_members(follow_up_at) WHERE follow_up_at IS NOT NULL;
      ALTER TABLE inbox_threads ADD COLUMN IF NOT EXISTS hiring_application_id integer REFERENCES applications(id) ON DELETE SET NULL;
      ALTER TABLE inbox_threads ADD COLUMN IF NOT EXISTS service_request_id integer REFERENCES service_requests(id) ON DELETE CASCADE;
      CREATE UNIQUE INDEX IF NOT EXISTS inbox_threads_service_request ON inbox_threads(service_request_id);
      ALTER TABLE messages ALTER COLUMN recipient DROP NOT NULL;
      ALTER TABLE messages ADD COLUMN IF NOT EXISTS thread_id integer REFERENCES inbox_threads(id) ON DELETE CASCADE;
      ALTER TABLE messages ADD COLUMN IF NOT EXISTS edited_at timestamptz;
      ALTER TABLE messages ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
      ALTER TABLE messages ADD COLUMN IF NOT EXISTS forwarded boolean NOT NULL DEFAULT false;
      ALTER TABLE messages ADD COLUMN IF NOT EXISTS reply_to_id integer REFERENCES messages(id) ON DELETE SET NULL;
      ALTER TABLE messages ADD COLUMN IF NOT EXISTS pinned_at timestamptz;
      ALTER TABLE messages ADD COLUMN IF NOT EXISTS service_request_card boolean NOT NULL DEFAULT false;
      CREATE UNIQUE INDEX IF NOT EXISTS messages_one_service_card ON messages(thread_id) WHERE service_request_card;
      CREATE INDEX IF NOT EXISTS messages_thread ON messages(thread_id,id DESC);
      WITH linked AS (
        INSERT INTO inbox_threads(title,service_request_id,created_at)
        SELECT title,id,created_at FROM service_requests ON CONFLICT(service_request_id) DO NOTHING RETURNING id,service_request_id
      ), imported AS (
        INSERT INTO messages(thread_id,sender,body,created_at)
        SELECT linked.id,m.sender_id,m.body,m.created_at FROM linked JOIN service_request_messages m ON m.request_id=linked.service_request_id
        WHERE m.kind='message' ORDER BY m.created_at,m.id RETURNING id,thread_id
      ) INSERT INTO inbox_members(thread_id,user_id,read_through)
        SELECT linked.id,participant.id,COALESCE((SELECT max(id) FROM imported WHERE thread_id=linked.id),0)
        FROM linked JOIN service_requests r ON r.id=linked.service_request_id JOIN service_providers p ON p.id=r.provider_id
        CROSS JOIN LATERAL (VALUES (r.client_id),(p.owner_id)) participant(id) ON CONFLICT DO NOTHING;
      CREATE TABLE IF NOT EXISTS message_files (
        message_id integer PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
        filename text NOT NULL,
        mime text NOT NULL,
        content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 5242880)
      );
      CREATE TABLE IF NOT EXISTS message_reactions (
        message_id integer REFERENCES messages(id) ON DELETE CASCADE,
        user_id text REFERENCES "user"(id) ON DELETE CASCADE,
        emoji text NOT NULL,
        PRIMARY KEY(message_id,user_id)
      );
      CREATE TABLE IF NOT EXISTS message_reports (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        message_id integer REFERENCES messages(id) ON DELETE SET NULL,
        reporter_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        sender_name text NOT NULL,
        excerpt text NOT NULL,
        filename text,
        reason text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        reviewed_at timestamptz,
        UNIQUE(message_id,reporter_id)
      );
      CREATE TABLE IF NOT EXISTS inmail_usage (
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        month date NOT NULL,
        used integer NOT NULL DEFAULT 0,
        PRIMARY KEY(user_id,month)
      );
      ALTER TABLE notifications ADD COLUMN IF NOT EXISTS inbox_thread_id integer REFERENCES inbox_threads(id) ON DELETE CASCADE;
      ALTER TABLE notifications ADD COLUMN IF NOT EXISTS inbox_message_id integer REFERENCES messages(id) ON DELETE SET NULL;
      ALTER TABLE notifications ADD COLUMN IF NOT EXISTS job_id integer REFERENCES jobs(id) ON DELETE CASCADE;

      ALTER TABLE jobs ADD COLUMN IF NOT EXISTS screening_questions text[] NOT NULL DEFAULT '{}';
      ALTER TABLE jobs ADD COLUMN IF NOT EXISTS apply_url text;
      ALTER TABLE jobs ADD COLUMN IF NOT EXISTS experience_level text;
      ALTER TABLE jobs ADD COLUMN IF NOT EXISTS salary_min integer;
      ALTER TABLE jobs ADD COLUMN IF NOT EXISTS salary_currency text;
      ALTER TABLE jobs ADD COLUMN IF NOT EXISTS application_deadline date;
      ALTER TABLE jobs ADD COLUMN IF NOT EXISTS interview_stages text[] NOT NULL DEFAULT '{}';
      ALTER TABLE jobs ADD COLUMN IF NOT EXISTS listing_updated_at timestamptz;
      CREATE TABLE IF NOT EXISTS analytics_company_job_visits (
        company_id int NOT NULL REFERENCES professional_companies(id) ON DELETE CASCADE,
        job_id int NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
        viewer_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        source text NOT NULL CHECK (source IN ('overview','jobs','update','project')),
        item_id int NOT NULL DEFAULT 0,
        day date NOT NULL,
        visited_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        PRIMARY KEY (company_id,day,viewer_id,job_id,source,item_id)
      );
      CREATE INDEX IF NOT EXISTS analytics_company_job_attribution ON analytics_company_job_visits(job_id,viewer_id,visited_at DESC);
      ALTER TABLE applications ADD COLUMN IF NOT EXISTS company_job_source text;
      ALTER TABLE applications ADD COLUMN IF NOT EXISTS company_job_source_item int;
      ALTER TABLE ad_campaigns ADD COLUMN IF NOT EXISTS job_id integer REFERENCES jobs(id) ON DELETE SET NULL;
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='ad_campaigns'::regclass AND conname='ad_campaigns_supported_objective') THEN
          ALTER TABLE ad_campaigns DROP CONSTRAINT IF EXISTS ad_campaigns_objective_check;
          ALTER TABLE ad_campaigns ADD CONSTRAINT ad_campaigns_supported_objective
            CHECK (objective IN ('company','website','lead','job'));
        END IF;
      END $$;
      ALTER TABLE applications ADD COLUMN IF NOT EXISTS screening_answers jsonb NOT NULL DEFAULT '[]';
      ALTER TABLE profiles ADD COLUMN IF NOT EXISTS discoverable_for_hiring boolean NOT NULL DEFAULT false;
      CREATE TABLE IF NOT EXISTS hiring_candidate_notes (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        application_id integer NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
        author_id text REFERENCES "user"(id) ON DELETE SET NULL,
        body text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS hiring_notes_application ON hiring_candidate_notes(application_id,id DESC);
      CREATE TABLE IF NOT EXISTS hiring_talent (
        job_id integer NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
        member_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        added_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY(job_id,member_id)
      );
      CREATE TABLE IF NOT EXISTS job_alerts (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        keyword text NOT NULL DEFAULT '',
        location text NOT NULL DEFAULT '',
        work_mode text NOT NULL DEFAULT '',
        employment_type text NOT NULL DEFAULT '',
        company_id integer REFERENCES professional_companies(id) ON DELETE CASCADE,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS job_alerts_by_member ON job_alerts(user_id,id);
      CREATE TABLE IF NOT EXISTS platform_suspensions (
        member_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
        moderator_id text REFERENCES "user"(id) ON DELETE SET NULL,
        reason text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      ALTER TABLE jobs ADD COLUMN IF NOT EXISTS moderation_hidden_at timestamptz;
      ALTER TABLE ad_campaigns ADD COLUMN IF NOT EXISTS review_status text NOT NULL DEFAULT 'approved'
        CHECK (review_status IN ('pending','approved','rejected'));
      ALTER TABLE ad_campaigns ADD COLUMN IF NOT EXISTS review_reason text;
      CREATE TABLE IF NOT EXISTS platform_reports (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        reporter_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        kind text NOT NULL,
        target_id text NOT NULL,
        reason text NOT NULL,
        detail text NOT NULL DEFAULT '',
        created_at timestamptz NOT NULL DEFAULT now(),
        reviewed_at timestamptz,
        reviewed_by text REFERENCES "user"(id) ON DELETE SET NULL,
        UNIQUE(reporter_id,kind,target_id)
      );
      CREATE INDEX IF NOT EXISTS platform_reports_open ON platform_reports(id DESC) WHERE reviewed_at IS NULL;
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='platform_reports'::regclass AND conname='platform_reports_allowed_kind') THEN
          ALTER TABLE platform_reports DROP CONSTRAINT IF EXISTS platform_reports_kind_check;
          ALTER TABLE platform_reports DROP CONSTRAINT IF EXISTS platform_reports_supported_kind;
          ALTER TABLE platform_reports ADD CONSTRAINT platform_reports_allowed_kind
            CHECK (kind IN ('member','job','campaign','company','event'));
        END IF;
      END $$;
      CREATE TABLE IF NOT EXISTS platform_audit (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        actor_id text REFERENCES "user"(id) ON DELETE SET NULL,
        action text NOT NULL,
        target_type text NOT NULL,
        target_id text NOT NULL,
        reason text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS platform_staff_invitations (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        member_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        invited_by text REFERENCES "user"(id) ON DELETE SET NULL,
        role text NOT NULL CHECK (role IN ('operations','moderator','finance')),
        token_hash text NOT NULL UNIQUE,
        expires_at timestamptz NOT NULL,
        accepted_at timestamptz,
        revoked_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS platform_staff_invitation_pending
        ON platform_staff_invitations(member_id) WHERE accepted_at IS NULL AND revoked_at IS NULL;
      CREATE TABLE IF NOT EXISTS platform_announcements (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        author_id text REFERENCES "user"(id) ON DELETE SET NULL,
        title text NOT NULL,
        body text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        published_at timestamptz,
        archived_at timestamptz
      );
      CREATE TABLE IF NOT EXISTS connected_integrations (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        owner_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        company_id integer REFERENCES professional_companies(id) ON DELETE CASCADE,
        kind text NOT NULL CHECK(kind IN ('ats','crm')),
        name text NOT NULL,
        token_hash text NOT NULL UNIQUE,
        token_hint text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL,
        last_used_at timestamptz,
        revoked_at timestamptz,
        CHECK ((kind='ats')=(company_id IS NOT NULL))
      );
      CREATE INDEX IF NOT EXISTS integrations_owner ON connected_integrations(owner_id,id DESC);
      ALTER TABLE ad_campaigns ADD COLUMN IF NOT EXISTS payment_required boolean NOT NULL DEFAULT false;
      CREATE TABLE IF NOT EXISTS ad_payments (
        id uuid PRIMARY KEY,
        campaign_id integer NOT NULL REFERENCES ad_campaigns(id) ON DELETE CASCADE,
        price_id text NOT NULL,
        quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 1000),
        amount integer NOT NULL CHECK(amount>0),
        currency text NOT NULL,
        live boolean NOT NULL,
        session_id text UNIQUE,
        payment_intent text UNIQUE,
        state text NOT NULL DEFAULT 'open' CHECK(state IN ('open','paid','expired','refunded')),
        expires_at timestamptz NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        paid_at timestamptz
      );
      CREATE UNIQUE INDEX IF NOT EXISTS ad_active_payment ON ad_payments(campaign_id,live)
        WHERE state IN ('open','paid');
      CREATE TABLE IF NOT EXISTS company_verifications (
        company_id integer PRIMARY KEY REFERENCES professional_companies(id) ON DELETE CASCADE,
        website text NOT NULL,
        domain text NOT NULL,
        challenge text NOT NULL,
        expires_at timestamptz NOT NULL,
        verified_at timestamptz
      );
      CREATE UNIQUE INDEX IF NOT EXISTS verified_organization_domain ON company_verifications(domain) WHERE verified_at IS NOT NULL;
      CREATE TABLE IF NOT EXISTS company_ownership_claims (
        id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        company_id int NOT NULL REFERENCES professional_companies(id) ON DELETE CASCADE,
        claimant_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        original_owner_id text NOT NULL,
        website text NOT NULL,
        domain text NOT NULL,
        explanation text NOT NULL,
        challenge text NOT NULL,
        status text NOT NULL DEFAULT 'proof' CHECK (status IN ('proof','review','approved','declined')),
        requested_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL,
        proof_at timestamptz,
        reviewed_at timestamptz,
        decision_note text
      );
      CREATE UNIQUE INDEX IF NOT EXISTS company_ownership_open_claim ON company_ownership_claims(company_id,claimant_id)
        WHERE status IN ('proof','review');
      CREATE TABLE IF NOT EXISTS company_duplicate_reviews (
        review_key text PRIMARY KEY,
        reviewed_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS account_deletion_requests (
        member_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
        token_hash text NOT NULL,
        expires_at timestamptz NOT NULL
      );
      CREATE INDEX IF NOT EXISTS application_timeline ON application_events (application_id, id DESC);
      ALTER TABLE connections ADD COLUMN IF NOT EXISTS requested_at timestamptz;
      ALTER TABLE connections ALTER COLUMN requested_at SET DEFAULT now();
      ALTER TABLE connections ADD COLUMN IF NOT EXISTS accepted_at timestamptz;
      ALTER TABLE connections ADD COLUMN IF NOT EXISTS invitation_note text NOT NULL DEFAULT '';
      ALTER TABLE connections ADD COLUMN IF NOT EXISTS ignored_at timestamptz;
      CREATE INDEX IF NOT EXISTS connections_by_sender ON connections(sender,accepted,recipient);
      CREATE INDEX IF NOT EXISTS connections_by_recipient ON connections(recipient,accepted,sender);
      CREATE INDEX IF NOT EXISTS verified_projects_by_owner ON projects(owner_id,verified_at DESC,id DESC)
        WHERE is_public AND verified_at IS NOT NULL;
      ALTER TABLE profiles ADD COLUMN IF NOT EXISTS open_to_collaborate boolean NOT NULL DEFAULT false;
      ALTER TABLE notifications ADD COLUMN IF NOT EXISTS network_section text;
      CREATE TABLE IF NOT EXISTS hidden_network_suggestions (
        viewer_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        member_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        PRIMARY KEY (viewer_id,member_id),
        CHECK (viewer_id<>member_id)
      );
      CREATE TABLE IF NOT EXISTS network_introductions (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        requester_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        target_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        introducer_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        note text NOT NULL,
        status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined','withdrawn')),
        thread_id integer REFERENCES inbox_threads(id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CHECK (requester_id<>target_id AND requester_id<>introducer_id AND target_id<>introducer_id)
      );
      CREATE UNIQUE INDEX IF NOT EXISTS network_intro_pending ON network_introductions (requester_id,target_id, introducer_id) WHERE status='pending';
      CREATE INDEX IF NOT EXISTS network_intro_received ON network_introductions (introducer_id,status,id DESC);
      CREATE INDEX IF NOT EXISTS network_intro_sent ON network_introductions (requester_id,status,id DESC);
      CREATE TABLE IF NOT EXISTS company_permissions (
        company_id integer NOT NULL, user_id text NOT NULL,
        permission text NOT NULL CHECK (permission IN ('content','hiring','analytics')),
        PRIMARY KEY(company_id,user_id,permission),
        FOREIGN KEY(company_id,user_id) REFERENCES company_members(company_id,user_id) ON DELETE CASCADE
      );
      ALTER TABLE professional_companies ADD COLUMN IF NOT EXISTS benefits text NOT NULL DEFAULT '';
      ALTER TABLE professional_companies ADD COLUMN IF NOT EXISTS work_policy text NOT NULL DEFAULT '';
      ALTER TABLE professional_companies ADD COLUMN IF NOT EXISTS hiring_process text NOT NULL DEFAULT '';
      ALTER TABLE professional_companies ADD COLUMN IF NOT EXISTS employee_stories text NOT NULL DEFAULT '';
      ALTER TABLE professional_companies ADD COLUMN IF NOT EXISTS pinned_post_id integer REFERENCES posts(id) ON DELETE SET NULL;
      CREATE TABLE IF NOT EXISTS company_life_photos (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        company_id integer NOT NULL REFERENCES professional_companies(id) ON DELETE CASCADE,
        content bytea NOT NULL, mime text NOT NULL, alt text NOT NULL
      );
      CREATE INDEX IF NOT EXISTS company_life_photos_company ON company_life_photos(company_id,id);
      CREATE TABLE IF NOT EXISTS company_projects (
        company_id integer NOT NULL REFERENCES professional_companies(id) ON DELETE CASCADE,
        project_id integer NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        job_id integer REFERENCES jobs(id) ON DELETE SET NULL,
        approved boolean NOT NULL DEFAULT false,
        PRIMARY KEY(company_id,project_id)
      );
      CREATE INDEX IF NOT EXISTS company_projects_job ON company_projects(job_id) WHERE approved;
      CREATE TABLE IF NOT EXISTS company_interest (
        company_id integer NOT NULL REFERENCES professional_companies(id) ON DELETE CASCADE,
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(company_id,user_id)
      );
      CREATE TABLE IF NOT EXISTS company_threads (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        company_id integer NOT NULL REFERENCES professional_companies(id) ON DELETE CASCADE,
        member_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        topic text NOT NULL CHECK (topic IN ('Careers','Business')),
        UNIQUE(company_id,member_id,topic)
      );
      CREATE TABLE IF NOT EXISTS company_messages (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        thread_id integer NOT NULL REFERENCES company_threads(id) ON DELETE CASCADE,
        author_id text REFERENCES "user"(id) ON DELETE SET NULL,
        as_company boolean NOT NULL,
        body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 2000),
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS company_messages_thread ON company_messages(thread_id,id DESC);
      ${adminOperationsSchema}
    `);
  } finally {
    try {
      await lock.query("SELECT pg_advisory_unlock(77124831)");
    } finally {
      lock.release();
    }
  }
}
