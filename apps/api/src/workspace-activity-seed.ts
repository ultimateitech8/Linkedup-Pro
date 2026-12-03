import { readFile } from 'node:fs/promises';
import type { PoolClient } from 'pg';
import { createPuzzle, judgeGuess } from './game-puzzles.js';
import { demoArticleIdeas } from './workspace-seed-data.js';
import type { DemoMembers, DemoTeam } from './workspace-seed.js';

type Id = { id: number };

async function seedNetworkAndInbox(client: PoolClient, { alex, maya }: DemoMembers, teams: DemoTeam[]) {
  for (const [index, team] of teams.entries()) {
    const peer = team.member;
    const accepted = index < 8;
    const incoming = index % 2 === 0;
    await client.query(`INSERT INTO connections(sender,recipient,accepted,requested_at,accepted_at,invitation_note)
      VALUES($1,$2,$3,now()-interval '7 days',CASE WHEN $3 THEN now()-interval '6 days' END,$4)`,
    [incoming ? peer : alex,incoming ? alex : peer,accepted,`I’d like to compare notes on ${team.definition.skills[0].toLowerCase()}.`]);
    if (index < 6) {
      await client.query(`INSERT INTO connections(sender,recipient,accepted,accepted_at) VALUES($1,$2,true,now()-interval '8 days')`, [maya,peer]);
      await client.query(`INSERT INTO member_followers(follower_id,followed_id) VALUES($1,$2)`, [alex,peer]);
    }
    if (index >= 10) continue;
    const pending = index >= 8;
    const { rows: [thread] } = await client.query<Id>(`INSERT INTO inbox_threads(direct_first,direct_second,request_sender,request_status,request_kind)
      VALUES(LEAST($1::text,$2::text),GREATEST($1::text,$2::text),$2,$3,$4) RETURNING id`,
    [alex,peer,pending ? 'pending' : 'accepted',pending ? 'inmail' : 'connection']);
    await client.query(`INSERT INTO inbox_members(thread_id,user_id,archived,pinned_at,marked_unread_at,follow_up_at) VALUES
      ($1,$2,$4,CASE WHEN $5 THEN now() END,CASE WHEN $6 THEN now() END,CASE WHEN $5 THEN now()+interval '2 days' END),
      ($1,$3,false,NULL,NULL,NULL)`, [thread.id,alex,peer,index === 7,index < 2,index === 3]);

    const topic = team.definition.skills[0].toLowerCase();
    const conversation = pending
      ? [`Hi Alex, do you have time to share how you approach ${topic}? I’m collecting examples for a small workshop.`]
      : [
        `Hi Alex, thanks for connecting. I’m working with ${team.definition.name} on ${team.definition.product[0].toLowerCase() + team.definition.product.slice(1)}.`,
        `Great to hear from you! What are you hoping to learn about ${topic}?`,
        'We want to see where a first-time user hesitates. We’ve put together a short list of tasks to try.',
        'That sounds practical. Ask each person to talk through the first decision they make before you offer help.',
        'I’ll include that in the next session. Here is the sample agenda https://example.com/agenda',
        'Can you send the notes when they’re ready? I’d like to compare them with what we saw last week.',
        'Absolutely. I can share a short summary on Thursday.'
      ];
    let firstMessage = 0;
    let lastMessage = 0;
    for (const [position, body] of conversation.entries()) {
      const fromPeer = position % 2 === 0;
      const { rows: [message] } = await client.query<Id>(`INSERT INTO messages(thread_id,sender,recipient,body,created_at,reply_to_id,pinned_at)
        VALUES($1,$2,$3,$4,now()-($5::int*interval '1 hour'),
          $6,CASE WHEN $7 THEN now()-interval '1 hour' END) RETURNING id`,
      [thread.id,fromPeer ? peer : alex,fromPeer ? alex : peer,body,18 * index + (conversation.length - position) * 2,
        position === 1 ? firstMessage : null,!pending && position === 4 && index < 3]);
      if (position === 0) firstMessage = message.id;
      lastMessage = message.id;
    }
    if (index < 3) {
      await client.query(`INSERT INTO message_reactions(message_id,user_id,emoji) VALUES($1,$2,'👍')`, [lastMessage,alex]);
      await client.query(`UPDATE inbox_members SET read_through=$3 WHERE thread_id=$1 AND user_id=$2`, [thread.id,alex,lastMessage]);
    }
    if (index === 0) {
      const { rows: [message] } = await client.query<Id>(`INSERT INTO messages(thread_id,sender,recipient,body,created_at)
        VALUES($1,$2,$3,'Here’s a photo of the space we booked for the workshop.',now()-interval '1 hour') RETURNING id`, [thread.id,peer,alex]);
      const photo = await readFile(new URL('../../web/public/images/workspace.jpg', import.meta.url));
      await client.query(`INSERT INTO message_files(message_id,filename,mime,content) VALUES($1,'workshop-space.jpg','image/jpeg',$2)`, [message.id,photo]);
    }
    if (index === 3 || pending) {
      await client.query(`INSERT INTO notifications(user_id,message,category,inbox_thread_id,inbox_message_id)
        VALUES($1,$2,'Messages',$3,$4)`, [alex,`${team.definition.member} sent you a message.`,thread.id,lastMessage]);
    }
  }
  const { rows: [thread] } = await client.query<Id>(`INSERT INTO inbox_threads(title) VALUES('Portfolio review circle') RETURNING id`);
  const participants = [alex,maya,teams[0].member,teams[1].member];
  await client.query(`INSERT INTO inbox_members(thread_id,user_id) SELECT $1,unnest($2::text[])`, [thread.id,participants]);
  await client.query(`INSERT INTO messages(thread_id,sender,body,created_at) VALUES
    ($1,$2,'Share one portfolio question before Friday’s review.',now()-interval '6 hours'),
    ($1,$3,'How much context should I give before showing what changed?',now()-interval '5 hours'),
    ($1,$4,'Try opening with the decision and give the reader just enough background to understand it.',now()-interval '4 hours'),
    ($1,$5,'I can bring a before-and-after example for us to discuss.',now()-interval '2 hours')`, [thread.id,...participants]);

  await client.query(`INSERT INTO network_introductions(requester_id,target_id,introducer_id,note) VALUES
    ($1,$2,$3,'Would you introduce us so we can compare how we run portfolio reviews?'),
    ($3,$4,$1,'Could you connect us to talk about remote workshops?')`, [alex,teams[5].member,maya,teams[6].member]);
}

