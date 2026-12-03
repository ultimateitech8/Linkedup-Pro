import type { PoolClient } from 'pg';
import { demoArticleIdeas, demoDiscussions, demoTeams } from './workspace-seed-data.js';
import { seedDemoActivity } from './workspace-activity-seed.js';

export type DemoMembers = { alex: string; maya: string; jordan: string; priya: string; daniel: string };
type CompanyId = { id: number };
export type DemoTeam = {
  definition: typeof demoTeams[number]; company: number; member: string; owner: string; jobs: number[]; post: number;
};

async function seedTeams(client: PoolClient, members: DemoMembers): Promise<DemoTeam[]> {
  const teams: DemoTeam[] = [];
  const owners = [members.jordan, members.maya, members.alex];
  for (const [index, team] of demoTeams.entries()) {
    const slug = team.name.toLowerCase().replaceAll(' ', '-');
    const member = `demo-workspace-${slug}`;
    const owner = index < 6 ? owners[index % owners.length] : member;
    await client.query(`INSERT INTO "user"(id,name,email,"emailVerified","onboardingStatus","createdAt","updatedAt")
      VALUES($1,$2,$3,true,'complete',now(),now())`, [member,team.member,`workspace.${slug}@example.test`]);
    await client.query(`INSERT INTO profiles(user_id,headline,location,about,skills,discoverable_for_hiring,open_to_collaborate)
      VALUES($1,$2,$3,$4,$5,true,$6)`, [member,`${team.title} at ${team.name}`,team.city,
      `I work on ${team.product[0].toLowerCase() + team.product.slice(1)}. I’m interested in how small teams test ideas and share what they learn.`,
      team.skills,index % 2 === 0]);
    await client.query(`INSERT INTO profile_entries(user_id,kind,title,organization,description,start_month,current)
      VALUES($1,'experience',$2,$3,$4,to_char(CURRENT_DATE - interval '2 years','YYYY-MM'),true)`,
    [member,team.title,team.name,`Leading work on ${team.product[0].toLowerCase() + team.product.slice(1)}.`]);
    const { rows: [company] } = await client.query<CompanyId>(`
      INSERT INTO professional_companies(owner_id,name,description,industry,size,headquarters,workplace,
        tagline,culture,benefits,work_policy,hiring_process,publicly_listed)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,true) RETURNING id`,
    [owner,team.name,`${team.product}. We build with small teams and test changes with the people using our tools.`,
      team.industry,team.size,team.city,team.work,team.product,
      'Teams run short weekly reviews and share written decisions so colleagues can contribute across schedules.',
      'Learning budget, flexible working hours, and dedicated time for team reviews.',
      `${team.work} with scheduled collaboration sessions and clearly documented handoffs.`,
      'An introductory conversation, a practical role discussion, and a final team meeting.']);
    await client.query(`INSERT INTO company_members(company_id,user_id,role) VALUES($1,$2,'admin')`, [company.id,owner]);
    if (index % 2 === 0) await client.query(`INSERT INTO company_followers(company_id,user_id) VALUES($1,$2)`, [company.id,members.alex]);
    if (index % 3 === 0) await client.query(`INSERT INTO company_interest(company_id,user_id) VALUES($1,$2)`, [company.id,members.priya]);
    await client.query(`INSERT INTO company_showcases(company_id,kind,title,description) VALUES($1,'Product',$2,$3)`,
    [company.id,`${team.name} Workspace`,team.product]);
    const jobs: number[] = [];
    const compensation = team.city.includes('India') ? { currency: 'INR', base: 930_000, step: 240_000 } :
      { currency: team.city === 'London, UK' ? 'GBP' : team.city === 'Toronto, Canada' ? 'CAD' : team.city === 'Melbourne, Australia' ? 'AUD' : 'USD',
        base: 72_000, step: 9_000 };
    const modes = [team.work,'Remote','Hybrid'];
    const types = ['Full-time','Contract','Full-time'];
    for (const [position, title] of team.jobs.entries()) {
      const low = compensation.base + compensation.step * position;
      const high = low + compensation.step;
      const salary = new Intl.NumberFormat('en', { style: 'currency', currency: compensation.currency, maximumFractionDigits: 0 });
      const { rows: [job] } = await client.query<CompanyId>(`
        INSERT INTO jobs(owner_id,company_id,title,company,location,work_mode,employment_type,salary,description,color,
          required_skills,experience_level,salary_min,salary_currency,publicly_listed,response_date,screening_questions,created_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,true,CURRENT_DATE+18,$15,now()-($16::int*interval '4 hours'))
        RETURNING id`,
      [owner,company.id,title,team.name,team.city,modes[position],types[position],`${salary.format(low)}–${salary.format(high)}`,
        `Join the team building ${team.product[0].toLowerCase() + team.product.slice(1)}. In this role you’ll agree on priorities, own a practical workstream, and share progress at weekly reviews. Tell us about a project where your work changed an outcome.`,
        ['violet','peach','green'][position],team.skills,['Mid-level','Senior','Entry level'][position],
        low,compensation.currency,['What is one project relevant to this role?'],index * 3 + position]);
      jobs.push(job.id);
    }
    const { rows: [post] } = await client.query<CompanyId>(`INSERT INTO posts(author_id,company_id,body,created_at)
      VALUES($1,$2,$3,now()-($4::int*interval '7 hours')) RETURNING id`,
    [owner,company.id,`We’re looking for a ${team.jobs[0]} in ${team.city}. Our team works on ${team.product[0].toLowerCase() + team.product.slice(1)}. The job page describes our review process and what we’re looking for.`,index + 1]);
    teams.push({ definition: team, company: company.id, member, owner, jobs, post: post.id });
  }
  return teams;
}

