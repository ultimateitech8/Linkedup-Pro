export const adminOperationsSchema = `
  ALTER TABLE jobs ADD COLUMN IF NOT EXISTS publication_status text NOT NULL DEFAULT 'published'
    CHECK (publication_status IN ('published','pending','changes_requested'));
  ALTER TABLE jobs ADD COLUMN IF NOT EXISTS publication_note text;
  ALTER TABLE jobs ADD COLUMN IF NOT EXISTS review_requested_at timestamptz;
  CREATE INDEX IF NOT EXISTS jobs_pending_publication ON jobs(review_requested_at,id)
    WHERE publication_status='pending' AND NOT closed;

  ALTER TABLE group_reports ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;
  ALTER TABLE learning_discussion_reports ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;
  ALTER TABLE learning_discussion_reports ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
  ALTER TABLE learning_courses ADD COLUMN IF NOT EXISTS moderation_hidden_at timestamptz;
  ALTER TABLE learning_enrollments ADD COLUMN IF NOT EXISTS credential_hidden_at timestamptz;
  ALTER TABLE learning_path_members ADD COLUMN IF NOT EXISTS credential_hidden_at timestamptz;
  ALTER TABLE learning_enrollments ADD COLUMN IF NOT EXISTS enrolled_at timestamptz;
  ALTER TABLE learning_enrollments ALTER COLUMN enrolled_at SET DEFAULT now();
  ALTER TABLE platform_reports DROP CONSTRAINT IF EXISTS platform_reports_allowed_kind;
  ALTER TABLE platform_reports ADD CONSTRAINT platform_reports_allowed_kind
    CHECK (kind IN ('member','job','campaign','company','event','service','course','credential'));

  CREATE TABLE IF NOT EXISTS platform_support_requests (
    id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    member_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
    subject text NOT NULL,
    body text NOT NULL,
    appeal_audit_id int REFERENCES platform_audit(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    resolved_at timestamptz,
    response text,
    UNIQUE(member_id,appeal_audit_id)
  );
  CREATE INDEX IF NOT EXISTS platform_support_by_member ON platform_support_requests(member_id,id DESC);
  CREATE TABLE IF NOT EXISTS platform_appeal_links (
    member_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
    token_hash text UNIQUE NOT NULL,
    expires_at timestamptz NOT NULL,
    sent_at timestamptz NOT NULL DEFAULT now()
  );

  CREATE TABLE IF NOT EXISTS platform_cases (
    key text PRIMARY KEY,
    assignee_id text REFERENCES "user"(id) ON DELETE SET NULL,
    priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal','high','urgent')),
    reopened boolean NOT NULL DEFAULT false,
    version int NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS platform_process_health (
    name text NOT NULL,
    mode text NOT NULL DEFAULT '',
    last_success_at timestamptz,
    last_failure_at timestamptz,
    failure_count int NOT NULL DEFAULT 0,
    PRIMARY KEY(name,mode)
  );

  CREATE TABLE IF NOT EXISTS platform_job_search_visits (
    user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
    day date NOT NULL,
    PRIMARY KEY(user_id,day)
  );

  CREATE OR REPLACE VIEW platform_case_sources AS
  SELECT 'report:'||r.id AS key,'report' AS source,r.kind AS kind,r.target_id AS target_id,
    COALESCE(member.name,job.title,ad.name,company.name,event.title,service.title,course.title,credential_course.title,credential_path.title,'Unavailable item') AS title,
    reporter.name AS reporter,r.reason,r.detail,r.created_at,r.reviewed_at IS NULL AS active
  FROM platform_reports r LEFT JOIN "user" reporter ON reporter.id=r.reporter_id
  LEFT JOIN "user" member ON r.kind='member' AND member.id=r.target_id
  LEFT JOIN jobs job ON r.kind='job' AND job.id::text=r.target_id
  LEFT JOIN ad_campaigns ad ON r.kind='campaign' AND ad.id::text=r.target_id
  LEFT JOIN professional_companies company ON r.kind='company' AND company.id::text=r.target_id
  LEFT JOIN professional_events event ON r.kind='event' AND event.id::text=r.target_id
  LEFT JOIN service_offerings service ON r.kind='service' AND service.id::text=r.target_id
  LEFT JOIN learning_courses course ON r.kind='course' AND course.id::text=r.target_id
  LEFT JOIN learning_enrollments credential ON r.kind='credential' AND credential.certificate_id::text=r.target_id
  LEFT JOIN learning_courses credential_course ON credential_course.id=credential.course_id
  LEFT JOIN learning_path_members path_member ON r.kind='credential' AND path_member.certificate_id::text=r.target_id
  LEFT JOIN learning_paths credential_path ON credential_path.id=path_member.path_id
  UNION ALL
  SELECT 'post:'||p.id,'post','post',p.id::text,'Reported post',u.name,
    string_agg(DISTINCT r.reason,', '),left(p.body,2800),COALESCE(min(r.created_at) FILTER (WHERE r.reviewed_at IS NULL),min(r.created_at)),
    p.hidden_at IS NULL AND bool_or(r.reviewed_at IS NULL)
  FROM post_reports r JOIN posts p ON p.id=r.post_id LEFT JOIN "user" u ON u.id=p.author_id GROUP BY p.id,u.name
  UNION ALL
  SELECT 'message:'||m.id,'message','message',m.id::text,'Reported message',m.sender_name,
    m.reason,concat_ws(E'\\n',m.excerpt,m.filename),m.created_at,m.reviewed_at IS NULL FROM message_reports m
  UNION ALL
  SELECT 'claim:'||r.id,'claim','company',r.id::text,c.name,u.name,'Ownership claim',
    concat_ws(E'\\n',r.website,r.explanation),COALESCE(r.proof_at,r.requested_at),r.status='review'
  FROM company_ownership_claims r JOIN professional_companies c ON c.id=r.company_id
  LEFT JOIN "user" u ON u.id=r.claimant_id WHERE r.proof_at IS NOT NULL
  UNION ALL
  SELECT 'campaign:'||a.id,'campaign','campaign',a.id::text,a.name,c.name,'Campaign approval',
    concat_ws(E'\\n',a.headline,CASE WHEN a.format='Sponsored post' THEN left(p.body,1400) ELSE a.body END,a.destination),
    a.created_at,a.review_status='pending' AND a.state='active'
  FROM ad_campaigns a JOIN professional_companies c ON c.id=a.company_id LEFT JOIN posts p ON p.id=a.post_id
  UNION ALL
  SELECT 'job:'||j.id,'job','job',j.id::text,j.title,COALESCE(c.name,j.company),'Job publication review',
    concat_ws(E'\\n',j.location,j.work_mode,j.salary,j.apply_url,left(j.description,4000)),j.review_requested_at,
    j.publication_status='pending' AND NOT j.closed
  FROM jobs j LEFT JOIN professional_companies c ON c.id=j.company_id WHERE j.review_requested_at IS NOT NULL
  UNION ALL
  SELECT 'group:'||g.id,'group','group',g.id::text,g.name,NULL,string_agg(DISTINCT r.reason,', '),g.description,
    COALESCE(min(r.created_at) FILTER (WHERE r.reviewed_at IS NULL),min(r.created_at)),bool_or(r.reviewed_at IS NULL)
  FROM group_reports r JOIN professional_groups g ON g.id=r.group_id GROUP BY g.id
  UNION ALL
  SELECT 'discussion:'||d.id,'discussion','discussion',d.id::text,c.title,u.name,string_agg(DISTINCT r.reason,', '),left(d.body,2800),
    COALESCE(min(r.created_at) FILTER (WHERE r.reviewed_at IS NULL),min(r.created_at)),bool_or(r.reviewed_at IS NULL)
  FROM learning_discussion_reports r JOIN learning_discussions d ON d.id=r.entry_id
  JOIN learning_courses c ON c.id=d.course_id LEFT JOIN "user" u ON u.id=d.author_id GROUP BY d.id,c.title,u.name
  UNION ALL
  SELECT 'support:'||s.id,'support',CASE WHEN s.appeal_audit_id IS NULL THEN 'ticket' ELSE 'appeal' END,s.id::text,s.subject,u.name,
    CASE WHEN s.appeal_audit_id IS NULL THEN 'Support request' ELSE 'Appeal against '||a.action END,
    concat_ws(E'\\n',s.body,a.reason),s.created_at,s.resolved_at IS NULL
  FROM platform_support_requests s JOIN "user" u ON u.id=s.member_id LEFT JOIN platform_audit a ON a.id=s.appeal_audit_id;
  CREATE INDEX IF NOT EXISTS platform_audit_case_timeline ON platform_audit(target_id,id DESC) WHERE target_type='case';
`;