async function seedHiringExamples(client: PoolClient, { alex }: DemoMembers, teams: DemoTeam[]) {
  const progress = ['Submitted','In review','Shortlisted','Interview','Offer','Hired'];
  async function addApplication(team: DemoTeam, job: number, person: string, history: string[]) {
    const { rows: [application] } = await client.query<Id>(`INSERT INTO applications(job_id,user_id,note,screening_answers,created_at)
      VALUES($1,$2,$3,$4,now()-interval '7 days') RETURNING id`,
    [job,person,'I’ve worked on a similar project and would love to discuss what we learned during the pilot.',
      JSON.stringify([{ question: 'What is one project relevant to this role?',
        answer: 'I led a small pilot, reviewed feedback with the team, and owned the next iteration.' }])]);
    await client.query(`INSERT INTO application_events(application_id,status,created_at)
      SELECT $1,status,now()-interval '7 days'+position*interval '1 day'
      FROM unnest($2::text[]) WITH ORDINALITY AS stages(status,position)`, [application.id,history]);
    if (history.length > 1) {
      await client.query(`INSERT INTO hiring_candidate_notes(application_id,author_id,body)
        VALUES($1,$2,'Ask about the trade-offs they made after reviewing early feedback.')`, [application.id,team.owner]);
    }
  }
  for (const [index, team] of teams.slice(0, 6).entries()) {
    for (const [position, job] of team.jobs.entries()) {
      const candidate = teams[(index + position + 3) % teams.length].member;
      const history = index === 2 && position === 2 ? ['Submitted','In review','Not selected'] : progress.slice(0, 1 + (index + position) % progress.length);
      await addApplication(team,job,candidate,history);
      await client.query(`INSERT INTO hiring_talent(job_id,member_id) VALUES($1,$2)`, [job,teams[(index + position + 6) % teams.length].member]);
    }
    if (team.owner !== alex) await addApplication(team,team.jobs[0],alex,progress.slice(0, 1 + index));
    const visitor = teams[(index + 4) % teams.length].member;
    const topic = index % 2 === 0 ? 'Careers' : 'Business';
    const { rows: [thread] } = await client.query<Id>(`INSERT INTO company_threads(company_id,member_id,topic) VALUES($1,$2,$3) RETURNING id`,
    [team.company,visitor,topic]);
    await client.query(`INSERT INTO company_messages(thread_id,author_id,as_company,body,created_at) VALUES
      ($1,$2,false,$4,now()-interval '2 days'),($1,$3,true,$5,now()-interval '1 day')`,
    [thread.id,visitor,team.owner,topic === 'Careers' ? 'What should I prepare for the practical interview?' : 'Do you work with small teams on a pilot?',
      topic === 'Careers' ? 'Bring one example of a project decision you made and explain how you tested it.' : 'Yes. Tell us about the workflow and how many colleagues would take part.']);
  }
  await client.query(`INSERT INTO job_alerts(user_id,keyword,location,work_mode,employment_type,company_id) VALUES
    ($1,'Product Designer','','Remote','Full-time',NULL),($1,'Engineer','India','','',NULL),($1,'','','','',$2)`, [alex,teams[1].company]);
}