async function seedFeed(client: PoolClient, members: DemoMembers, teams: DemoTeam[]) {
  for (const [index, team] of teams.entries()) {
    const peer = teams[(index + 1) % teams.length].member;
    const { rows: [project] } = await client.query<CompanyId>(`INSERT INTO projects(owner_id,title,contribution,verifier_id,verified_at)
      VALUES($1,$2,$3,$4,now()-interval '5 days') RETURNING id`, [team.member,`${team.definition.name} customer pilot`,
      'I scoped the first workflow, ran the pilot with the team, and documented the changes we made after the review.',peer]);
    await client.query(`INSERT INTO company_projects(company_id,project_id,job_id,approved) VALUES($1,$2,$3,true)`,
    [team.company,project.id,team.jobs[0]]);
    const idea = demoArticleIdeas[index];
    const writer = index % 4 === 0 ? members.alex : team.member;
    const { rows: posts } = await client.query<CompanyId>(`INSERT INTO posts(author_id,body,image,shared_job_id,created_at) VALUES
      ($1,$2,$3,NULL,now()-($7::int*interval '2 hours')),
      ($4,$5,NULL,$6,now()-($7::int*interval '9 hours')),
      ($4,$8,NULL,NULL,now()-($7::int*interval '13 hours')) RETURNING id`,
    [writer,`${idea[0]}\n\n${idea[2]}`,index % 3 === 0 ? '/images/workspace.jpg' : null,team.member,
      `Our ${team.definition.jobs[1]} opening at ${team.definition.name} is live. I can share how our team works if you’re exploring the role.`,team.jobs[1],index + 1,
      `We wrapped up the ${team.definition.name} customer pilot. We documented the changes we made during the review and why each one mattered. #WorkInProgress`]);
    await client.query(`INSERT INTO reactions(post_id,user_id,kind) VALUES($1,$2,'like'),($1,$3,'insightful'),($4,$3,'celebrate'),($5,$2,'like')
      ON CONFLICT DO NOTHING`, [posts[0].id,peer,members.priya,team.post,posts[2].id]);
    await client.query(`INSERT INTO comments(post_id,author_id,body) VALUES($1,$2,$3),($4,$5,$6)`,
    [posts[0].id,peer,`${idea[1]} What did you find hardest to explain to the team?`,team.post,members.daniel,'Thanks for outlining the process. This gives people a clearer idea of what to prepare.']);
    await client.query(`INSERT INTO analytics_post_impressions(post_id,viewer_id,day)
      SELECT p.id,viewer,CURRENT_DATE-days FROM posts p
      CROSS JOIN unnest($2::text[]) WITH ORDINALITY AS audience(viewer,position)
      CROSS JOIN generate_series(0,6) days WHERE p.id=ANY($1::int[]) AND viewer<>p.author_id
        AND p.created_at::date<=CURRENT_DATE-days AND (p.id+position+days)%4=0 ON CONFLICT DO NOTHING`,
    [[team.post,...posts.map(({ id }) => id)],teams.map(({ member }) => member)]);
    if (index % 2 === 0) {
      await client.query(`INSERT INTO bookmarks(post_id,user_id) VALUES($1,$2),($3,$2) ON CONFLICT DO NOTHING`,
      [posts[0].id,members.alex,team.post]);
      await client.query(`INSERT INTO saved_jobs(job_id,user_id) VALUES($1,$2),($3,$2) ON CONFLICT DO NOTHING`,
      [team.jobs[0],members.alex,team.jobs[1]]);
    }
  }
}

