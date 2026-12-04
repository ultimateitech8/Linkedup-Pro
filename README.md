# Linkedup Pro

A professional network with project contribution verification and employer-updated application timelines. This first build includes a responsive feed, profiles, connections, live private messaging, jobs, hiring, and saved items. Demo accounts are available in development only.

## Local development

Use Node.js 22 or newer and PostgreSQL 17. With Docker, start a development database:

```sh
docker run --rm --name linkedup-dev-db -e POSTGRES_USER=linkedup -e POSTGRES_PASSWORD=linkedup -e POSTGRES_DB=linkedup -p 127.0.0.1:55433:5432 -v linkedup-dev-db:/var/lib/postgresql/data postgres:17-alpine
```

In a second terminal, install and start the app:

```sh
npm ci
DATABASE_URL=postgres://linkedup:linkedup@127.0.0.1:55433/linkedup npm run dev
```

With an existing PostgreSQL installation, create a database for the app and use its connection string as `DATABASE_URL`.

Open [http://localhost:3000](http://localhost:3000) to browse the public homepage. Choose **Sign in → Open demo workspace** to continue as Alex Morgan. Use **Demo workspace** in the sidebar, or **Settings** on mobile, to switch to Maya for project verification or Jordan to manage Forma's job and download a candidate’s résumé. To try registration, sign out and choose **Join now**.

Open the [staff sign-in page](http://localhost:3000/admin/login) to access the administration workspace. In local demo mode, select **Open demo admin account** to sign in as **Linkedup Pro Admin**, or use `admin@example.test` with `local-admin-linkup-2026`. Staff accounts outside the local demo sign in with a verified authenticator or recovery code. On the first visit, follow **Open account settings → Set up two-step verification**, then return to **Administration** and sign in with verification.

**Overview** shows live counts, work requiring attention, and recent admin activity. **Operations queue** opens reports and campaign approvals. Use **Company verification** for ownership claims and duplicate reviews, **Posts and messages** for moderation, and **Plans and subscriptions** for billing status and recent subscription events. **Announcements** supports drafts, publishing to the member feed, and archiving. The search bar returns records from sections available to your staff role.

Platform owners can create an invitation for an existing verified account in **Management team**. Copy the link and share it with the invited member. The link expires after seven days, and the member accepts it with their own account. Operations, moderation, and finance roles restrict access to their management sections. Invitations, role changes, and announcement actions are recorded in **Audit log**.

Visitors can search the public Jobs and Companies directories and share detail links. In a job’s details, a hiring manager can enable **List this job on the public Jobs page**. Company admins can enable **Publish this company page to visitors** in the company editor. Existing listings and Pages require opt-in. Members can publish a shareable profile and select its sections in **Settings → Public profile**.

In **My profile**, choose **Add profile section** for work and education, credentials, volunteering, awards, languages, career breaks, featured links, and translations. **Profile details and photos** lets you manage your photo, banner, contact details, career status, and public address. Accepted connections can endorse listed skills and submit recommendations for your approval. Use **Settings → Public profile** to decide which sections guests can see.

The **Home feed** composer supports text, photos, a photo carousel, a PDF, YouTube, polls, job listings, celebrations, links, and mentions. Attachments accept up to 5 MB per file. Mentions notify members who can read the post. Choose **Connections only** to limit the audience. **Scheduled posts** lets you reschedule or cancel before publication. The API checks for due posts every 10 seconds and publishes any overdue posts after a restart. Search the feed by keyword or hashtag, and use the post menu to edit your own posts or copy a link.

Open **Messages** to find direct chats, group chats, message requests, and archived conversations. You can search messages, attach images, GIFs, PDFs, and audio up to 5 MB, record a voice note with microphone access, and react, forward, edit, or delete messages. Conversation members can see typing indicators and read receipts. Muting silences in-app message notifications for that conversation. Eligible Premium plans include a monthly InMail allowance. The recipient can accept or decline the first message before the sender can follow up. Moderators can review reported messages under **Administration → Posts and messages → Message reports**.

Open **Jobs → Explore** to search listings or create a matching job alert. To follow new roles at a particular company, open one of its listings and choose **Alert me about company jobs**. An alert creates one in-app notification per matching job. In **Manage jobs**, edit listings, add up to six screening questions, update the applicant pipeline, write team-only notes, message applicants, and export applicant data as CSV. Listings can collect applications directly or link to the employer’s application site. **Find candidates** and **Talent pool** use profiles that opted in under **Settings → Recruiter discovery**. With OpenAI configured, a hiring manager can turn a search brief into editable keyword, skill, and location filters. Company listings can be promoted in the feed through **Promote listing**, which uses the impression budget in Campaigns.

Open **Settings → Connected apps** to issue and revoke tokens for external tools. CRM tokens read saved leads and accounts for the member who issued them. ATS tokens belong to a company Page and can read application summaries and update application stages while their issuer still manages the Page. Tokens are displayed once, stored as hashes, and expire on the selected date.

Use the bearer token in the `Authorization` header. The API endpoints below return `items` and a `next` cursor. A null cursor means you reached the end.

| Endpoint | Access |
| --- | --- |
| `GET /api/integrations/v1/crm/leads?offset=0` | Saved leads and their pipeline stages |
| `GET /api/integrations/v1/crm/accounts?offset=0` | Saved company accounts |
| `GET /api/integrations/v1/ats/applications?after=0` | Company application summaries. Use `job` to filter by job ID. |
| `PATCH /api/integrations/v1/ats/applications/:id` | Send `{"status":"Interview","version":123}` with the version from the application. A `409` means the application changed. Fetch its latest version before retrying. |

Use **Companies → Manage → Company verification** to generate a DNS TXT challenge for the listed website. Add the record at the domain’s DNS provider, then select **Verify DNS record**. Verified domains are displayed on company pages. Updating the website clears verification.

Use **Settings → Account data** to download your account, profile, authored content, activity, and file metadata in JSON. Download files from their original pages. Account deletion requires your current password and, when SMTP is configured, confirmation by email. Company owners can transfer ownership in the company’s **People** tab before deletion. Members with personal subscriptions or open Premium checkouts settle them in **Premium** first.

Run `npm run typecheck` or `npm run build` from the project root. Set `DEMO_MODE=false` when using development mode without demo accounts.

The browser connects directly to the local API on port 4000 for WebSockets. If you change that port, set `NEXT_PUBLIC_REALTIME_URL` for the web app and `API_INTERNAL_URL` for its HTTP API proxy. The VPS setup handles both through Caddy.

In **Groups**, Alex belongs to Product Design Exchange and has an invitation to the private Research Roundtable. Switch to Maya to try membership approvals, inviting a connection, and hiding or restoring a discussion.

In **Events**, Alex is invited to Maya’s Portfolio review clinic. Jordan hosts Product teams meetup. Organizers provide HTTPS meeting or livestream links, and registered attendees can use them shortly before the start or when the host marks the session live. The API checks for upcoming registrations every 30 seconds and sends an in-app reminder during the hour before the event.

Open **Articles** from the sidebar or **More** on mobile. Maya publishes *Inside the Design Review*, and Alex is subscribed. Publish an edition as Maya and use Alex’s notification to open it. Covers accept JPEG, PNG, and WebP uploads up to 5 MB. Inline media supports HTTPS images and YouTube videos. The publishing frequency describes the newsletter’s cadence, and each edition is sent to in-app notifications when it is published.

Open **Companies** from the sidebar or **More** on mobile. Jordan owns Forma, where Alex can follow updates and open the design listing. Company Page admins can post jobs and review applications together. Jobs created through the standalone form stay with their original poster.

Open **Learning** from the sidebar or **More** on mobile. The homepage shows the most recent unfinished lesson or assessment, the next course in a followed path, and course recommendations. The three Foundations paths include six original narrated videos, English captions and transcripts, practice exercises, assessments, and three capstone worksheets. When a course includes an assessment, passing it after the lessons issues the certificate. Quiz-only courses award a certificate after the final lesson. Learners choose whether to display a certificate on their profile or publish a verification link.

Switch to Maya for **Instructor Studio**. Platform administrators can grant or revoke instructor access in **Administration → Members**. Grants require a verified email and an active account. Changes take effect for the member's existing session on the next request and appear in the audit log. Instructors can publish course versions, build assessment banks, review lesson and assessment performance, and leave feedback on each capstone criterion. Instructors can link a rubric criterion to a course skill. After approval, Jobs compares those reviewed skills with the listing requirements, and learners can showcase the case study or enable a public link. Review feedback and revision history are visible to the learner and course instructor. Company owners and admins can assign paths under **Learning → Training**.

Open **Services** from the sidebar or **More** on mobile. As Alex, request a proposal for Maya’s **Design system audit**. Switch to Maya to open the incoming request, chat with Alex, and send a quote with a scope and delivery date. After Alex accepts the proposal, Maya can mark the work as delivered. Alex can then confirm completion and leave a review. Providers can hide listings or pause new requests. Existing requests stay available to both participants.

Open **Sales** from the sidebar or **More** on mobile. As Alex, save Maya as a lead and Forma as an account. Edit the lead in **Pipeline** to set a stage, private notes, and a follow-up time. In **Saved accounts**, turn on alerts for new jobs at Forma. The API checks for sales alerts every 30 seconds. **Lists** lets you group saved leads and companies, and download a list or the whole workspace as CSV.

Open **Campaigns** as Jordan to create a Forma campaign, or choose **Promote update** in the menu on a company post. Campaigns can run immediately or on a schedule. The impression budget is the maximum number of feed deliveries, and each member can receive a campaign once per UTC day. Use Alex to see a matching campaign on Home and try its call to action. For lead campaigns, contact information is shared with company admins only after the member submits the consent form. Reports include impressions, reach, CTA clicks, and submitted leads.

Open **Analytics** from the sidebar or **More** on mobile. All members can use the 7- and 30-day ranges. Eligible plans add 90-day reports. Visit Maya’s profile or open an article as Alex, then switch to Maya to see the activity. Profile views, search appearances, and post, article, and company-page activity count once per member and item per UTC day. These dated counters start with the analytics migration. Existing hiring and campaign records are included by their original dates. Company and hiring reports follow current management permissions.

Open **AI Assistant** from the sidebar or **More** on mobile. The **Job fit** tab compares your profile skills with the employer’s listed requirements directly in Linkedup Pro. As Alex, try Forma’s Senior Product Designer listing. Job managers can add or edit a listing’s required skills. With OpenAI configured, the assistant can also draft or proofread text, write hiring descriptions, provide career and job-preparation guidance, and search actual open listings from a plain-language request.

Enable generation with a server-side `OPENAI_API_KEY` in `.env` and restart the API. `OPENAI_MODEL` defaults to `gpt-5.4-mini`. `AI_FREE_DAILY_LIMIT` defaults to 3 requests per member per UTC day. Plans with expanded AI access use `AI_DAILY_LIMIT`, which defaults to 12 and caps all plans. A generation request sends the text shown in the AI tool to OpenAI. Job-preparation requests send the selected listing and the member’s profile skills. The application stores daily usage counts in PostgreSQL. AI suggestions enter a composer when a member applies them, and existing save, publish, or send actions handle the resulting text.

[OpenAI API setup](https://developers.openai.com/api/docs/quickstart) and [provider data controls](https://developers.openai.com/api/docs/guides/your-data) describe the provider account setup and handling of API requests.

Open **Daily Games** from the sidebar or **More** on mobile. **Handoff Order** uses clues to arrange six tasks. **Portfolio Mix** asks you to select one proposal per team and match two totals. Both puzzles reset at midnight UTC. Each round allows five attempts. A first-try solve earns 1,000 points, and each extra attempt costs 150. **Stats** shows streaks and recent scores. Enable **Show my scores to connections** to join their daily leaderboards. Finished results can be copied with a play link or opened in the feed composer for sharing.

To try verification and password recovery locally, set the SMTP variables from `.env.example` and start the app with `DEMO_MODE=false`. A local development mail catcher can use port 1025. With no SMTP configured, the local demo still supports sign-in and registration.

## VPS configuration

Copy `.env.example` to `.env` and set the site domain and HTTPS `APP_URL`. Generate `BETTER_AUTH_SECRET` and `POSTGRES_PASSWORD` separately with `openssl rand -hex 32`. Point the domain's DNS records at the VPS and open TCP ports 80 and 443.

- Set `SMTP_HOST`, `SMTP_PORT`, and `MAIL_FROM` for verification and password recovery. Use your provider's SMTP credentials if required. Production requires TLS, using implicit TLS on port 465 and STARTTLS on other ports.
- Set `BETA_INVITE_EMAILS` to the comma-separated list of allowed registration addresses. The app verifies control of the invited address before granting access.
- Set `MODERATOR_EMAILS` to the verified accounts that can review reports. Include them in the invitation list when they need to register.
- Set `PLATFORM_ADMIN_EMAILS` for verified platform owners. Owners can invite staff and assign operational roles in **Management team**. Include owner addresses in `BETA_INVITE_EMAILS` when invite-only registration is on. Staff open `/admin/login` and use their Linkedup Pro password and authenticator or recovery code.
- Set `AD_REVIEW_REQUIRED=true` to send new campaign submissions to **Administration → Review queue** before they are delivered. Approved campaigns that require a payment start delivery after Stripe confirms it.
- Manage instructor access in **Administration → Members**. The existing `LEARNING_INSTRUCTOR_EMAILS` setting supplies legacy access until an administrator sets the member's access explicitly.
- To install the three Foundations paths on a VPS, set `LEARNING_LAUNCH_INSTRUCTOR_EMAIL` to a verified account with instructor access and restart the API. The courses are published under that instructor once. The narrated lesson files are served by the web container.
- Set `LEARNING_STREAM_ACCOUNT_ID`, `LEARNING_STREAM_CUSTOMER_CODE`, and `LEARNING_STREAM_API_TOKEN` to enable protected video. Use a Stream API token scoped to the account, and enable **Require signed URLs** on each protected video before publishing. Upload captions in the video provider when available. [Cloudflare Stream signed playback](https://developers.cloudflare.com/stream/viewing-videos/securing-your-stream/)
- Set `OPENAI_API_KEY` to enable AI generation. Compose passes the key to the API container. Job-fit comparisons work with the key blank.

```sh
docker compose up --build -d
```

Caddy routes all browser traffic. PostgreSQL uses a private Compose volume. The API initializes tables at startup. Keep database backups off the VPS and test restoring them before accepting real member data. The production stack requires its own database and secret and starts with demo accounts disabled.

Applicants can upload a PDF up to 5 MB or provide a résumé link. Uploaded files are stored in PostgreSQL, included in database backups, and downloadable by the applicant and listing managers. Moderators can dismiss reports, hide posts, and restore hidden posts from review history.

After changing the invitation or moderator lists, run `docker compose up -d api` to apply the new environment. The invitation list applies to new registrations. The moderator list controls access to the moderation dashboard.

Google and Apple sign-in are optional for existing accounts. Register the callback URLs `<APP_URL>/api/auth/callback/google` and `<APP_URL>/api/auth/callback/apple` with the corresponding provider. Set both client credentials for each enabled provider. Apple requires HTTPS. Members first link the same email address in **Settings → Sign-in and devices**. Staff and accounts using the Linkedup Pro authenticator sign in with their Linkedup Pro password. [Better Auth Google setup](https://better-auth.com/docs/authentication/google) · [Better Auth Apple setup](https://better-auth.com/docs/authentication/apple)

### Advertising payments

Set `STRIPE_AD_PACK_PRICE_ID` to an active one-time Stripe Price in the same environment as `STRIPE_SECRET_KEY`. Each unit covers 1,000 impressions. Checkout rounds up to the next whole pack. A signed webhook confirms payment before delivery. Register `checkout.session.completed`, `checkout.session.expired`, and `charge.refunded` on the existing `/api/billing/webhook` endpoint. Refunded payments stop delivery. Use your Stripe Dashboard to manage refunds. [Stripe Checkout payment fulfillment](https://docs.stripe.com/checkout/fulfillment)

### Premium subscriptions

Open **Premium** from the sidebar or **More** on mobile. **Settings → Billing history** opens recent invoices. Members can have one recurring personal plan. Each Page owner can manage a separate Premium Company Page subscription. Stripe hosts checkout and the customer portal. Linkedup Pro records subscription changes after verifying them with Stripe.

1. Start with a Stripe sandbox. Create fixed monthly or annual recurring Prices and set `STRIPE_SECRET_KEY`. The supported keys in `STRIPE_PRICE_IDS` use a plan ID followed by `.month` or `.year`. Plan IDs are `career`, `business`, `all-in-one`, `sales`, `recruiter-lite`, `recruiter`, `learning`, and `company-page`. A configuration can include just the prices you want to offer. The following example uses placeholder IDs.

   ```dotenv
   STRIPE_PRICE_IDS='{"career.month":"price_yourMonthlyId","career.year":"price_yourAnnualId","company-page.month":"price_yourCompanyId"}'
   ```

2. Register a Stripe webhook for **`https://<your-domain>/api/billing/webhook`** and set `STRIPE_WEBHOOK_SECRET` to that endpoint’s signing secret. Choose snapshot events `checkout.session.completed`, `checkout.session.expired`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `customer.subscription.paused`, and `customer.subscription.resumed`. For local sandbox testing, forward those events to `http://localhost:4000/api/billing/webhook` with Stripe CLI and use its signing secret.
3. In Stripe, enable invoice history, payment method updates, and subscription cancellation in the customer portal. If using the shared default portal, leave product switching disabled. To offer plan changes, set separate `STRIPE_PORTAL_CONFIGURATION` and `STRIPE_COMPANY_PORTAL_CONFIGURATION` IDs and configure each portal with Prices for its own account type. Set these variables only for custom configurations.
4. Run `docker compose up -d api` after changing environment variables. Verify a sandbox checkout, renewal or cancellation, and invoice access before enabling live billing.

[Stripe Checkout subscriptions](https://docs.stripe.com/payments/checkout/build-subscriptions), [webhook setup](https://docs.stripe.com/webhooks), and [customer portal configuration](https://docs.stripe.com/customer-management/integrate-customer-portal).

Use **Premium → Compare** to see exactly what each plan unlocks. Profiles, posts, networking, applications, messaging with connections, company pages, free courses, basic sales search, and 7- and 30-day reports are included on Free. Instructors can mark a course as Premium in its draft. Learners retain their progress and earned certificates if course access pauses.

Paid access follows verified active or trialing subscriptions through the current period or scheduled cancellation date. Production grants paid access from live subscriptions. Development can use Stripe test subscriptions. A Premium Company Page extends reporting for that Page, its jobs, and its campaigns for members who already manage it.

## Demo imagery

The featured project artwork was created with the built-in image generation tool and is saved in `apps/web/public/images/project-feature.jpg`. The demo portraits and workspace photo are stock photos from Unsplash, used to illustrate fictional accounts and posts.

<details>
<summary>Project artwork prompt</summary>

> Landscape editorial 3D image for the background of a compact professional networking dashboard card. Deep midnight-purple studio, with the LEFT 56 percent clean flat midnight violet (approximately #241746) negative space for large white website overlay. On the RIGHT, a single elegant three-dimensional sculpture of three rising translucent lavender rectangular slabs and a solid pastel-lilac arch, carefully stacked like a minimal set of collectible design objects, photographed in a highly polished product studio. They represent layers of a portfolio without literal screens. Crisp bevels, delicate violet refractions, surfaces of satin acrylic and polished glass, grazing lavender highlights, faint purple shadows. Sculptural, architectural, premium, contemporary. Rightmost objects close to edge, upper and lower objects remain legible in a wide center crop. Camera at slightly above eye level, lighting concentrated on the objects, left stays consistently dark. No text, no lettering, no UI, no logos, no illustration outlines, no watermark. Wide horizontal format.

</details>