async function seedLearningExamples(client: PoolClient, { alex,maya }: DemoMembers, teams: DemoTeam[]) {
  const courses: number[] = [];
  const categories = ['Business','Technical','Soft skills','Certification prep'];
  const levels = ['Beginner','Intermediate','Advanced'];
  for (const [index, [title,description,example]] of demoArticleIdeas.entries()) {
    const lessons = [
      { title: 'Work through an example', minutes: 9, video: '', notes: example,
        exercise: 'Choose a recent project and write down where this technique would have helped.', quiz: null },
      { title: 'Apply the technique to your work', minutes: 14, video: '', quiz: null,
        notes: 'Create a small version you can share with a colleague. Ask what is clear enough to act on and what still needs evidence.',
        exercise: 'Incorporate one useful piece of feedback and document the decision you made.' }
    ];
    const { rows: [course] } = await client.query<Id>(`INSERT INTO learning_courses(instructor_id,title,description,category,level,skills,lessons,published_at,premium_only)
      VALUES($1,$2,$3,$4,$5,$6,$7,now()-($8::int*interval '1 day'),$9) RETURNING id`,
    [index % 3 === 0 ? maya : teams[index].member,title,description,categories[index % 4],levels[index % 3],teams[index].definition.skills,
      JSON.stringify(lessons),index + 1,index > 8]);
    courses.push(course.id);
    if (index < 6) {
      await client.query(`INSERT INTO learning_bookmarks(user_id,course_id) VALUES($1,$2)`, [alex,course.id]);
    }
    if (index < 4) {
      const done = index % 2 === 0;
      await client.query(`INSERT INTO learning_enrollments(user_id,course_id,completed_lessons,completed_at,certificate_id,profile_visible)
        VALUES($1,$2,$3,CASE WHEN $4 THEN now()-interval '2 days' END,CASE WHEN $4 THEN gen_random_uuid() END,$4)`,
      [alex,course.id,done ? [1,2] : [1],done]);
    }
  }
  const paths = [
    ['Plan a customer pilot','Agree on the question, test the workflow, and record what changed.'],
    ['Make decisions visible','Help teammates understand decisions and contribute feedback.'],
    ['Run a better review','Prepare the right context and turn useful feedback into next steps.']
  ];
  for (const [index, [title,description]] of paths.entries()) {
    const { rows: [path] } = await client.query<Id>('INSERT INTO learning_paths(title,description) VALUES($1,$2) RETURNING id', [title,description]);
    await client.query(`INSERT INTO learning_path_courses(path_id,position,course_id)
      SELECT $1,position,course FROM unnest($2::int[]) WITH ORDINALITY AS items(course,position)`,
    [path.id,courses.slice(index * 3,index * 3 + 3)]);
  }
}

