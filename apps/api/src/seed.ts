import { adminDemoMode, auth, db, demoAdminEmail, demoAdminPassword, demoEmail, demoPassword } from './database.js';
import { installLaunchTracks, seedCareerLearning, seedLearning } from './learning-seed.js';
import { seedServiceDiscovery, seedServices } from './service-seed.js';
import { seedWorkspace } from './workspace-seed.js';

const people = [
  { name: 'Alex Morgan', email: demoEmail, image: 'alex', headline: 'Product Designer', location: 'Brooklyn, NY', skills: ['Product design', 'User research', 'Prototyping'], about: 'I design thoughtful digital products and love making complicated things easier to use.' },
  { name: 'Maya Chen', email: 'maya@example.test', image: 'maya', headline: 'Design Lead at Studio North', location: 'Brooklyn, NY', skills: ['Design systems', 'Team leadership'], about: 'Building design teams and better tools at Studio North.' },
  { name: 'Jordan Lee', email: 'jordan@example.test', image: 'jordan', headline: 'Founder at Forma', location: 'San Francisco, CA', skills: ['Product strategy', 'Hiring'], about: 'Building a better way for teams to plan their work.' },
  { name: 'Priya Patel', email: 'priya@example.test', image: 'priya', headline: 'UX Researcher at Echo', location: 'New York, NY', skills: ['Interviews', 'Usability testing'], about: 'Researching the little things that make a product feel right.' },
  { name: 'Daniel Brooks', email: 'daniel@example.test', image: 'daniel', headline: 'Creative Director at Fieldwork', location: 'Chicago, IL', skills: ['Creative direction', 'Brand design'], about: 'Helping teams tell clear, memorable stories about their work.' },
  { name: 'Sofia Ramirez', email: 'sofia@example.test', headline: 'Senior Product Manager at Nimbus', location: 'Austin, TX', skills: ['Product management', 'Roadmapping', 'Experimentation'], about: 'I help cross-functional teams turn customer problems into focused product bets.' },
  { name: 'Ethan Williams', email: 'ethan@example.test', headline: 'Backend Engineer at CloudForge', location: 'Seattle, WA', skills: ['Node.js', 'PostgreSQL', 'Distributed systems'], about: 'Building reliable services and sharing practical lessons from production systems.' },
  { name: 'Aisha Khan', email: 'aisha@example.test', headline: 'Data Scientist at Insight Labs', location: 'Toronto, Canada', skills: ['Python', 'Machine learning', 'Analytics'], about: 'Turning product data into decisions teams can understand and act on.' },
  { name: 'Lucas Martin', email: 'lucas@example.test', headline: 'Growth Lead at Orbit', location: 'London, UK', skills: ['Growth strategy', 'Lifecycle marketing', 'Analytics'], about: 'Exploring sustainable growth loops for useful products.' },
  { name: 'Ananya Gupta', email: 'ananya@example.test', headline: 'Software Engineer at PixelCraft', location: 'Bengaluru, India', skills: ['React', 'TypeScript', 'Accessibility'], about: 'Frontend engineer focused on inclusive interfaces and maintainable design systems.' },
  { name: 'Marcus Johnson', email: 'marcus@example.test', headline: 'Talent Partner at Vertex', location: 'Boston, MA', skills: ['Technical recruiting', 'Interview design', 'Employer brand'], about: 'Helping growing teams create fair, useful hiring experiences.' },
  { name: 'Elena Rossi', email: 'elena@example.test', headline: 'Marketing Director at Nova', location: 'Milan, Italy', skills: ['Brand strategy', 'Content marketing', 'Go-to-market'], about: 'Building clear stories for ambitious products and the people behind them.' },
  { name: 'Noah Kim', email: 'noah@example.test', headline: 'Cybersecurity Analyst at ShieldWorks', location: 'Seoul, South Korea', skills: ['Cloud security', 'Threat modeling', 'Security operations'], about: 'Making security practices easier for product and engineering teams to adopt.' }
];

async function ensureDemoAccount(account: { name:string;email:string;password:string;image?:string }) {
  const existing = await db.query('SELECT id FROM "user" WHERE email=$1',[account.email]);
  const id = existing.rows[0]?.id ?? (await auth.api.signUpEmail({ body:account })).user.id;
  await db.query('UPDATE "user" SET "emailVerified"=true WHERE id=$1 AND NOT "emailVerified"',[id]);
  return id;
}

