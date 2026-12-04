import type { PoolClient } from 'pg';

export async function seedServices(client: PoolClient, members: { maya: string; jordan: string; daniel: string }) {
  const { rows: [maya, jordan, daniel] } = await client.query<{ id: number }>(`
    INSERT INTO service_providers(owner_id,headline,about,work_mode,location) VALUES
    ($1,'Design systems and product design','I help small product teams organize UI components, make accessible choices, and document the patterns they use every day.','Both','Brooklyn, NY'),
    ($2,'Product strategy for founders','I work with founders to choose what to build next, plan early experiments, and make decisions with the evidence they have.','Remote','San Francisco, CA'),
    ($3,'Brand design and creative direction','I help early-stage teams define a visual identity, from the first brief to practical brand guidelines.','Both','Chicago, IL')
    RETURNING id`, [members.maya, members.jordan, members.daniel]);
  await client.query(`
    INSERT INTO service_offerings(provider_id,title,description,category,pricing_note) VALUES
    ($1,'Design system audit','Review your component library and receive a prioritized report with accessibility fixes and opportunities to consolidate patterns.','Design','Fixed quote after scoping'),
    ($2,'Roadmap planning session','Bring an early product roadmap and leave with a shortlist of experiments, decision criteria, and next steps.','Business consulting','One 90-minute session'),
    ($3,'Brand identity workshop','Define your audience, review visual references, and agree on a creative direction for your brand.','Design','Available for small teams'),
    ($1,'Portfolio case study review','Get practical feedback on one design case study, including the decisions it explains and the evidence it shows.','Career coaching','One 45-minute session')`,
  [maya.id, jordan.id, daniel.id]);
}

export async function seedServiceDiscovery(client: PoolClient, members: { alex: string; maya: string; jordan: string; daniel: string }) {
  const samples = [
    { owner: members.maya, listing: 'Design system audit', price: 2_500_000, days: 7,
      title: 'Sample case study: Component library audit', summary: 'A demonstration of how to document accessibility findings and organize duplicated components.',
      outcome: 'The sample deliverable is a prioritized list of fixes and an inventory of reusable components.' },
    { owner: members.jordan, listing: 'Roadmap planning session', price: 1_200_000, days: 3,
      title: 'Sample case study: Prioritizing early experiments', summary: 'A demonstration of how a product team can compare initial ideas with a consistent set of decision criteria.',
      outcome: 'The sample deliverable includes shortlisted experiments and the evidence needed to revisit each decision.' },
    { owner: members.daniel, listing: 'Brand identity workshop', price: 1_800_000, days: 5,
      title: 'Sample case study: Creative direction workshop', summary: 'A demonstration of documenting an audience, visual references, and design questions before creating a brand identity.',
      outcome: 'The sample deliverable is a creative brief that the client can review before production.' }
  ];
  for (const sample of samples) {
    const { rows: [listing] } = await client.query<{ id: number; provider_id: number }>(`SELECT o.id,o.provider_id
      FROM service_offerings o JOIN service_providers p ON p.id=o.provider_id
      WHERE p.owner_id=$1 AND o.title=$2 AND o.active ORDER BY o.id LIMIT 1`, [sample.owner,sample.listing]);
    if (!listing) continue;
    await client.query(`UPDATE service_offerings SET starting_price=$2,price_currency='INR',delivery_days=$3
      WHERE id=$1 AND starting_price IS NULL AND price_currency IS NULL AND delivery_days IS NULL`, [listing.id,sample.price,sample.days]);
    await client.query(`INSERT INTO service_case_studies(provider_id,offering_id,title,summary,outcome)
      SELECT $1,$2,$3,$4,$5 WHERE NOT EXISTS (SELECT 1 FROM service_case_studies WHERE provider_id=$1 AND offering_id=$2)`,
    [listing.provider_id,listing.id,sample.title,sample.summary,sample.outcome]);
  }
  await client.query(`INSERT INTO service_project_briefs(client_id,client_key,title,description,category,budget,currency,deadline)
    SELECT $1,gen_random_uuid(),'Demo brief: Audit a product component library',
      'Sample project brief for exploring LinkedUp Services. Review our interface components and prepare a short list of accessibility and consistency improvements.',
      'Design',3000000,'INR',CURRENT_DATE+21
    WHERE NOT EXISTS (SELECT 1 FROM service_project_briefs WHERE client_id=$1
      AND title='Demo brief: Audit a product component library')`, [members.alex]);
}