async function seedServiceExamples(client: PoolClient, { alex,maya }: DemoMembers, teams: DemoTeam[]) {
  const offerings = [
    ['Prototype review','Design'],['API integration review','Development'],['Landing page messaging','Marketing'],
    ['Case study editing','Writing'],['Customer onboarding audit','Business consulting'],['Portfolio coaching','Career coaching'],
    ['Accessibility walkthrough','Design'],['Performance profiling','Development'],['Workshop facilitation','Business consulting'],
    ['Release notes and documentation','Writing'],['Interview practice','Career coaching'],['Newsletter launch review','Marketing']
  ];
  for (const [index, [title,category]] of offerings.entries()) {
    const team = teams[index];
    const { rows: [provider] } = await client.query<Id>(`INSERT INTO service_providers(owner_id,headline,about,work_mode,location,accepting)
      VALUES($1,$2,$3,$4,$5,$6) RETURNING id`, [team.member,`${title} for small teams`,
      `I’m a ${team.definition.title.toLowerCase()} and offer practical reviews with clear next steps.`,
      index % 3 === 0 ? 'Both' : 'Remote',team.definition.city,index !== 11]);
    const { rows: [offering] } = await client.query<Id>(`INSERT INTO service_offerings(provider_id,title,description,category,pricing_note)
      VALUES($1,$2,$3,$4,$5) RETURNING id`, [provider.id,title,
      'Includes a short scoping call, a focused review, and a written summary with suggested next steps.',category,
      index % 3 === 0 ? 'Fixed price after scoping' : 'Hourly, with an estimate up front']);
    if (index > 6) continue;
    const status = ['requested','quoted','accepted','delivered','completed','declined','cancelled'][index];
    const hasQuote = index > 0 && index < 5;
    const customer = index % 2 === 0 ? alex : maya;
    const { rows: [request] } = await client.query<Id>(`INSERT INTO service_requests(provider_id,client_id,client_key,offering_id,
        offering_title,kind,title,brief,budget,status,quote_amount,quote_currency,quote_scope,quote_delivery,quote_version,created_at,updated_at)
      VALUES($1,$2,gen_random_uuid(),$3,$4,$5,$6,$7,$8,$9,
        CASE WHEN $10 THEN 120000 END,CASE WHEN $10 THEN 'USD' END,
        CASE WHEN $10 THEN 'Kickoff, review, and a written summary with three priorities' END,
        CASE WHEN $10 THEN CURRENT_DATE+7 END,CASE WHEN $10 THEN 1 ELSE 0 END,now()-interval '9 days',now()-interval '1 day') RETURNING id`,
    [provider.id,customer,offering.id,title,index % 2 === 0 ? 'inquiry' : 'proposal',`${title} for our pilot`,
      'We’re preparing a pilot with five participants and would like a practical review before we start.', 'Around $1,200',status,hasQuote]);
    await client.query(`INSERT INTO service_request_messages(request_id,sender_id,kind,body,created_at) VALUES
      ($1,$2,'message','Could you take a look at what we have and suggest a short review plan?',now()-interval '8 days'),
      ($1,$3,'message','Yes. A short call and a written summary should cover the scope you described.',now()-interval '7 days')`,
    [request.id,customer,team.member]);
    if (status === 'completed') {
      await client.query(`INSERT INTO service_reviews(request_id,rating,body) VALUES
        ($1,5,'The summary gave us clear priorities and helped us prepare for the pilot.')`, [request.id]);
    }
  }
}