export async function seed() {
  if (adminDemoMode) await ensureDemoAccount({ name:'Linkedup Pro Admin',email:demoAdminEmail,password:demoAdminPassword });
  const ids: string[] = [];
  for (const person of people) {
    const id = await ensureDemoAccount({ name:person.name,email:person.email,password:demoPassword,
      ...(person.image ? { image:`/images/${person.image}.jpg` } : {}) });
    await db.query(
      'INSERT INTO profiles(user_id, headline, location, about, skills) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',
      [id, person.headline, person.location, person.about, person.skills]
    );
    ids.push(id);
  }
  const [alex, maya, jordan, priya, daniel, sofia, ethan, aisha, lucas, ananya, marcus, elena, noah] = ids;
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(77124832)');
    await client.query('CREATE TABLE IF NOT EXISTS demo_seed (id integer PRIMARY KEY)');
    const marker = await client.query('INSERT INTO demo_seed VALUES (1) ON CONFLICT DO NOTHING RETURNING id');
    if (marker.rowCount) {
      await client.query('INSERT INTO connections(sender, recipient, accepted) VALUES ($1,$2,true), ($1,$3,true)', [alex, maya, jordan]);
      await client.query(
        `INSERT INTO projects(owner_id,title,contribution,verifier_id,verified_at) VALUES
         ($1,'Field Notes research library','I designed the library and led usability testing with five researchers.',$2,now())`,
        [alex, maya]
      );
      const posts = await client.query(
        `INSERT INTO posts(author_id,body,image,created_at) VALUES
         ($1,$2,null,now() - interval '2 hours'), ($3,$4,$5,now() - interval '5 hours'),
         ($6,$7,null,now() - interval '1 day') RETURNING id`,
        [maya, 'The best portfolio advice I ever got: show the messy middle. The sketches, the trade-offs, the idea that didn’t work. That’s the part that tells me how you think.\n\nWhat’s something you wish you’d put in your first portfolio?', jordan,
          'We spent the last few months rethinking how small teams plan together. The biggest change came from deleting three features. Sometimes the work is in deciding what to leave out.', '/images/workspace.jpg',
          priya, 'I’m putting together a small research reading group for people who want to get better at interviewing. What’s a question you wish you’d learned to ask earlier?']
      );
      await client.query('INSERT INTO reactions(post_id, user_id) VALUES ($1,$2),($1,$3),($1,$4),($5,$2)', [posts.rows[0].id, jordan, priya, daniel, posts.rows[1].id]);
      await client.query('INSERT INTO comments(post_id,author_id,body) VALUES ($1,$2,$3)', [posts.rows[0].id, priya, 'I wish I had included how our early interviews changed the direction of the whole project.']);
      await client.query(
        `INSERT INTO jobs(owner_id,title,company,location,work_mode,employment_type,salary,description,response_date,color,created_at) VALUES
         ($1,'Senior Product Designer','Forma','United States','Remote','Full-time','$135k–$165k',
         'Help small teams plan with confidence. You’ll partner with research and engineering to improve core workflows, own the design of new features, and bring your work to life in a small cross-functional team.',
         CURRENT_DATE + 14,'violet',now() - interval '30 minutes'),
         ($2,'UX Researcher','Studio North','Brooklyn, NY','Hybrid','Full-time','$95k–$120k',
         'Lead interviews and usability studies for clients creating useful digital services. Share what you learn and turn research into practical product decisions.',
         CURRENT_DATE + 18,'peach',now() - interval '1 day'),
         ($3,'Brand Designer','Fieldwork','Chicago, IL','On-site','Contract','$75–$95/hr',
         'Help shape visual identities for small organizations. This role covers early concepts, design systems, and practical brand guidelines.',
         CURRENT_DATE + 21,'green',now() - interval '2 days')`,
        [jordan, maya, daniel]
      );
      await client.query('INSERT INTO messages(sender,recipient,body) VALUES ($1,$2,$3)', [maya, alex, 'Hey Alex! I just confirmed your contribution to Field Notes. Great work on that research library.']);
      await client.query("INSERT INTO notifications(user_id,message,category) VALUES ($1,$2,'Profile')", [alex, 'Maya Chen confirmed your contribution to Field Notes research library.']);
    }
    const groupMarker = await client.query('INSERT INTO demo_seed VALUES (2) ON CONFLICT DO NOTHING RETURNING id');
    if (groupMarker.rowCount) {
      const { rows: [design, research] } = await client.query(
        `INSERT INTO professional_groups(owner_id,name,description,industry,visibility) VALUES
         ($1,'Product Design Exchange','For designers to trade portfolio feedback and share how they work.','Design','public'),
         ($1,'Research Roundtable','For researchers to compare interview techniques and discuss what they learned in the field.','User research','private') RETURNING id`, [maya]
      );
      await client.query(
        `INSERT INTO group_members(group_id,user_id,membership) VALUES
         ($1,$3,'active'),($1,$4,'active'),($2,$3,'active'),($2,$5,'pending'),($2,$4,'invited')`,
        [design.id, research.id, maya, alex, priya]
      );
      await client.query(
        `INSERT INTO posts(group_id,author_id,group_topic,body) VALUES
         ($1,$3,'What should a portfolio case study show?',$5),
         ($1,$4,'Share your favorite design critique format',$6),
         ($2,$3,'Planning interviews for a new research project',$7)`,
        [design.id, research.id, maya, alex,
          'I’m reviewing portfolios this month. Which part of a case study best shows how you make a design decision?',
          'We started ending critique with one question the designer wants help with. Has anyone tried a format they would recommend?',
          'I’m planning shorter interviews with more time for follow-up questions. What prompts help participants go beyond their first answer?']
      );
      await client.query("INSERT INTO notifications(user_id,message,category) VALUES($1,$2,'Groups')",
        [alex, 'Maya Chen invited you to Research Roundtable.']);
    }
    const eventMarker = await client.query('INSERT INTO demo_seed VALUES (3) ON CONFLICT DO NOTHING RETURNING id');
    if (eventMarker.rowCount) {
      const { rows: [clinic] } = await client.query(
        `INSERT INTO professional_events(host_id,title,description,category,format,starts_at,ends_at,venue,meeting_url) VALUES
         ($1,'Portfolio review clinic','Bring one case study and get feedback on how you explain your decisions.','Webinar','online',
          now()+interval '2 days',now()+interval '2 days 1 hour',NULL,'https://example.com/'),
         ($2,'Product teams meetup','Meet people working on small product teams and compare how you plan and run experiments.','Meetup','in-person',
          now()+interval '6 days',now()+interval '6 days 90 minutes','Brooklyn, New York',NULL) RETURNING id`,
        [maya, jordan]
      );
      await client.query("INSERT INTO event_attendees(event_id,user_id,status) VALUES($1,$2,'invited')", [clinic.id, alex]);
      await client.query(
        'INSERT INTO posts(event_id,author_id,event_topic,body) VALUES($1,$2,$3,$4)',
        [clinic.id, maya, 'What would you like feedback on?', 'Share one question you want to bring to the review.']
      );
      await client.query("INSERT INTO notifications(user_id,message,category) VALUES($1,$2,'Events')",
        [alex, 'Maya Chen invited you to Portfolio review clinic.']);
    }
    const publishingMarker = await client.query('INSERT INTO demo_seed VALUES (4) ON CONFLICT DO NOTHING RETURNING id');
    if (publishingMarker.rowCount) {
      const { rows: [newsletter] } = await client.query(
        `INSERT INTO newsletters(owner_id,title,description,cadence,edition_count)
         VALUES($1,'Inside the Design Review','Notes on giving feedback, making decisions, and showing your work.','Monthly',1) RETURNING id`, [maya]
      );
      await client.query('INSERT INTO newsletter_subscriptions(newsletter_id,user_id) VALUES($1,$2)', [newsletter.id, alex]);
      const article = {
        type: 'doc', content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'A portfolio needs to show how you made a decision. The polished screen gives the reader an outcome, and a short account of what you tried gives it context.' }] },
          { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Start with one decision' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Show an early version, explain what you learned, and describe what changed in the next version.' }] }
        ]
      };
      await client.query(
        `INSERT INTO publication_articles(author_id,newsletter_id,edition_number,title,excerpt,body,published_at) VALUES
         ($1,$2,1,'The best part of a case study','Show how you made one decision and what changed when you tested it.',$3,now()-interval '1 day'),
         ($4,NULL,NULL,'Make your critique easier to act on','Start with the question you need answered, then show the work.',$5,now()-interval '2 days')`,
        [maya, newsletter.id, article, jordan, { type: 'doc', content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'A critique works better when everyone knows what feedback the presenter is asking for.' }] },
          { type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Start with the question you want the room to answer.' }] }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Write down the feedback, decide what to try, then bring that decision to the next review.' }] }
        ] }]
      );
    }
    const companyMarker = await client.query('INSERT INTO demo_seed VALUES (5) ON CONFLICT DO NOTHING RETURNING id');
    if (companyMarker.rowCount) {
      const { rows: [forma, north, fieldwork] } = await client.query(
        `INSERT INTO professional_companies(owner_id,name,description,industry,size,headquarters,locations,workplace,culture) VALUES
         ($1,'Forma','We build planning tools for small teams.','Software','11–50','San Francisco, CA','{}','Remote',
          'We work in small teams, test ideas early, and write down how we make decisions.'),
         ($2,'Studio North','An independent studio working on design systems and digital products.','Design','11–50','Brooklyn, NY','{}',
          'Hybrid','We make time for weekly design reviews and take turns sharing what we have learned.'),
         ($3,'Fieldwork','A creative practice focused on brand design.','Creative services','1–10','Chicago, IL','{}','Varies by role','')
         RETURNING id`, [jordan, maya, daniel]
      );
      await client.query(`INSERT INTO company_members(company_id,user_id,role) VALUES
        ($1,$4,'admin'),($2,$5,'admin'),($3,$6,'admin')`, [forma.id, north.id, fieldwork.id, jordan, maya, daniel]);
      await client.query('INSERT INTO company_followers(company_id,user_id) VALUES($1,$2)', [forma.id, alex]);
      for (const listing of [
        { company: forma.id, owner: jordan, name: 'Forma', title: 'Senior Product Designer' },
        { company: north.id, owner: maya, name: 'Studio North', title: 'UX Researcher' },
        { company: fieldwork.id, owner: daniel, name: 'Fieldwork', title: 'Brand Designer' }
      ]) {
        await client.query(`UPDATE jobs SET company_id=$1 WHERE id=(
          SELECT id FROM jobs WHERE owner_id=$2 AND company=$3 AND title=$4 AND company_id IS NULL ORDER BY id LIMIT 1)`,
        [listing.company, listing.owner, listing.name, listing.title]);
      }
      await client.query(`INSERT INTO company_showcases(company_id,kind,title,description) VALUES
        ($1,'Product','Forma Plans','A shared workspace for planning projects and keeping a small team in sync.'),
        ($2,'Showcase','Studio North design practice','A look at how we run product and design-system projects.')`, [forma.id, north.id]);
      await client.query(`INSERT INTO posts(author_id,company_id,body,created_at) VALUES($1,$2,$3,now()-interval '8 hours')`,
        [jordan, forma.id, 'We’re growing our design team. Visit the Forma page to see our open role and learn how the team works.']);
    }
    const learningMarker = await client.query('INSERT INTO demo_seed VALUES (6) ON CONFLICT DO NOTHING RETURNING id');
    if (learningMarker.rowCount) await seedLearning(client, maya);
    const servicesMarker = await client.query('INSERT INTO demo_seed VALUES (7) ON CONFLICT DO NOTHING RETURNING id');
    if (servicesMarker.rowCount) await seedServices(client, { maya, jordan, daniel });
    const jobSkillsMarker = await client.query('INSERT INTO demo_seed VALUES (8) ON CONFLICT DO NOTHING RETURNING id');
    if (jobSkillsMarker.rowCount) await client.query(`UPDATE jobs SET required_skills=ARRAY['Product design','User research','Design systems']
      WHERE id=(SELECT id FROM jobs WHERE owner_id=$1 AND company='Forma' AND title='Senior Product Designer' ORDER BY id LIMIT 1)
        AND cardinality(required_skills)=0`, [jordan]);
    const guestMarker = await client.query('INSERT INTO demo_seed VALUES (9) ON CONFLICT DO NOTHING RETURNING id');
    if (guestMarker.rowCount) {
      await client.query(`UPDATE professional_companies SET publicly_listed=true
        WHERE (owner_id,name) IN (($1,'Forma'),($2,'Studio North'),($3,'Fieldwork'))`, [jordan, maya, daniel]);
      await client.query(`UPDATE jobs SET publicly_listed=true WHERE id IN (
        SELECT min(id) FROM jobs
        WHERE (owner_id,company,title) IN (($1,'Forma','Senior Product Designer'),($2,'Studio North','UX Researcher'),($3,'Fieldwork','Brand Designer'))
        GROUP BY owner_id,company,title
      )`, [jordan, maya, daniel]);
    }
    // The local workspace data previously used marker 10, now assigned to Discover groups.
    await client.query(`UPDATE demo_seed SET id=12 WHERE id=10
      AND NOT EXISTS (SELECT 1 FROM demo_seed WHERE id=12)
      AND EXISTS (SELECT 1 FROM "user" WHERE id LIKE 'demo-workspace-%')`);
    const discoverGroupsMarker = await client.query('INSERT INTO demo_seed VALUES (10) ON CONFLICT DO NOTHING RETURNING id');
    if (discoverGroupsMarker.rowCount) {
      const { rows: [builders, careers] } = await client.query(
        `INSERT INTO professional_groups(owner_id,name,description,industry,location,visibility) VALUES
         ($1,'Frontend Builders Circle','A practical community for frontend developers to share projects, review UI patterns, and learn modern web development together.','Technology','Bengaluru, India','public'),
         ($2,'Startup & Career Network','Meet founders and professionals, exchange career advice, and discuss opportunities across growing teams.','Entrepreneurship','Remote','public') RETURNING id`,
        [jordan, daniel]
      );
      await client.query(
        `INSERT INTO group_members(group_id,user_id,membership) VALUES
         ($1,$3,'active'),($2,$4,'active')`, [builders.id, careers.id, jordan, daniel]
      );
      await client.query(
        `INSERT INTO posts(group_id,author_id,group_topic,body) VALUES
         ($1,$3,'What are you building this week?','Share a screenshot, a code lesson, or one frontend problem you are working through.'),
         ($2,$4,'Introduce yourself and your next goal','Tell the group what you do and one professional goal you want to achieve next.')`,
        [builders.id, careers.id, jordan, daniel]
      );
    }
    const richDemoMarker = await client.query('INSERT INTO demo_seed VALUES (11) ON CONFLICT DO NOTHING RETURNING id');
    if (richDemoMarker.rowCount) {
      await client.query(`INSERT INTO connections(sender,recipient,accepted) VALUES
        ($1,$2,true),($1,$3,true),($1,$4,true),($1,$5,true),($1,$6,true),($1,$7,true),($1,$8,true),($1,$9,true),
        ($2,$3,true),($2,$4,true),($3,$5,true),($4,$6,true),($5,$7,true),($6,$8,true),($7,$9,true)
        ON CONFLICT DO NOTHING`, [alex,sofia,ethan,aisha,lucas,ananya,marcus,elena,noah]);
      await client.query(`INSERT INTO member_followers(follower_id,followed_id) VALUES
        ($1,$2),($3,$2),($4,$2),($5,$2),($6,$2),($7,$2),($8,$2),($2,$3),($2,$4),($3,$5),($4,$6)
        ON CONFLICT DO NOTHING`, [sofia,alex,ethan,aisha,lucas,ananya,marcus,elena]);
      await client.query(`INSERT INTO profile_entries(user_id,kind,title,organization,description,start_month,end_month,current) VALUES
        ($1,'experience','Senior Product Manager','Nimbus','Lead product discovery and quarterly planning for a collaboration platform.','2023-04',NULL,true),
        ($1,'education','MBA, Product & Strategy','UT Austin','Focused on technology strategy and organizational design.','2019-08','2021-05',false),
        ($2,'experience','Backend Engineer','CloudForge','Build event-driven services used by distributed engineering teams.','2022-01',NULL,true),
        ($2,'education','BSc Computer Science','University of Washington','','2017-09','2021-06',false),
        ($3,'experience','Data Scientist','Insight Labs','Partner with product teams on experimentation and forecasting.','2021-07',NULL,true),
        ($3,'education','MSc Data Science','University of Toronto','','2019-09','2021-06',false),
        ($4,'experience','Growth Lead','Orbit','Own lifecycle strategy and international growth experiments.','2022-09',NULL,true),
        ($4,'education','BA Economics','University College London','','2015-09','2018-06',false),
        ($5,'experience','Software Engineer','PixelCraft','Build accessible React applications and shared component libraries.','2023-02',NULL,true),
        ($5,'education','BTech Computer Science','PES University','','2018-07','2022-05',false),
        ($6,'experience','Talent Partner','Vertex','Design structured hiring programs for product and engineering teams.','2020-10',NULL,true),
        ($7,'experience','Marketing Director','Nova','Lead brand, launch, and editorial programs across European markets.','2021-03',NULL,true),
        ($8,'experience','Cybersecurity Analyst','ShieldWorks','Support cloud security reviews and incident readiness.','2022-06',NULL,true)
        ON CONFLICT DO NOTHING`, [sofia,ethan,aisha,lucas,ananya,marcus,elena,noah]);
      await client.query(`INSERT INTO projects(owner_id,title,contribution,url,verifier_id,verified_at) VALUES
        ($1,'Nimbus experiment hub','Led customer research and product planning for a shared experimentation workspace.','https://example.com/nimbus',$2,now()),
        ($3,'CloudForge reliability dashboard','Designed service health APIs and the incident timeline model.','https://example.com/cloudforge',$4,now()),
        ($5,'Accessible commerce toolkit','Built reusable accessible checkout components and testing guidance.','https://example.com/pixelcraft',$6,now()),
        ($7,'Insight retention model','Developed and explained a model for identifying early churn signals.','https://example.com/insight',$8,now())`,
        [sofia,jordan,ethan,noah,ananya,maya,aisha,priya]);
      const extraPosts = await client.query(`INSERT INTO posts(author_id,body,image,created_at) VALUES
        ($1,'Three questions we now ask before adding anything to a roadmap: Which customer problem changes? What evidence would change our mind? What will we stop doing?',NULL,now()-interval '35 minutes'),
        ($2,'A production lesson from this week: good retry logic needs an expiration strategy. Reliability is not just trying again forever.',NULL,now()-interval '1 hour'),
        ($3,'A dashboard is useful when it changes a decision. I am collecting examples of metrics teams stopped tracking—and why.',NULL,now()-interval '3 hours'),
        ($4,'We replaced our longest onboarding email with one useful checklist. Completion improved, but the better outcome was fewer confused replies.',NULL,now()-interval '6 hours'),
        ($5,'Accessibility review tip: test the empty, loading, error, and zoomed states—not only the polished happy path.','/images/project-feature.jpg',now()-interval '9 hours'),
        ($6,'Structured interviews are not about removing human judgment. They give every candidate a fair chance to show the same evidence.',NULL,now()-interval '14 hours'),
        ($7,'A strong launch narrative answers three things: who changed, what became possible, and why the moment matters now.','/images/network-cover-rose.webp',now()-interval '20 hours'),
        ($8,'Threat modeling became much easier when we stopped treating it as a security-only meeting and invited product design early.',NULL,now()-interval '1 day 4 hours'),
        ($9,'The best design-system contribution this month was not a component. It was deleting two variants nobody could explain.',NULL,now()-interval '2 days'),
        ($10,'Career growth is easier to discuss when feedback names an observable behavior and the next opportunity to practice it.',NULL,now()-interval '3 days') RETURNING id`,
        [sofia,ethan,aisha,lucas,ananya,marcus,elena,noah,maya,daniel]);
      const [roadmap,reliability,metrics,onboarding,accessibility,interviews,narrative,security,system,career] = extraPosts.rows.map((row) => row.id as number);
      await client.query(`INSERT INTO reactions(post_id,user_id,kind) VALUES
        ($1,$11,'insightful'),($1,$12,'celebrate'),($1,$13,'like'),($2,$11,'support'),($2,$12,'insightful'),
        ($3,$13,'insightful'),($3,$11,'like'),($4,$12,'celebrate'),($4,$13,'love'),($5,$11,'support'),
        ($5,$12,'celebrate'),($5,$13,'love'),($6,$11,'insightful'),($6,$13,'support'),($7,$12,'like'),
        ($8,$11,'insightful'),($9,$12,'celebrate'),($10,$13,'like') ON CONFLICT DO NOTHING`,
        [roadmap,reliability,metrics,onboarding,accessibility,interviews,narrative,security,system,career,alex,maya,jordan]);
      await client.query(`INSERT INTO comments(post_id,author_id,body,created_at) VALUES
        ($1,$7,'The “what will we stop doing?” question is the one most teams skip.',now()-interval '20 minutes'),
        ($2,$8,'We also add an idempotency check before retrying any write.',now()-interval '45 minutes'),
        ($3,$9,'Would love to see a follow-up on metrics that created the wrong incentive.',now()-interval '2 hours'),
        ($4,$10,'Clearer and shorter usually wins when the next action is obvious.',now()-interval '5 hours'),
        ($5,$11,'Keyboard and 200% zoom checks catch so much before release.',now()-interval '7 hours'),
        ($6,$12,'This also makes debriefs much more specific and useful.',now()-interval '12 hours')`,
        [roadmap,reliability,metrics,onboarding,accessibility,interviews,priya,daniel,noah,sofia,ethan,aisha]);
      const extraEvents = await client.query(`INSERT INTO professional_events(host_id,title,description,category,format,starts_at,ends_at,venue,meeting_url) VALUES
        ($1,'Design Systems Live','A practical session on governing components, measuring adoption, and keeping contribution open.','Webinar','online',now()+interval '1 day',now()+interval '1 day 75 minutes',NULL,'https://example.com/design-systems'),
        ($2,'AI Product Lab','Work through a realistic AI product brief with product, design, and data peers.','Meetup','in-person',now()+interval '3 days',now()+interval '3 days 2 hours','Austin Innovation Hub',NULL),
        ($3,'Career Storytelling Workshop','Turn project experience into clear portfolio and interview stories with guided exercises.','Webinar','online',now()+interval '5 days',now()+interval '5 days 90 minutes',NULL,'https://example.com/career-stories'),
        ($4,'Cloud Reliability Roundtable','Compare incident practices, service ownership, and reliability metrics with platform engineers.','Meetup','online',now()+interval '7 days',now()+interval '7 days 90 minutes',NULL,'https://example.com/reliability'),
        ($5,'Women in Product Bengaluru','An evening of practical product lessons, peer mentoring, and new professional connections.','Meetup','in-person',now()+interval '9 days',now()+interval '9 days 2 hours','Indiranagar, Bengaluru',NULL),
        ($6,'Data for Product Decisions','Learn how product teams frame metrics, read experiments, and avoid misleading dashboards.','Webinar','online',now()+interval '11 days',now()+interval '11 days 1 hour',NULL,'https://example.com/product-data'),
        ($7,'Startup Hiring AMA','Ask a talent partner how early-stage teams can build fair, efficient hiring loops.','Webinar','online',now()+interval '13 days',now()+interval '13 days 75 minutes',NULL,'https://example.com/hiring-ama'),
        ($8,'Security for Growing Teams','A non-technical introduction to threat modeling and practical security ownership.','Webinar','online',now()+interval '16 days',now()+interval '16 days 1 hour',NULL,'https://example.com/security'),
        ($9,'Sustainable Growth Summit','A one-day conference about retention, responsible acquisition, and customer trust.','Conference','in-person',now()+interval '20 days',now()+interval '20 days 7 hours','London Design Centre',NULL),
        ($10,'Creative Leadership Forum','Small-group conversations about critique, creative direction, and healthy team rituals.','Conference','in-person',now()+interval '24 days',now()+interval '24 days 6 hours','Milano Convention Hall',NULL) RETURNING id`,
        [maya,sofia,marcus,ethan,ananya,aisha,marcus,noah,lucas,elena]);
      const [designSystems,aiLab,careerWorkshop,reliabilityRoundtable,womenProduct,dataDecisions,hiringAma,securityEvent,growthSummit,creativeForum] =
        extraEvents.rows.map((row) => row.id as number);
      await client.query(`INSERT INTO event_attendees(event_id,user_id,status) VALUES
        ($1,$11,'registered'),($1,$12,'registered'),($1,$13,'registered'),
        ($2,$11,'invited'),($2,$14,'registered'),($3,$11,'registered'),($3,$15,'registered'),
        ($4,$11,'registered'),($4,$16,'registered'),($5,$11,'invited'),($5,$17,'registered'),
        ($6,$11,'registered'),($6,$18,'registered'),($7,$11,'registered'),($8,$11,'invited'),
        ($9,$11,'registered'),($10,$11,'registered') ON CONFLICT DO NOTHING`,
        [designSystems,aiLab,careerWorkshop,reliabilityRoundtable,womenProduct,dataDecisions,hiringAma,securityEvent,growthSummit,creativeForum,
          alex,jordan,priya,aisha,sofia,noah,maya,daniel]);
      await client.query(`INSERT INTO posts(event_id,author_id,event_topic,body) VALUES
        ($1,$5,'Which design-system metric is useful?','Share one signal that helped your team understand adoption or quality.'),
        ($2,$6,'Bring an AI product question','Post the product assumption you most want the group to challenge.'),
        ($3,$7,'Choose one career story','Which project best shows how you handled uncertainty or changed direction?'),
        ($4,$8,'Reliability practice exchange','What is one incident habit your team adopted after learning the hard way?')`,
        [designSystems,aiLab,careerWorkshop,reliabilityRoundtable,maya,sofia,marcus,ethan]);

      const { rows:[aiGroup,productGroup,careerGroup] } = await client.query(`INSERT INTO professional_groups(owner_id,name,description,industry,location,visibility) VALUES
        ($1,'AI & Data Practitioners','A practical community for people applying AI, analytics, and experimentation in real products.','Data & AI','Remote','public'),
        ($2,'Remote Product Leaders','A peer group for managers leading distributed product, design, and engineering teams.','Product management','Remote','public'),
        ($3,'Career Switchers Hub','Support, portfolio feedback, and interview practice for professionals moving into technology roles.','Professional development','Remote','public') RETURNING id`,
        [aisha,sofia,marcus]);
      await client.query(`INSERT INTO group_members(group_id,user_id,membership) VALUES
        ($1,$4,'active'),($1,$5,'active'),($1,$6,'active'),($1,$7,'active'),
        ($2,$8,'active'),($2,$9,'active'),($2,$10,'active'),($2,$11,'active'),
        ($3,$12,'active'),($3,$13,'active'),($3,$14,'active'),($3,$15,'active') ON CONFLICT DO NOTHING`,
        [aiGroup.id,productGroup.id,careerGroup.id,aisha,ethan,priya,noah,sofia,jordan,lucas,maya,marcus,alex,ananya,daniel]);
      await client.query(`INSERT INTO posts(group_id,author_id,group_topic,body) VALUES
        ($1,$4,'How do you explain model confidence?','Share a visual or phrase that helped a non-technical stakeholder understand uncertainty.'),
        ($1,$5,'Experiment review template','What do you include when an experiment result is inconclusive?'),
        ($2,$6,'Remote planning rituals that work','Which recurring meeting has earned its place on your calendar?'),
        ($2,$7,'Documenting decisions','How does your team preserve context without creating too much process?'),
        ($3,$8,'Portfolio review exchange','Post the role you are targeting and the project you want feedback on.'),
        ($3,$9,'Interview practice partners','Introduce yourself if you would like to pair up for a mock interview.')`,
        [aiGroup.id,productGroup.id,careerGroup.id,aisha,ethan,sofia,jordan,marcus,ananya]);
      const { rows:[nimbus,cloudForge,insight,pixelCraft] } = await client.query(`INSERT INTO professional_companies
        (owner_id,name,description,industry,size,headquarters,locations,workplace,culture,website,publicly_listed) VALUES
        ($1,'Nimbus','A collaboration platform helping product teams connect customer learning to roadmap decisions.','Software','51–200','Austin, TX',ARRAY['Austin, TX','Remote'],'Hybrid','We work in small product teams and share decisions openly.','https://example.com/nimbus',true),
        ($2,'CloudForge','Cloud infrastructure and developer tools for teams running critical services.','Cloud infrastructure','201–500','Seattle, WA',ARRAY['Seattle, WA','Toronto, Canada'],'Remote','Reliability, curiosity, and clear ownership guide how we work.','https://example.com/cloudforge',true),
        ($3,'Insight Labs','Applied data science for customer, product, and operational decisions.','Data & AI','51–200','Toronto, Canada',ARRAY['Toronto, Canada','New York, NY'],'Hybrid','We pair technical rigor with accessible communication.','https://example.com/insight',true),
        ($4,'PixelCraft','A product engineering studio specializing in accessible web applications.','Technology services','11–50','Bengaluru, India',ARRAY['Bengaluru, India'],'Hybrid','Quality, inclusion, and sustainable engineering practices.','https://example.com/pixelcraft',true) RETURNING id`,
        [sofia,ethan,aisha,ananya]);
      await client.query(`INSERT INTO company_members(company_id,user_id,role) VALUES
        ($1,$5,'admin'),($1,$6,'employee'),($2,$7,'admin'),($2,$8,'employee'),
        ($3,$9,'admin'),($3,$10,'employee'),($4,$11,'admin'),($4,$12,'employee') ON CONFLICT DO NOTHING`,
        [nimbus.id,cloudForge.id,insight.id,pixelCraft.id,sofia,lucas,ethan,noah,aisha,priya,ananya,daniel]);
      await client.query(`INSERT INTO company_followers(company_id,user_id) VALUES
        ($1,$5),($1,$6),($2,$5),($2,$7),($3,$5),($3,$8),($4,$5),($4,$9) ON CONFLICT DO NOTHING`,
        [nimbus.id,cloudForge.id,insight.id,pixelCraft.id,alex,maya,jordan,sofia,ethan]);
      await client.query(`INSERT INTO company_showcases(company_id,kind,title,description) VALUES
        ($1,'Product','Nimbus Decisions','A shared evidence hub for product discovery and roadmap reviews.'),
        ($2,'Product','CloudForge Observe','Service health, incident timelines, and reliability goals in one workspace.'),
        ($3,'Showcase','Experiment clarity program','A practical approach for making product experiments easier to interpret.'),
        ($4,'Showcase','Accessible commerce system','Reusable components and testing guidance for inclusive checkout flows.')`,
        [nimbus.id,cloudForge.id,insight.id,pixelCraft.id]);
      await client.query(`INSERT INTO jobs(owner_id,title,company,location,work_mode,employment_type,salary,description,response_date,color,company_id,required_skills,publicly_listed,created_at) VALUES
        ($1,'Product Operations Manager','Nimbus','Austin, TX','Hybrid','Full-time','$120k–$145k','Build planning rituals, improve product operations, and help teams turn learning into clear decisions.',CURRENT_DATE+12,'violet',$7,ARRAY['Product operations','Analytics','Facilitation'],true,now()-interval '2 hours'),
        ($2,'Staff Backend Engineer','CloudForge','United States','Remote','Full-time','$175k–$210k','Design reliable platform services and mentor engineers working on distributed systems.',CURRENT_DATE+16,'green',$8,ARRAY['Node.js','PostgreSQL','Distributed systems'],true,now()-interval '5 hours'),
        ($3,'Senior Data Analyst','Insight Labs','Toronto, Canada','Hybrid','Full-time','CA$110k–CA$135k','Partner with product teams on experiments, dashboards, and decision-ready analysis.',CURRENT_DATE+20,'peach',$9,ARRAY['SQL','Experimentation','Data visualization'],true,now()-interval '9 hours'),
        ($4,'Frontend Engineer','PixelCraft','Bengaluru, India','Hybrid','Full-time','₹22L–₹32L','Build accessible React products and contribute to a growing design system.',CURRENT_DATE+18,'violet',$10,ARRAY['React','TypeScript','Accessibility'],true,now()-interval '1 day'),
        ($5,'Lifecycle Marketing Manager','Orbit','London, UK','Hybrid','Full-time','£70k–£88k','Own onboarding, activation, and retention programs with a strong experimentation practice.',CURRENT_DATE+24,'green',NULL,ARRAY['Lifecycle marketing','Analytics','Experimentation'],true,now()-interval '2 days'),
        ($6,'Technical Recruiter','Vertex','Boston, MA','Remote','Full-time','$105k–$130k','Partner with engineering leaders to run thoughtful, structured hiring processes.',CURRENT_DATE+15,'peach',NULL,ARRAY['Technical recruiting','Interview design','Sourcing'],true,now()-interval '3 days')`,
        [sofia,ethan,aisha,ananya,lucas,marcus,nimbus.id,cloudForge.id,insight.id,pixelCraft.id]);
      await client.query(`INSERT INTO posts(author_id,company_id,body,created_at) VALUES
        ($1,$5,'We published our product decision template—the same one our teams use to connect evidence, trade-offs, and next steps.',now()-interval '4 hours'),
        ($2,$6,'CloudForge Observe now includes incident learning reviews alongside service health. Reliability improves when context stays visible.',now()-interval '11 hours'),
        ($3,$7,'Our latest guide explains how to present an inconclusive experiment without losing the useful learning.',now()-interval '1 day'),
        ($4,$8,'PixelCraft is opening two engineering roles for people who care about accessibility and thoughtful frontend architecture.',now()-interval '2 days')`,
        [sofia,ethan,aisha,ananya,nimbus.id,cloudForge.id,insight.id,pixelCraft.id]);
      const articleBody = (text:string) => ({ type:'doc',content:[{ type:'paragraph',content:[{ type:'text',text }] }] });
      await client.query(`INSERT INTO publication_articles(author_id,title,excerpt,body,published_at) VALUES
        ($1,'A practical roadmap review','Use evidence, trade-offs, and explicit stopping decisions to keep a roadmap focused.',$6,now()-interval '4 hours'),
        ($2,'Retries are a product decision too','Reliability patterns shape user trust, not only system performance.',$7,now()-interval '9 hours'),
        ($3,'How to explain an inconclusive experiment','Separate what you observed from what you can confidently decide.',$8,now()-interval '1 day'),
        ($4,'Accessibility beyond the happy path','Empty, loading, error, and zoom states deserve deliberate design.',$9,now()-interval '2 days'),
        ($5,'A fairer technical interview loop','Structure creates better evidence for candidates and hiring teams.',$10,now()-interval '3 days')`,
        [sofia,ethan,aisha,ananya,marcus,articleBody('A useful roadmap review connects each priority to evidence, names the trade-off, and makes room for an explicit stopping decision.'),
          articleBody('Retries, timeouts, and idempotency are experienced by users as trust. Treat reliability choices as part of the product.'),
          articleBody('When an experiment is inconclusive, document the observation, uncertainty, and smallest useful next decision separately.'),
          articleBody('A complete interface review includes keyboard use, zoom, empty states, slow loading, validation errors, and recovery.'),
          articleBody('Define the evidence each interview stage should collect, ask comparable questions, and record observations before opinions.')]);
      await client.query(`INSERT INTO messages(sender,recipient,body,created_at) VALUES
        ($1,$5,'Hi Alex—your recent project notes were useful. Would you like to join our product operations roundtable?',now()-interval '3 hours'),
        ($2,$5,'I shared a reliability checklist that might help with your next project review.',now()-interval '7 hours'),
        ($3,$5,'Would you be interested in the Data for Product Decisions webinar?',now()-interval '1 day'),
        ($4,$5,'We are organizing a small accessibility critique next week—happy to send details.',now()-interval '2 days')`,
        [sofia,ethan,aisha,ananya,alex]);
      await client.query(`INSERT INTO notifications(user_id,message,category) VALUES
        ($1,'Sofia Ramirez connected with you.','Network'),
        ($1,'New events and professional groups are available to explore.','Events'),
        ($1,'Nimbus and PixelCraft published new company updates.','Companies')`,[alex]);
    }
    const workspaceMarker = await client.query('INSERT INTO demo_seed VALUES (12) ON CONFLICT DO NOTHING RETURNING id');
    if (workspaceMarker.rowCount) await seedWorkspace(client, { alex, maya, jordan, priya, daniel });
    // Older checkouts used 13 and 14 for different demo content.
    const eventProgramMarker = await client.query('INSERT INTO demo_seed VALUES (15) ON CONFLICT DO NOTHING RETURNING id');
    if (eventProgramMarker.rowCount) {
      const programs = [
        { host: maya, title: 'Design Systems Live', speaker: 'Maya Chen', headline: 'Design Lead at Studio North',
          bio: 'Maya helps product teams build and maintain shared design systems.',
          sessions: ['Component contribution and review', 'Measuring design-system adoption'],
          update: 'Bring one example of a component your team maintains. We’ll use examples to compare contribution workflows.' },
        { host: jordan, title: 'Product teams meetup', speaker: 'Jordan Lee', headline: 'Founder at Forma',
          bio: 'Jordan works with small teams to make planning and experimentation easier.',
          sessions: ['Welcome and introductions', 'Comparing experiment review practices'],
          update: 'If you can, bring a recent experiment you’d like to discuss with a small group.' }
      ];
      for (const program of programs) {
        const { rows: [event] } = await client.query<{ id: number }>(`SELECT id FROM professional_events
          WHERE host_id=$1 AND title=$2 AND cancelled_at IS NULL ORDER BY id LIMIT 1`, [program.host, program.title]);
        if (!event) continue;
        await client.query(`WITH speaker AS (
          INSERT INTO event_speakers(event_id,name,headline,bio)
          SELECT $1,$2,$3,$4 WHERE NOT EXISTS (SELECT 1 FROM event_speakers WHERE event_id=$1) RETURNING id
        ) INSERT INTO event_agenda_items(event_id,speaker_id,title,starts_at,ends_at)
          SELECT e.id,speaker.id,session.title,e.starts_at + (e.ends_at-e.starts_at) * ((session.position-1)/2.0),
            e.starts_at + (e.ends_at-e.starts_at) * (session.position/2.0)
          FROM professional_events e CROSS JOIN speaker CROSS JOIN unnest($5::text[]) WITH ORDINALITY AS session(title,position)
          WHERE e.id=$1 AND NOT EXISTS (SELECT 1 FROM event_agenda_items WHERE event_id=$1)`,
        [event.id, program.speaker, program.headline, program.bio, program.sessions]);
        await client.query(`INSERT INTO event_announcements(event_id,body) SELECT $1,$2
          WHERE NOT EXISTS (SELECT 1 FROM event_announcements WHERE event_id=$1)`, [event.id, program.update]);
      }
    }
    const serviceDiscoveryMarker = await client.query('INSERT INTO demo_seed VALUES (16) ON CONFLICT DO NOTHING RETURNING id');
    if (serviceDiscoveryMarker.rowCount) await seedServiceDiscovery(client, { alex, maya, jordan, daniel });
    const careerLearningMarker = await client.query('INSERT INTO demo_seed VALUES (17) ON CONFLICT DO NOTHING RETURNING id');
    if (careerLearningMarker.rowCount) await seedCareerLearning(client,maya);
    const launchLearningMarker = await client.query('INSERT INTO demo_seed VALUES (18) ON CONFLICT DO NOTHING RETURNING id');
    if (launchLearningMarker.rowCount) await installLaunchTracks(client,maya);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
