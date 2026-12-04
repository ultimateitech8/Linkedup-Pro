import {
  BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException,
  Get, NotFoundException, Param, Patch, Post, Query, Req, Res, StreamableFile, UploadedFile, UseGuards, UseInterceptors
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { currentUser, MemberUploadGuard, positiveId, read, requireUser } from './access.js';
import { aiConfigured } from './ai-provider.js';
import { companyJobSource, recordCompanyJobVisit } from './analytics-events.js';
import { companyCapability, managesJob } from './company-access.js';
import { verifiedCompany } from './company-verification.js';
import { companyJobProjects, companyResponseHistory } from './company-workspace.js';
import { adminDemoMode, appOrigin, auth, db, demoAdminEmail, demoAdminPassword, demoEmail, demoMode, demoPassword,
  emailEnabled, inviteOnly, isLearningInstructor, isModerator, isPlatformAdmin, loginProviders, staffRole } from './database.js';
import { jobFields, jobVisibility, openJob, publishedJob, similarJobs } from './jobs-query.js';
import { listedSkills } from './job-skills.js';
import { reviewedSkills } from './learning-projects.js';
import { applicationAnswers, applicationStages, jobListingInput, matchingJobAlerts, moveApplication } from './hiring.js';
import { inboxFile } from './inbox.js';
import { loadModeration, reportPost, reviewPost } from './moderation.js';
import { eligibleMember, paired } from './network.js';
import { platformStaff } from './platform-admin.js';
import { listDashboardPosts, postAccess } from './posts.js';
import { publicProfileSections } from './profile-details.js';
import { coverMaxBytes, validateCover, type CoverUpload } from './publication-cover.js';
import { notifyMember } from './realtime.js';
import { resumeDisposition, resumeMaxBytes, type ResumeUpload, validateResume } from './resume.js';

const text = (length: number) => z.string().trim().min(1).max(length);
const optionalText = (length: number) => z.string().trim().max(length).default('');
const personId = text(128);
const optionalUrl = z.union([z.literal(''), z.url({ protocol: /^https?$/ }).max(2048)]).default('');
const reasons = z.enum(['Spam', 'Harassment', 'Fraud or impersonation', 'Inappropriate content', 'Other']);
const reaction = z.enum(['like','celebrate','support','love','insightful','funny']);
const profileActivityType = z.enum(['posts','comments','videos','images','articles','newsletters','events','documents']);
const publicPerson = 'u.id, u.name, u.image, COALESCE(p.headline, \'\') AS headline, COALESCE(p.location, \'\') AS location';

@Controller('api')
export class PlatformController {
  @Get('health')
  async health() {
    await db.query('SELECT 1');
    return { ok: true };
  }

  @Post('demo/:person')
  async demo(@Param('person') rawPerson: string, @Req() request: Request, @Res() response: Response) {
    if (!demoMode) throw new NotFoundException();
    const origin = request.get('origin');
    if (origin && origin !== appOrigin) throw new ForbiddenException();
    const person = read(z.enum(['alex', 'maya', 'jordan', 'admin']), rawPerson);
    if (person==='admin' && !adminDemoMode) throw new NotFoundException();
    const credentials = person==='admin' ? { email:demoAdminEmail,password:demoAdminPassword } :
      { email:person==='alex' ? demoEmail : `${person}@example.test`,password:demoPassword };
    const upstream = await auth.api.signInEmail({
      body: credentials,
      asResponse: true
    });
    for (const cookie of upstream.headers.getSetCookie()) response.append('Set-Cookie', cookie);
    response.status(upstream.status).type('json').send(await upstream.text());
  }

  @Get('dashboard')
  async dashboard(@Req() request: Request) {
    const user = await currentUser(request);
    if (!user) return { demoMode, emailEnabled, inviteOnly, loginProviders, me: null };

    const [profile, posts, people, jobs, projects, applications, notifications, messages, pendingProjects, hiring] = await Promise.all([
      db.query(
        `SELECT ${publicPerson}, COALESCE(about,'') AS about, COALESCE(skills,'{}') AS skills,u."onboardingStatus",
          u."createdAt" AS "joinedAt",u."updatedAt" AS "profileUpdatedAt",u."emailVerified" AS "emailVerified",
          COALESCE(p.public_profile,false) AS "publicProfile",COALESCE(p.public_sections,'{}') AS "publicSections",p.public_slug AS "publicSlug",
          COALESCE(p.discoverable_for_hiring,false) AS "discoverableForHiring",
          EXISTS(SELECT 1 FROM profile_media m WHERE m.user_id=u.id AND m.kind='banner') AS "hasBanner",
          (SELECT count(*)::int FROM connections WHERE accepted AND (sender=u.id OR recipient=u.id)) AS connections,
          (SELECT count(*)::int FROM member_followers follower WHERE follower.followed_id=u.id) AS followers,
          (SELECT count(*)::int FROM member_followers follower WHERE follower.follower_id=u.id) AS "followingCount"
         FROM "user" u LEFT JOIN profiles p ON p.user_id=u.id WHERE u.id=$1`, [user.id]
      ),
      listDashboardPosts(user.id),
      db.query(
        `SELECT ${publicPerson}, COALESCE(p.about,'') AS about, COALESCE(p.skills,'{}') AS skills,
          EXISTS(SELECT 1 FROM member_followers follower WHERE follower.follower_id=$1 AND follower.followed_id=u.id) AS following,
          CASE WHEN c.accepted THEN 'connected' WHEN c.sender=$1 THEN 'sent' WHEN c.recipient=$1 AND c.ignored_at IS NULL THEN 'received' ELSE 'none' END AS connection
         FROM "user" u LEFT JOIN profiles p ON p.user_id=u.id
         LEFT JOIN connections c ON (c.sender=$1 AND c.recipient=u.id) OR (c.recipient=$1 AND c.sender=u.id)
         WHERE u.id<>$1 ORDER BY u.name LIMIT 120`, [user.id]
      ),
      db.query(
        `SELECT ${jobFields} FROM jobs j WHERE ${jobVisibility} ORDER BY j.created_at DESC LIMIT 200`, [user.id]
      ),
      db.query(
        `SELECT pr.id,pr.title,pr.contribution,pr.url,pr.verified_at AS "verifiedAt",pr.is_public AS "isPublic",
          pr.verifier_id AS "verifierId",v.name AS verifier,pr.cover IS NOT NULL AS "hasCover",
          lc.id AS "learningCourseId",lr.name AS "learningReviewer",${reviewedSkills('lc')} AS "learningSkills"
         FROM projects pr LEFT JOIN "user" v ON v.id=pr.verifier_id
         LEFT JOIN learning_submissions ls ON ls.project_id=pr.id AND ls.status='approved'
         LEFT JOIN learning_courses lc ON lc.id=ls.course_id LEFT JOIN "user" lr ON lr.id=ls.reviewed_by
         WHERE pr.owner_id=$1 ORDER BY pr.id DESC`, [user.id]
      ),
      db.query(
        `SELECT a.id, a.job_id AS "jobId",j.title,
          COALESCE((SELECT name FROM professional_companies c WHERE c.id=j.company_id),j.company) AS company,
          a.resume_url AS "resumeUrl", resume.filename AS "resumeFileName",a.screening_answers AS "screeningAnswers",
          COALESCE((SELECT json_agg(json_build_object('status',e.status,'createdAt',e.created_at) ORDER BY e.id DESC)
            FROM application_events e WHERE e.application_id=a.id),'[]') AS timeline
         FROM applications a JOIN jobs j ON j.id=a.job_id LEFT JOIN application_resumes resume ON resume.application_id=a.id
         WHERE a.user_id=$1 ORDER BY a.id DESC`, [user.id]
      ),
      db.query(
        `SELECT id,message,category,seen,created_at AS "createdAt",publication_article_id AS "articleId",company_id AS "companyId",
          service_request_id AS "serviceRequestId",post_id AS "postId",inbox_thread_id AS "threadId",job_id AS "jobId",event_id AS "eventId",
          post_collaborator_id AS "collaborationId",network_section AS "networkSection",split_clue_match_id AS "splitClueMatchId",
          (SELECT r.title FROM service_requests r JOIN service_providers p ON p.id=r.provider_id
            WHERE r.id=notifications.service_request_id AND (r.client_id=$1 OR p.owner_id=$1)) AS "serviceRequestTitle",
          (SELECT status FROM post_collaborators collaboration WHERE collaboration.id=notifications.post_collaborator_id) AS "collaborationStatus"
         FROM notifications WHERE user_id=$1 ORDER BY id DESC LIMIT 30`, [user.id]
      ),
      db.query(
        'SELECT id,sender,recipient,body,created_at AS "createdAt" FROM messages WHERE recipient IS NOT NULL AND deleted_at IS NULL AND (sender=$1 OR recipient=$1) ORDER BY id DESC LIMIT 300', [user.id]
      ),
      db.query(
        `SELECT pr.id,pr.title,pr.contribution,pr.url,u.name AS owner FROM projects pr JOIN "user" u ON u.id=pr.owner_id
         WHERE pr.verifier_id=$1 AND pr.verified_at IS NULL ORDER BY pr.id DESC`, [user.id]
      ),
      db.query(
        `SELECT a.id,a.job_id AS "jobId",u.id AS "applicantId",u.name AS applicant,a.note,
          a.resume_url AS "resumeUrl", resume.filename AS "resumeFileName",a.screening_answers AS "screeningAnswers",
          COALESCE((SELECT e.status FROM application_events e WHERE e.application_id=a.id ORDER BY e.id DESC LIMIT 1),'Submitted') AS status,
          CASE WHEN pr.id IS NOT NULL THEN json_build_object('title',pr.title,'contribution',pr.contribution,'url',pr.url,'verified',pr.verified_at IS NOT NULL) END AS project
         FROM applications a JOIN jobs j ON j.id=a.job_id JOIN "user" u ON u.id=a.user_id
         LEFT JOIN projects pr ON pr.id=a.project_id LEFT JOIN application_resumes resume ON resume.application_id=a.id
         WHERE ${managesJob('$1')} ORDER BY a.id DESC`, [user.id]
      )
    ]);
    return {
      demoMode, emailEnabled, inviteOnly, loginProviders,
      me: { ...profile.rows[0], email: user.email, aiAvailable: aiConfigured, isModerator: isModerator(user),
        isLearningInstructor: isLearningInstructor(user), isPlatformAdmin: isPlatformAdmin(user), isPlatformStaff: Boolean(staffRole(user)), twoFactorEnabled: user.twoFactorEnabled ?? false },
      posts: posts.rows, people: people.rows, jobs: jobs.rows, projects: projects.rows,
      applications: applications.rows, notifications: notifications.rows, messages: messages.rows,
      pendingProjects: pendingProjects.rows, hiring: hiring.rows
    };
  }

  @Patch('profile')
  async profile(@Req() request: Request, @Body() body: unknown) {
    const user = await requireUser(request);
    const fields = read(z.object({ name: text(100), headline: optionalText(140), location: optionalText(100),
      about: optionalText(2000), skills: z.array(text(50)).max(20).default([]).transform((skills) =>
        [...new Map(skills.map((skill) => [skill.toLowerCase(), skill])).values()]) }), body);
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      await client.query('UPDATE "user" SET name=$2,"updatedAt"=now() WHERE id=$1', [user.id, fields.name]);
      await client.query(
        `INSERT INTO profiles(user_id,headline,location,about,skills) VALUES($1,$2,$3,$4,$5)
         ON CONFLICT(user_id) DO UPDATE SET headline=EXCLUDED.headline, location=EXCLUDED.location,
           about=EXCLUDED.about, skills=EXCLUDED.skills`,
        [user.id, fields.headline, fields.location, fields.about, fields.skills]
      );
      await client.query(`DELETE FROM profile_endorsements WHERE subject_id=$1 AND NOT EXISTS(
        SELECT 1 FROM unnest($2::text[]) item WHERE lower(item)=profile_endorsements.skill)`, [user.id,fields.skills]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    return { ok: true };
  }

  @Get('profile/activity')
  async profileActivity(@Req() request: Request) {
    const user = await requireUser(request);
    const { rows: [summary] } = await db.query(
      `SELECT
        COALESCE((SELECT content_type FROM profile_activity_preferences WHERE user_id=$1),'posts') AS selected,
        (SELECT count(*)::int FROM posts WHERE author_id=$1 AND created_at >= now()-interval '360 days') AS posts,
        (SELECT count(*)::int FROM comments WHERE author_id=$1 AND created_at >= now()-interval '360 days') AS comments,
        (SELECT count(DISTINCT p.id)::int FROM posts p LEFT JOIN feed_attachments a ON a.post_id=p.id
          WHERE p.author_id=$1 AND p.created_at >= now()-interval '360 days'
          AND (p.video_url IS NOT NULL OR a.content_type LIKE 'video/%')) AS videos,
        (SELECT count(DISTINCT p.id)::int FROM posts p LEFT JOIN feed_attachments a ON a.post_id=p.id
          WHERE p.author_id=$1 AND p.created_at >= now()-interval '360 days'
          AND (p.image IS NOT NULL OR a.content_type LIKE 'image/%')) AS images,
        (SELECT count(*)::int FROM publication_articles WHERE author_id=$1 AND published_at IS NOT NULL
          AND published_at >= now()-interval '360 days' AND newsletter_id IS NULL) AS articles,
        (SELECT count(*)::int FROM newsletters WHERE owner_id=$1 AND created_at >= now()-interval '360 days') AS newsletters,
        (SELECT count(*)::int FROM professional_events WHERE host_id=$1 AND starts_at >= now()-interval '360 days') AS events,
        (SELECT count(DISTINCT p.id)::int FROM posts p JOIN feed_attachments a ON a.post_id=p.id
          WHERE p.author_id=$1 AND p.created_at >= now()-interval '360 days'
          AND a.content_type='application/pdf') AS documents`, [user.id]
    );
    const selected = profileActivityType.catch('posts').parse(summary.selected);
    const queries: Record<z.infer<typeof profileActivityType>, string> = {
      posts: `SELECT p.id::text, 'post' AS type, COALESCE(NULLIF(p.body,''),'Published an update') AS title,
        CASE WHEN p.image IS NOT NULL OR p.video_url IS NOT NULL OR EXISTS(SELECT 1 FROM feed_attachments a WHERE a.post_id=p.id)
          THEN 'Includes media' ELSE '' END AS description, p.created_at AS "createdAt",
        concat((SELECT count(*) FROM reactions r WHERE r.post_id=p.id),' reactions · ',
          (SELECT count(*) FROM comments c WHERE c.post_id=p.id),' comments') AS meta
        FROM posts p WHERE p.author_id=$1 AND p.created_at >= now()-interval '360 days' ORDER BY p.created_at DESC LIMIT 12`,
      comments: `SELECT c.id::text, 'comment' AS type, c.body AS title,
        concat('Commented on: ',left(COALESCE(NULLIF(p.body,''),'Media post'),110)) AS description,
        c.created_at AS "createdAt", 'Comment' AS meta FROM comments c JOIN posts p ON p.id=c.post_id
        WHERE c.author_id=$1 AND c.created_at >= now()-interval '360 days' ORDER BY c.created_at DESC LIMIT 12`,
      videos: `SELECT DISTINCT ON (p.id) p.id::text, 'video' AS type, COALESCE(NULLIF(p.body,''),'Shared a video') AS title,
        'Video post' AS description,p.created_at AS "createdAt",'Video' AS meta FROM posts p LEFT JOIN feed_attachments a ON a.post_id=p.id
        WHERE p.author_id=$1 AND p.created_at >= now()-interval '360 days' AND (p.video_url IS NOT NULL OR a.content_type LIKE 'video/%')
        ORDER BY p.id,p.created_at DESC LIMIT 12`,
      images: `SELECT DISTINCT ON (p.id) p.id::text, 'image' AS type, COALESCE(NULLIF(p.body,''),'Shared an image') AS title,
        'Image post' AS description,p.created_at AS "createdAt",'Image' AS meta FROM posts p LEFT JOIN feed_attachments a ON a.post_id=p.id
        WHERE p.author_id=$1 AND p.created_at >= now()-interval '360 days' AND (p.image IS NOT NULL OR a.content_type LIKE 'image/%')
        ORDER BY p.id,p.created_at DESC LIMIT 12`,
      articles: `SELECT id::text,'article' AS type,title,excerpt AS description,published_at AS "createdAt",'Article' AS meta
        FROM publication_articles WHERE author_id=$1 AND newsletter_id IS NULL AND published_at IS NOT NULL
        AND published_at >= now()-interval '360 days' ORDER BY published_at DESC LIMIT 12`,
      newsletters: `SELECT id::text,'newsletter' AS type,title,description,created_at AS "createdAt",
        concat(edition_count,' editions') AS meta FROM newsletters WHERE owner_id=$1
        AND created_at >= now()-interval '360 days' ORDER BY created_at DESC LIMIT 12`,
      events: `SELECT id::text,'event' AS type,title,description,starts_at AS "createdAt",
        concat(category,' · ',format) AS meta FROM professional_events WHERE host_id=$1
        AND starts_at >= now()-interval '360 days' ORDER BY starts_at DESC LIMIT 12`,
      documents: `SELECT DISTINCT ON (p.id) p.id::text,'document' AS type,
        COALESCE(NULLIF(p.body,''),a.filename) AS title,a.filename AS description,p.created_at AS "createdAt",'Document' AS meta
        FROM posts p JOIN feed_attachments a ON a.post_id=p.id WHERE p.author_id=$1
        AND p.created_at >= now()-interval '360 days' AND a.content_type='application/pdf'
        ORDER BY p.id,p.created_at DESC LIMIT 12`
    };
    const items = await db.query(queries[selected], [user.id]);
    const labels = { posts: 'Posts', comments: 'Comments', videos: 'Videos', images: 'Images', articles: 'Articles',
      newsletters: 'Newsletters', events: 'Events', documents: 'Documents' } as const;
    return {
      selected,
      options: Object.entries(labels).map(([id,label]) => ({ id, label, count: Number(summary[id] ?? 0) })),
      items: items.rows
    };
  }

  @Patch('profile/activity')
  async updateProfileActivity(@Req() request: Request, @Body() body: unknown) {
    const user = await requireUser(request);
    const { type } = read(z.object({ type: profileActivityType }), body);
    await db.query(`INSERT INTO profile_activity_preferences(user_id,content_type,updated_at) VALUES($1,$2,now())
      ON CONFLICT(user_id) DO UPDATE SET content_type=EXCLUDED.content_type,updated_at=now()`, [user.id,type]);
    return { ok: true, selected: type };
  }

  @Patch('profile/visibility')
  async profileVisibility(@Req() request: Request, @Body() body: unknown) {
    const user = await requireUser(request);
    const fields = read(z.object({
      publicProfile: z.boolean(),
      publicSections: z.array(z.enum(publicProfileSections)).max(publicProfileSections.length)
    }), body);
    await db.query(`INSERT INTO profiles(user_id,public_profile,public_sections) VALUES($1,$2,$3)
      ON CONFLICT(user_id) DO UPDATE SET public_profile=EXCLUDED.public_profile,public_sections=EXCLUDED.public_sections`,
    [user.id, fields.publicProfile, [...new Set(fields.publicSections)]]);
    return { ok: true };
  }

  @Get('profiles/:id')
  async memberProfile(@Req() request: Request, @Param('id') id: string) {
    const user = await requireUser(request);
    const { rows: [profile] } = await db.query(`SELECT ${publicPerson},COALESCE(p.about,'') AS about,COALESCE(p.skills,'{}') AS skills,
      COALESCE(p.open_to_collaborate,false) AS "openToCollaborate",
      EXISTS(SELECT 1 FROM member_followers follower WHERE follower.follower_id=$1 AND follower.followed_id=u.id) AS following,
      CASE WHEN c.accepted THEN 'connected' WHEN c.sender=$1 THEN 'sent' WHEN c.recipient=$1 AND c.ignored_at IS NULL THEN 'received' ELSE 'none' END AS connection
      FROM "user" u LEFT JOIN profiles p ON p.user_id=u.id
      LEFT JOIN connections c ON (c.sender=$1 AND c.recipient=u.id) OR (c.sender=u.id AND c.recipient=$1)
      WHERE u.id=$2 AND ${eligibleMember('u')}`, [user.id, read(personId, id)]);
    if (!profile) throw new NotFoundException('This profile is unavailable.');
    return profile;
  }

  @Get('profiles/:id/projects')
  async memberProjects(@Req() request: Request, @Param('id') id: string) {
    await requireUser(request);
    return (await db.query(
      `SELECT pr.id,pr.title,pr.contribution,pr.url,pr.is_public AS "isPublic",pr.verified_at AS "verifiedAt",
         CASE WHEN pr.verified_at IS NOT NULL THEN v.name END AS verifier,pr.cover IS NOT NULL AS "hasCover",
         lc.id AS "learningCourseId",lr.name AS "learningReviewer",${reviewedSkills('lc')} AS "learningSkills"
       FROM projects pr JOIN "user" u ON u.id=pr.owner_id LEFT JOIN "user" v ON v.id=pr.verifier_id
       LEFT JOIN learning_submissions ls ON ls.project_id=pr.id AND ls.status='approved'
       LEFT JOIN learning_courses lc ON lc.id=ls.course_id LEFT JOIN "user" lr ON lr.id=ls.reviewed_by
       WHERE pr.owner_id=$1 AND pr.is_public AND ${eligibleMember('u')}
       ORDER BY (pr.verified_at IS NOT NULL OR ls.id IS NOT NULL) DESC,pr.id DESC LIMIT 50`, [read(personId,id)]
    )).rows;
  }

  @Delete('posts/:id')
  async deletePost(@Req() request: Request, @Param('id') id: string) {
    const user = await requireUser(request);
    const result = await db.query(`DELETE FROM posts post WHERE id=$1
      AND ((post.company_id IS NULL AND post.author_id=$2) OR ${companyCapability('post.company_id','$2','content')})`, [read(positiveId,id), user.id]);
    if (!result.rowCount) throw new NotFoundException();
    return { ok: true };
  }

  @Post('posts/:id/:action')
  @UseGuards(MemberUploadGuard)
  @UseInterceptors(FileInterceptor('media', { limits: { fileSize: resumeMaxBytes + 1, fieldSize: 8192, fields: 1, files: 1, parts: 3 } }))
  async postAction(@Req() request: Request, @Param('id') id: string, @Param('action') rawAction: string, @Body() body: unknown,
      @UploadedFile() upload?: ResumeUpload) {
    const user = await requireUser(request);
    const post = read(positiveId, id);
    const action = read(z.enum(['like','bookmark','comment','report','repost','dismiss']), rawAction);
    if (action === 'report') {
      const { reason } = read(z.object({ reason: reasons.default('Other') }), body ?? {});
      await reportPost(post, user.id, reason);
      return { ok: true };
    }
    const access = await postAccess(user.id, post);
    if (!access) throw new NotFoundException('This post is unavailable.');
    if (!access.canParticipate && (action === 'like' || action === 'repost')) {
      throw new ForbiddenException('This discussion is unavailable for participation.');
    }
    if (action === 'dismiss') {
      await db.query(`INSERT INTO post_dismissals(post_id,user_id) VALUES ($1,$2)
        ON CONFLICT(post_id,user_id) DO UPDATE SET dismissed_at=now()`, [post,user.id]);
      return { ok: true };
    }
    if (action === 'comment' && !access.canComment) throw new ForbiddenException('Comments are unavailable for this post.');
    if (action === 'comment') {
      const fields = read(z.object({ body: z.string().trim().max(1000).default('') }), body ?? {});
      const media = upload ? inboxFile(upload) : undefined;
      if (media && !['image/jpeg','image/png','image/webp','image/gif'].includes(media.mime)) {
        throw new BadRequestException('Comments support JPG, PNG, WebP, and GIF media only.');
      }
      if (!fields.body && !media) throw new BadRequestException('Write a comment or add media.');
      const notice = await db.query<{ user_id:string }>(`WITH created AS (
        INSERT INTO comments(post_id,author_id,body,media,media_type,media_filename)
        VALUES ($1,$2,$3,$4,$5,$6) RETURNING post_id
      ) INSERT INTO notifications(user_id,message,category,post_id)
        SELECT target.author_id,$7 || ' commented on your group post.','Groups',target.id
        FROM created JOIN posts target ON target.id=created.post_id
        LEFT JOIN group_member_preferences preference ON preference.group_id=target.group_id AND preference.user_id=target.author_id
        WHERE target.group_id IS NOT NULL AND target.author_id<>$2 AND COALESCE(preference.notify_comments,true)
          AND NOT COALESCE(preference.muted,false) AND COALESCE(preference.notification_frequency,'all') IN ('all','important')
        RETURNING user_id`, [post,user.id,fields.body,media?.content ?? null,media?.mime ?? null,media?.filename ?? null,user.name]);
      notice.rows.forEach((recipient) => notifyMember(recipient.user_id));
    } else if (action === 'like') {
      const fields = read(z.object({ active: z.boolean(), reaction: reaction.default('like') }), body);
      await db.query(fields.active
        ? `INSERT INTO reactions(post_id,user_id,kind) VALUES ($1,$2,$3)
           ON CONFLICT(post_id,user_id) DO UPDATE SET kind=EXCLUDED.kind,created_at=now()`
        : `DELETE FROM reactions WHERE post_id=$1 AND user_id=$2`, fields.active ? [post,user.id,fields.reaction] : [post,user.id]);
    } else if (action === 'repost') {
      const { active, thoughts } = read(z.object({ active: z.boolean(), thoughts: z.string().trim().max(1000).default('') }), body);
      const eligible = await db.query('SELECT 1 FROM posts WHERE id=$1 AND group_id IS NULL AND event_id IS NULL', [post]);
      if (!eligible.rowCount) throw new BadRequestException('This post cannot be reposted.');
      await db.query(active
        ? `INSERT INTO post_reposts(post_id,user_id,thoughts) VALUES($1,$2,$3)
           ON CONFLICT(post_id,user_id) DO UPDATE SET created_at=now(),thoughts=EXCLUDED.thoughts`
        : 'DELETE FROM post_reposts WHERE post_id=$1 AND user_id=$2', active ? [post,user.id,thoughts] : [post,user.id]);
    } else {
      const { active } = read(z.object({ active: z.boolean() }), body);
      await db.query(active
        ? `INSERT INTO bookmarks(post_id,user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`
        : `DELETE FROM bookmarks WHERE post_id=$1 AND user_id=$2`, [post, user.id]);
    }
    return { ok: true };
  }

  @Get('comments/:id/media')
  async commentMedia(@Req() request: Request, @Param('id') id: string, @Res({ passthrough: true }) response: Response) {
    const user = await requireUser(request);
    const media = (await db.query<{ post_id: number; media: Buffer; media_type: string }>(
      'SELECT post_id,media,media_type FROM comments WHERE id=$1 AND media IS NOT NULL', [read(positiveId,id)]
    )).rows[0];
    if (!media || !(await postAccess(user.id,media.post_id))) throw new NotFoundException('This comment media is unavailable.');
    response.setHeader('X-Content-Type-Options','nosniff');
    response.setHeader('Cache-Control','private, max-age=300');
    return new StreamableFile(media.media,{ type: media.media_type, disposition: 'inline' });
  }

  @Get('moderation')
  async moderation(@Req() request: Request) {
    await platformStaff(request);
    return loadModeration();
  }

  @Post('moderation/posts/:id')
  async moderationAction(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const user = await platformStaff(request);
    const { action } = read(z.object({ action: z.enum(['dismiss', 'hide', 'restore']) }), body);
    await reviewPost(read(positiveId, id), user.id, action);
    return { ok: true };
  }

  @Post('connections/:id')
  async connect(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const user = await requireUser(request);
    const recipient = read(personId, id);
    if (recipient === user.id) throw new BadRequestException();
    const { action, note } = read(z.object({ action: z.enum(['request','accept','remove','ignore','withdraw']), note: optionalText(300) }), body);
    if (action === 'request') {
      const result = await db.query(`WITH changed AS (
        INSERT INTO connections(sender,recipient,invitation_note)
        SELECT $1,u.id,$4 FROM "user" u WHERE u.id=$2 AND ${eligibleMember('u')} AND NOT EXISTS (
          SELECT 1 FROM group_members mine JOIN group_members theirs ON theirs.group_id=mine.group_id AND theirs.user_id=u.id
          LEFT JOIN group_member_preferences preference ON preference.group_id=theirs.group_id AND preference.user_id=theirs.user_id
          WHERE mine.user_id=$1 AND mine.membership='active' AND theirs.membership='active'
            AND NOT COALESCE(preference.allow_member_connections,true)
        )
        ON CONFLICT (LEAST(sender,recipient),GREATEST(sender,recipient)) DO UPDATE
          SET sender=EXCLUDED.sender,recipient=EXCLUDED.recipient,requested_at=now(),invitation_note=EXCLUDED.invitation_note,ignored_at=NULL
          WHERE NOT connections.accepted AND connections.ignored_at IS NOT NULL AND connections.recipient=EXCLUDED.sender
        RETURNING recipient
      ) INSERT INTO notifications(user_id,message,category,network_section)
        SELECT recipient,$3,'Network','received' FROM changed`,
      [user.id,recipient,`${user.name} sent you a connection request.`,note]);
      if (result.rowCount) notifyMember(recipient);
    } else if (action === 'accept') {
      const result = await db.query(`WITH changed AS (
        UPDATE connections c SET accepted=true,accepted_at=now(),ignored_at=NULL
        FROM "user" u WHERE sender=$2 AND recipient=$1 AND NOT accepted AND ignored_at IS NULL
        AND u.id=c.sender AND ${eligibleMember('u')} RETURNING c.sender
      ) INSERT INTO notifications(user_id,message,category,network_section)
        SELECT sender,$3,'Network','connections' FROM changed`,
      [user.id,recipient,`${user.name} accepted your connection request.`]);
      if (result.rowCount) notifyMember(recipient);
    } else if (action === 'ignore') {
      await db.query('UPDATE connections SET ignored_at=now() WHERE sender=$2 AND recipient=$1 AND NOT accepted AND ignored_at IS NULL', [user.id,recipient]);
    } else if (action === 'withdraw') {
      const changed = await db.query('DELETE FROM connections WHERE sender=$1 AND recipient=$2 AND NOT accepted', [user.id,recipient]);
      if (changed.rowCount) notifyMember(recipient);
    } else {
      const changed = await db.query(`DELETE FROM connections c WHERE ${paired('$1','$2')}`, [user.id,recipient]);
      if (changed.rowCount) notifyMember(recipient);
    }
    return { ok: true };
  }

  @Post('members/:id/follow')
  async followMember(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const user = await requireUser(request);
    const member = read(personId,id);
    if (member === user.id) throw new BadRequestException('You already see your own posts.');
    const { active } = read(z.object({ active: z.boolean() }),body);
    if (!(await db.query('SELECT 1 FROM "user" WHERE id=$1', [member])).rowCount) throw new NotFoundException('This member is unavailable.');
    if (active) {
      const followed = await db.query(`INSERT INTO member_followers(follower_id,followed_id) VALUES($1,$2)
        ON CONFLICT DO NOTHING RETURNING followed_id`, [user.id,member]);
      if (followed.rowCount) {
        await db.query("INSERT INTO notifications(user_id,message,category) VALUES($1,$2,'Network')", [member,`${user.name} followed you.`]);
        notifyMember(member);
      }
    } else await db.query('DELETE FROM member_followers WHERE follower_id=$1 AND followed_id=$2', [user.id,member]);
    notifyMember(user.id);
    return { ok: true, following: active };
  }

  @Post('projects')
  @UseGuards(MemberUploadGuard)
  @UseInterceptors(FileInterceptor('image', { limits: { fileSize: coverMaxBytes + 1, files: 1, fields: 5, parts: 7 } }))
  async project(@Req() request: Request, @Body() body: unknown, @UploadedFile() file?: CoverUpload) {
    const user = await requireUser(request);
    const fields = read(z.object({ title: text(100), contribution: text(2000), url: optionalUrl,
      verifierId: optionalText(128), isPublic: z.union([z.boolean(), z.enum(['true','false']).transform((value) => value === 'true')]) }), body);
    const cover = validateCover(file);
    if (fields.verifierId === user.id) throw new BadRequestException('Choose someone else to verify your contribution.');
    if (fields.verifierId && !(await db.query(
      'SELECT 1 FROM connections WHERE accepted AND ((sender=$1 AND recipient=$2) OR (sender=$2 AND recipient=$1))',
      [user.id, fields.verifierId]
    )).rowCount) throw new BadRequestException('Choose one of your connections.');
    await db.query(
      `WITH created AS (
        INSERT INTO projects(owner_id,title,contribution,url,verifier_id,is_public,cover,cover_type)
        VALUES ($1,$2,$3,$4,$5,$6,$8,$9) RETURNING verifier_id
      ) INSERT INTO notifications(user_id,message,category) SELECT verifier_id,$7,'Profile' FROM created WHERE verifier_id IS NOT NULL`,
      [user.id, fields.title, fields.contribution, fields.url || null, fields.verifierId || null,
        fields.isPublic, `${user.name} asked you to verify a project contribution.`,cover?.content ?? null,cover?.mime ?? null]
    );
    return { ok: true };
  }

  @Get('projects/:id/cover')
  async projectCover(@Req() request: Request, @Param('id') id: string, @Res({ passthrough: true }) response: Response) {
    const user = await requireUser(request);
    const { rows: [cover] } = await db.query<{ content: Buffer; mime: string }>(`SELECT pr.cover AS content,pr.cover_type AS mime
      FROM projects pr JOIN "user" u ON u.id=pr.owner_id WHERE pr.id=$1 AND pr.cover IS NOT NULL
      AND (pr.owner_id=$2 OR (pr.is_public AND ${eligibleMember('u')}))`, [read(positiveId,id),user.id]);
    if (!cover) throw new NotFoundException('This project cover is unavailable.');
    response.setHeader('X-Content-Type-Options','nosniff');
    response.setHeader('Cache-Control','private, no-store');
    return new StreamableFile(cover.content,{ type: cover.mime });
  }

  @Patch('projects/:id/cover')
  @UseGuards(MemberUploadGuard)
  @UseInterceptors(FileInterceptor('image', { limits: { fileSize: coverMaxBytes + 1, files: 1, fields: 0, parts: 2 } }))
  async changeProjectCover(@Req() request: Request, @Param('id') id: string, @UploadedFile() file?: CoverUpload) {
    const user = await requireUser(request);
    const cover = validateCover(file);
    if (!cover) throw new BadRequestException('Choose a cover image.');
    await this.updateProjectCover(user.id,read(positiveId,id),cover.content,cover.mime);
    return { ok: true };
  }

  @Delete('projects/:id/cover')
  async removeProjectCover(@Req() request: Request, @Param('id') id: string) {
    await this.updateProjectCover((await requireUser(request)).id,read(positiveId,id),null,null);
    return { ok: true };
  }

  private async updateProjectCover(owner: string, id: number, cover: Buffer | null, mime: string | null) {
    const result = await db.query('UPDATE projects SET cover=$3,cover_type=$4 WHERE id=$1 AND owner_id=$2',[id,owner,cover,mime]);
    if (!result.rowCount) throw new NotFoundException('This project is unavailable.');
  }

  @Post('projects/:id/verify')
  async verify(@Req() request: Request, @Param('id') id: string) {
    const user = await requireUser(request);
    const result = await db.query(
      `WITH changed AS (
        UPDATE projects SET verified_at=now() WHERE id=$1 AND verifier_id=$2 AND verified_at IS NULL RETURNING owner_id,title
      ) INSERT INTO notifications(user_id,message,category) SELECT owner_id,$3 || title || '.','Profile' FROM changed`,
      [read(positiveId, id), user.id, `${user.name} confirmed your contribution to `]
    );
    if (!result.rowCount) throw new NotFoundException('This verification request is unavailable.');
    return { ok: true };
  }

  @Post('jobs')
  async job(@Req() request: Request, @Body() body: unknown) {
    const user = await requireUser(request);
    const fields = read(jobListingInput.refine((item) => Boolean(item.companyId || item.company), 'Enter a company name.'), body);
    const result = await db.query<{ id: number; publicationStatus: string; recipients: string[] }>(
      `WITH employer AS (
        SELECT c.id,c.name,${verifiedCompany} AS verified FROM professional_companies c
        WHERE c.id=$10 AND ${companyCapability('$10','$1','hiring')}
      ), published AS (
        INSERT INTO jobs(owner_id,title,company,location,work_mode,employment_type,salary,description,response_date,company_id,
          required_skills,publicly_listed,screening_questions,apply_url,experience_level,salary_min,salary_currency,application_deadline,interview_stages,
          publication_status,publication_note,review_requested_at)
        SELECT $1,$2,COALESCE(employer.name,$3),$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,
          CASE WHEN employer.verified IS TRUE THEN 'published' ELSE 'pending' END,
          CASE WHEN employer.verified IS NOT TRUE THEN 'A staff member will review this listing before it goes live.' END,
          CASE WHEN employer.verified IS NOT TRUE THEN now() END
        FROM (VALUES (1)) AS job_row(value) LEFT JOIN employer ON true
        WHERE $10 IS NULL OR employer.id IS NOT NULL RETURNING *
      ), notices AS (
        INSERT INTO notifications(user_id,message,category,job_id) ${matchingJobAlerts} RETURNING user_id
      ) SELECT id,publication_status AS "publicationStatus",ARRAY(SELECT DISTINCT user_id FROM notices) AS recipients FROM published`,
      [user.id,fields.title,fields.company,fields.location,fields.workMode,fields.employmentType,fields.salary,
        fields.description,fields.responseDate,fields.companyId ?? null,fields.requiredSkills,fields.publiclyListed,
        fields.screeningQuestions,fields.applyUrl || null,fields.experienceLevel || null,fields.salaryMin,fields.salaryCurrency || null,
        fields.applicationDeadline || null,fields.interviewStages ?? []]
    );
    if (!result.rowCount) throw new ForbiddenException('Company hiring access is required to post this job.');
    result.rows[0].recipients.forEach(notifyMember);
    return { ok: true, id: result.rows[0].id, publicationStatus: result.rows[0].publicationStatus };
  }

  @Get('jobs/:id')
  async jobDetails(@Req() request: Request, @Param('id') id: string) {
    const user = await requireUser(request);
    const jobId = read(positiveId, id);
    const job = (await db.query(
      `SELECT ${jobFields}, (c.logo IS NOT NULL) AS "hasLogo",
        EXISTS(SELECT 1 FROM applications a WHERE a.job_id=j.id AND a.user_id=$1) AS applied
        FROM jobs j LEFT JOIN professional_companies c ON c.id=j.company_id WHERE j.id=$2 AND (${publishedJob} OR ${jobVisibility})`, [user.id, jobId]
    )).rows[0];
    if (!job) throw new NotFoundException('This job is unavailable.');
    const [suggestions, teamProjects, companyResponse] = job.hiddenByModeration ? [[], [], null] : await Promise.all([
      similarJobs(jobId,false), companyJobProjects(jobId), job.companyId ? companyResponseHistory(job.companyId) : null
    ]);
    return { ...job, similarJobs: suggestions, teamProjects, companyResponse };
  }

  @Patch('jobs/:id/skills')
  async jobSkills(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const user = await requireUser(request);
    const { requiredSkills } = read(z.object({ requiredSkills: listedSkills }), body);
    const { rowCount } = await db.query(`UPDATE jobs j SET required_skills=$3,listing_updated_at=now() WHERE j.id=$2 AND ${managesJob('$1')}`,
      [user.id, read(positiveId, id), requiredSkills]);
    if (!rowCount) throw new NotFoundException('This job is unavailable for editing.');
    return { ok: true };
  }

  @Patch('jobs/:id/visibility')
  async jobVisibility(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const user = await requireUser(request);
    const { publiclyListed } = read(z.object({ publiclyListed: z.boolean() }), body);
    const { rowCount } = await db.query(`UPDATE jobs j SET publicly_listed=$3,listing_updated_at=now() WHERE j.id=$2 AND ${managesJob('$1')}`,
      [user.id, read(positiveId, id), publiclyListed]);
    if (!rowCount) throw new NotFoundException('This job is unavailable for editing.');
    return { ok: true };
  }

  @Post('jobs/:id/save')
  async saveJob(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const user = await requireUser(request);
    const { active } = read(z.object({ active: z.boolean() }), body);
    await db.query(active
      ? `INSERT INTO saved_jobs(job_id,user_id) SELECT id,$2 FROM jobs j WHERE id=$1 AND ${openJob} ON CONFLICT DO NOTHING`
      : 'DELETE FROM saved_jobs WHERE job_id=$1 AND user_id=$2', [read(positiveId,id),user.id]);
    return { ok: true };
  }

  @Post('jobs/:id/company-visit')
  async companyJobVisit(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const user = await requireUser(request);
    await recordCompanyJobVisit(user.id,read(positiveId,id),read(companyJobSource,body));
    return { ok: true };
  }

  @Post('jobs/:id/apply')
  @UseGuards(MemberUploadGuard)
  @UseInterceptors(FileInterceptor('resume', {
    limits: { fileSize: resumeMaxBytes + 1, fieldSize: 32768, fields: 4, parts: 7, files: 1 }
  }))
  async apply(@Req() request: Request, @Param('id') id: string, @Body() body: unknown,
    @Query('companySource') source?: unknown, @Query('companyItem') itemId?: unknown, @UploadedFile() file?: ResumeUpload) {
    const user = await requireUser(request);
    const jobId = read(positiveId,id);
    const attribution = companyJobSource.safeParse({ source, itemId });
    const fields = read(z.object({
      note: optionalText(2000), projectId: z.preprocess((id) => id === '' ? undefined : id, positiveId.nullish()),
      resumeUrl: optionalUrl, screeningAnswers: z.unknown().optional()
    }), body ?? {});
    if (file && fields.resumeUrl) throw new BadRequestException('Choose a PDF or a résumé link.');
    const resume = file ? validateResume(file) : null;
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const job = (await client.query(
        `SELECT j.owner_id,j.company_id,(${openJob}) AS open,j.title,j.screening_questions,j.apply_url,${managesJob('$2')} AS "canManage"
         FROM jobs j WHERE j.id=$1 FOR UPDATE`, [jobId, user.id]
      )).rows[0];
      if (!job?.open) throw new NotFoundException('Applications for this job are closed.');
      if (job.canManage) throw new BadRequestException('You manage this job listing.');
      if (job.apply_url) throw new BadRequestException('Apply on the employer’s website.');
      const answers = applicationAnswers(fields.screeningAnswers,job.screening_questions);
      if (fields.projectId && !(await client.query('SELECT 1 FROM projects WHERE id=$1 AND owner_id=$2', [fields.projectId,user.id])).rowCount) {
        throw new BadRequestException('Choose a project from your profile.');
      }
      if (attribution.success) await recordCompanyJobVisit(user.id,jobId,attribution.data,client);
      const inserted = await client.query(`INSERT INTO applications(job_id,user_id,project_id,note,resume_url,screening_answers,company_job_source,company_job_source_item)
        SELECT $1,$2,$3,$4,$5,$6,touch.source,touch.item_id FROM (VALUES(1)) AS application(row)
        LEFT JOIN LATERAL (SELECT source,item_id FROM analytics_company_job_visits
          WHERE job_id=$1 AND viewer_id=$2 AND visited_at>=clock_timestamp()-interval '7 days'
          ORDER BY visited_at DESC,source,item_id LIMIT 1) touch ON true ON CONFLICT DO NOTHING RETURNING id`,
        [jobId,user.id,fields.projectId ?? null,fields.note,fields.resumeUrl || null,JSON.stringify(answers)]
      );
      if (!inserted.rowCount) throw new ConflictException('You already applied for this job.');
      if (resume) await client.query('INSERT INTO application_resumes(application_id,filename,content) VALUES($1,$2,$3)',
        [inserted.rows[0].id, resume.filename, resume.content]);
      await client.query("INSERT INTO application_events(application_id,status) VALUES ($1,'Submitted')", [inserted.rows[0].id]);
      if (job.company_id) await client.query(`INSERT INTO notifications(user_id,message,category)
        SELECT m.user_id,$2,'Jobs' FROM company_members m WHERE m.company_id=$1 AND ${companyCapability('$1','m.user_id','hiring')}`,
      [job.company_id,`${user.name} applied for ${job.title}.`]);
      else await client.query("INSERT INTO notifications(user_id,message,category) VALUES($1,$2,'Jobs')",
        [job.owner_id,`${user.name} applied for ${job.title}.`]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    return { ok: true };
  }

  @Get('applications/:id/resume')
  async downloadResume(@Req() request: Request, @Param('id') id: string, @Res({ passthrough: true }) response: Response) {
    const user = await requireUser(request);
    const result = await db.query<{ filename: string; content: Buffer }>(
      `SELECT r.filename,r.content FROM application_resumes r JOIN applications a ON a.id=r.application_id
       JOIN jobs j ON j.id=a.job_id WHERE r.application_id=$1 AND (a.user_id=$2 OR ${managesJob('$2')})`,
      [read(positiveId, id), user.id]
    );
    const file = result.rows[0];
    if (!file) throw new NotFoundException('This résumé is unavailable.');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(file.content, { type: 'application/pdf', disposition: resumeDisposition(file.filename) });
  }

  @Post('jobs/:id/close')
  async closeJob(@Req() request: Request, @Param('id') id: string) {
    const user = await requireUser(request);
    const result = await db.query(
      `WITH closed AS (UPDATE jobs j SET closed=true,listing_updated_at=now() WHERE j.id=$1 AND ${managesJob('$2')} AND NOT j.closed RETURNING id,title),
         events AS (INSERT INTO application_events(application_id,status)
           SELECT a.id,'Role closed' FROM applications a JOIN closed j ON j.id=a.job_id),
         notices AS (INSERT INTO notifications(user_id,message,category)
           SELECT a.user_id,j.title || ' is now closed.','Jobs' FROM applications a JOIN closed j ON j.id=a.job_id)
       SELECT id FROM closed`, [read(positiveId,id),user.id]
    );
    if (!result.rowCount) throw new NotFoundException();
    return { ok: true };
  }

  @Patch('applications/:id')
  async applicationStatus(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    const user = await requireUser(request);
    const { status } = read(z.object({ status: applicationStages }), body);
    await moveApplication(user.id,read(positiveId,id),status);
    return { ok: true };
  }

  @Post('notifications/read')
  async markRead(@Req() request: Request) {
    const user = await requireUser(request);
    await db.query('UPDATE notifications SET seen=true WHERE user_id=$1 AND NOT seen', [user.id]);
    return { ok: true };
  }
}