async function seedSalesExamples(client: PoolClient, { alex }: DemoMembers, teams: DemoTeam[]) {
  const stages = ['Prospect','Contacted','Qualified','Won','Lost'];
  const notes = [
    'Review the team’s current onboarding workflow before reaching out.',
    'Sent a short note about a pilot. Follow up with two proposed dates.',
    'They shared the scope and asked for an estimate for a five-person pilot.',
    'The pilot has been approved. Check in after the first review.',
    'They decided to keep this work in-house for now.'
  ];
  for (const [index, team] of teams.entries()) {
    const stage = index % stages.length;
    await client.query(`INSERT INTO sales_leads(user_id,lead_id,stage,notes,follow_up_at)
      VALUES($1,$2,$3,$4,CASE WHEN $5 THEN now()+($6::int*interval '1 day') END)`,
    [alex,team.member,stages[stage],notes[stage],stage === 1 || stage === 2,index + 2]);
    await client.query(`INSERT INTO sales_accounts(user_id,company_id,watched_at) VALUES($1,$2,CASE WHEN $3 THEN now() END)`,
    [alex,team.company,index % 2 === 0]);
  }
  const lists = ['India pilot leads','International follow-ups','Teams to reconnect with'];
  for (const [index, name] of lists.entries()) {
    const { rows: [list] } = await client.query<Id>('INSERT INTO sales_lists(user_id,name) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING id', [alex,name]);
    if (!list) continue;
    const entries = teams.slice(index * 4,index * 4 + 4);
    await client.query(`INSERT INTO sales_list_leads(list_id,user_id,lead_id) SELECT $1,$2,unnest($3::text[])`,
    [list.id,alex,entries.map((team) => team.member)]);
    await client.query(`INSERT INTO sales_list_accounts(list_id,user_id,company_id) SELECT $1,$2,unnest($3::int[])`,
    [list.id,alex,entries.map((team) => team.company)]);
  }
}

async function seedCampaignsAndAnalytics(client: PoolClient, { alex,maya,jordan }: DemoMembers, teams: DemoTeam[]) {
  const viewers = teams.map(({ member }) => member);
  for (const [index, team] of teams.slice(0, 6).entries()) {
    const variant = (index + Math.floor(index / 3)) % 3;
    const state = ['draft','paused','ended'][variant];
    const objective = ['company','lead','website'][variant];
    const { rows: [campaign] } = await client.query<Id>(`INSERT INTO ad_campaigns(company_id,name,format,headline,body,objective,destination,
        button_label,target_location,target_skills,budget,starts_at,ends_at,state)
      VALUES($1,$2,'Text',$3,$4,$5,$6,$7,$8,$9,500,now()-interval '15 days',
        CASE WHEN $10='ended' THEN now()-interval '2 days' ELSE now()+interval '7 days' END,$10) RETURNING id`,
    [team.company,`Sample campaign: ${team.definition.name} pilot`,`Explore the ${team.definition.name} pilot`,
      team.definition.product,objective,objective === 'website' ? 'https://example.com/pilot' : null,
      objective === 'lead' ? 'Learn more' : 'View details',team.definition.city,team.definition.skills,state]);
    if (state === 'draft') continue;
    await client.query(`INSERT INTO ad_deliveries(id,campaign_id,viewer_id,delivery_day,delivered_at,clicked_at)
      SELECT gen_random_uuid(),$1,viewer,CURRENT_DATE-days,now()-(days*interval '1 day'),
        CASE WHEN (position+days)%4=0 THEN now()-(days*interval '1 day')+interval '10 minutes' END
      FROM unnest($2::text[]) WITH ORDINALITY AS audience(viewer,position) CROSS JOIN generate_series(3,11) days
      WHERE (position+days)%3<>0`, [campaign.id,viewers]);
    await client.query(`UPDATE ad_campaigns SET delivered=(SELECT count(*) FROM ad_deliveries WHERE campaign_id=$1) WHERE id=$1`, [campaign.id]);
    if (objective === 'lead') {
      await client.query(`INSERT INTO ad_leads(campaign_id,member_id,delivery_id,name,email,message,consented_at)
        SELECT DISTINCT ON (d.viewer_id) $1,d.viewer_id,d.id,u.name,u.email,'I’d be interested in a small-team pilot.',d.clicked_at
        FROM ad_deliveries d JOIN "user" u ON u.id=d.viewer_id WHERE d.campaign_id=$1 AND d.clicked_at IS NOT NULL
        ORDER BY d.viewer_id,d.clicked_at DESC LIMIT 4`, [campaign.id]);
    }
  }
  await client.query(`INSERT INTO analytics_profile_activity(subject_id,viewer_id,day,kind)
    SELECT subject,viewer,CURRENT_DATE-days,CASE WHEN (position+days)%4=0 THEN 'search' ELSE 'profile' END
    FROM unnest($1::text[]) subject CROSS JOIN unnest($2::text[]) WITH ORDINALITY AS audience(viewer,position)
    CROSS JOIN generate_series(0,20) days WHERE (position*days+position+days)%5>=3 ON CONFLICT DO NOTHING`,
  [[alex,maya,jordan],viewers]);
  await client.query(`INSERT INTO analytics_company_views(company_id,viewer_id,day)
    SELECT company,viewer,CURRENT_DATE-days FROM unnest($1::int[]) company
    CROSS JOIN unnest($2::text[]) WITH ORDINALITY AS audience(viewer,position)
    CROSS JOIN generate_series(0,20) days WHERE (company+position*days+days)%5>=3 ON CONFLICT DO NOTHING`,
  [teams.map(({ company }) => company),viewers]);
}