async function seedCommunity(client: PoolClient, members: DemoMembers, teams: DemoTeam[]) {
  for (const [index, item] of demoDiscussions.entries()) {
    const team = teams[index];
    const host = index < 2 ? members.alex : team.member;
    const invited = teams[index + 1].member;
    const { rows: [group] } = await client.query<CompanyId>(`INSERT INTO professional_groups(owner_id,name,description,industry,location,visibility)
      VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,
    [host,item.name,`A space to compare notes and share practical examples. ${item.prompt}`,item.industry,team.definition.city,index % 4 === 3 ? 'private' : 'public']);
    await client.query(`INSERT INTO group_members(group_id,user_id,membership,role) VALUES
      ($1,$2,'active','admin'),($1,$3,'active','member'),($1,$4,$5,'member') ON CONFLICT DO NOTHING`,
    [group.id,host,invited,members.alex,index % 4 === 3 ? 'invited' : 'active']);
    await client.query(`INSERT INTO posts(author_id,group_id,group_topic,body,created_at) VALUES
      ($1,$3,$4,$5,now()-interval '2 days'),($2,$3,$6,$7,now()-interval '1 day')`,
    [host,invited,group.id,item.topic,item.prompt,`Examples for ${item.name}`,
      'Bring an example from a small project to the next discussion. A short note about the result is just as helpful as a polished case study.']);
    const online = index % 2 === 0;
    const offset = index < 8 ? 3 + index * 4 : -index;
    const { rows: [event] } = await client.query<CompanyId>(`INSERT INTO professional_events(host_id,title,description,category,format,starts_at,ends_at,venue,meeting_url)
      VALUES($1,$2,$3,$4,$5,now()+($6::int*interval '1 day'),now()+($6::int*interval '1 day')+interval '1 hour',$7,$8) RETURNING id`,
    [host,item.topic,`A one-hour session from ${item.name}. ${item.prompt}`,online ? 'Webinar' : 'Meetup',online ? 'online' : 'in-person',offset,
      online ? null : `Community meeting room, ${team.definition.city}`,online ? 'https://example.com/workshop' : null]);
    await client.query(`INSERT INTO event_attendees(event_id,user_id,status) VALUES($1,$2,'registered'),($1,$3,$4)
      ON CONFLICT DO NOTHING`, [event.id,invited,members.alex,index % 3 === 0 ? 'invited' : 'registered']);
    await client.query(`INSERT INTO posts(event_id,author_id,event_topic,body) VALUES($1,$2,$3,$4)`,
    [event.id,host,'Questions for the session',item.prompt]);
  }
}

async function seedPublishing(client: PoolClient, members: DemoMembers, teams: DemoTeam[]) {
  const owners = [members.alex, members.maya, ...teams.slice(1, 4).map((team) => team.member)];
  const newsletters = ['The Practical Portfolio','Systems at Work','Notes from Research','Product Team Notebook','Working in Public'];
  const ids: number[] = [];
  for (const [index, title] of newsletters.entries()) {
    const { rows: [newsletter] } = await client.query<CompanyId>(`INSERT INTO newsletters(owner_id,title,description,cadence,edition_count)
      VALUES($1,$2,$3,'Every two weeks',2) RETURNING id`,
    [owners[index],title,`Two short reads on ${demoArticleIdeas[index][0].toLowerCase()} and related work.`]);
    ids.push(newsletter.id);
    await client.query(`INSERT INTO newsletter_subscriptions(newsletter_id,user_id,subscribed_at)
      SELECT $1,member,now()-interval '6 days' FROM unnest($2::text[]) member WHERE member<>$3 ON CONFLICT DO NOTHING`,
    [newsletter.id,[members.alex, members.priya, teams[index].member],owners[index]]);
  }
  for (const [index, [title, excerpt, lesson]] of demoArticleIdeas.entries()) {
    const newsletter = index < 10 ? ids[index % ids.length] : null;
    const edition = newsletter ? (index < 5 ? 2 : 1) : null;
    const author = newsletter ? owners[index % ids.length] : index === 10 ? members.alex : members.jordan;
    const body = { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: excerpt }] },
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Try this with your team' }] },
      { type: 'paragraph', content: [{ type: 'text', text: lesson }] }
    ] };
    const { rows: [article] } = await client.query<CompanyId>(`INSERT INTO publication_articles
      (author_id,newsletter_id,edition_number,title,excerpt,body,published_at,updated_at)
      VALUES($1,$2,$3,$4,$5,$6,now()-($7::int*interval '1 day'),now()-($7::int*interval '1 day')) RETURNING id`,
    [author,newsletter,edition,title,excerpt,body,index + 1]);
    await client.query(`INSERT INTO article_reads(article_id,user_id) VALUES($1,$2),($1,$3) ON CONFLICT DO NOTHING`,
    [article.id,members.priya,teams[index].member]);
    await client.query(`INSERT INTO analytics_article_views(article_id,viewer_id,day)
      SELECT $1,member,CURRENT_DATE - day FROM unnest($2::text[]) member CROSS JOIN generate_series(0,LEAST($3::int,5)) day ON CONFLICT DO NOTHING`,
    [article.id,[members.priya,teams[index].member,members.jordan],index]);
  }
  await client.query(`INSERT INTO publication_articles(author_id,title,excerpt,body)
    VALUES($1,'A checklist for your next project review','Draft for the next edition.',$2)`,
  [members.alex,{ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'List the decisions you want reviewers to make before sharing the work.' }] }] }]);
}

export async function seedWorkspace(client: PoolClient, members: DemoMembers) {
  const teams = await seedTeams(client, members);
  await seedFeed(client, members, teams);
  await seedCommunity(client, members, teams);
  await seedPublishing(client, members, teams);
  await seedDemoActivity(client, members, teams);
}