async function seedGameHistory(client: PoolClient, { alex }: DemoMembers, teams: DemoTeam[]) {
  const games = ['handoff-order','portfolio-mix','case-of-the-day'] as const;
  const { rows: days } = await client.query<{ day: string }>(`
    SELECT to_char((now() AT TIME ZONE 'UTC')::date-days,'YYYY-MM-DD') AS day
    FROM generate_series(1,7) days ORDER BY days`);
  for (const [index, { day }] of days.entries()) {
    const game = games[index % games.length];
    const daily = createPuzzle(day,game);
    await client.query(`INSERT INTO daily_game_puzzles(day,game,puzzle,solution,reveal) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
    [day,game,daily.puzzle,daily.solution,daily.reveal ?? null]);
    // A day can already have a published puzzle from an earlier app version.
    const { rows: [saved] } = await client.query<{ puzzle: typeof daily.puzzle; solution: string[] }>(
      'SELECT puzzle,solution FROM daily_game_puzzles WHERE day=$1 AND game=$2', [day,game]);
    const result = judgeGuess(saved,saved.solution);
    if (!result.won) continue;
    await client.query(`WITH added AS (
      INSERT INTO daily_game_rounds(user_id,day,game,attempts,status,score)
      SELECT entry,$1,$2,1,'solved',1000 FROM unnest($3::text[]) entry ON CONFLICT DO NOTHING RETURNING user_id
    )
    INSERT INTO daily_game_attempts(user_id,day,game,number,request_id,guess,feedback)
    SELECT user_id,$1,$2,1,gen_random_uuid(),$4,$5 FROM added`,
    [day,game,[alex,teams[index].member,teams[index + 2].member],result.guess,result.feedback]);
  }
}

export async function seedDemoActivity(client: PoolClient, members: DemoMembers, teams: DemoTeam[]) {
  await seedNetworkAndInbox(client,members,teams);
  await seedHiringExamples(client,members,teams);
  await seedLearningExamples(client,members,teams);
  await seedServiceExamples(client,members,teams);
  await seedSalesExamples(client,members,teams);
  await seedCampaignsAndAnalytics(client,members,teams);
  await seedGameHistory(client,members,teams);
  await client.query(`INSERT INTO profile_recommendations(subject_id,author_id,body,visible)
    VALUES($1,$2,'Alex kept our pilot focused and helped the team turn research findings into specific changes.',true),
      ($1,$3,'Alex’s portfolio feedback helped me explain the reasoning behind a difficult decision.',false)`,
  [members.alex,teams[0].member,teams[1].member]);
  await client.query(`INSERT INTO post_reports(post_id,user_id,reason) VALUES($1,$2,'Other')`, [teams[8].post,teams[9].member]);
  await client.query(`INSERT INTO platform_reports(reporter_id,kind,target_id,reason,detail) VALUES
    ($1,'job',$2,'Other','Sample report for testing the listing review queue.'),
    ($1,'company',$3,'Other','Sample report for testing the company review queue.')`,
  [teams[9].member,String(teams[8].jobs[0]),String(teams[8].company)]);
}
