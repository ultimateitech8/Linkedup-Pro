export const learningSchema = `
  ALTER TABLE learning_courses ADD COLUMN IF NOT EXISTS language text NOT NULL DEFAULT 'English';
  ALTER TABLE learning_courses ADD COLUMN IF NOT EXISTS cover_url text NOT NULL DEFAULT '';
  ALTER TABLE learning_courses ADD COLUMN IF NOT EXISTS outcomes text[] NOT NULL DEFAULT '{}';
  ALTER TABLE learning_courses ADD COLUMN IF NOT EXISTS prerequisites text NOT NULL DEFAULT '';
  ALTER TABLE learning_courses ADD COLUMN IF NOT EXISTS previous_version_id integer REFERENCES learning_courses(id) ON DELETE SET NULL;
  ALTER TABLE learning_courses ADD COLUMN IF NOT EXISTS project_brief jsonb;
  ALTER TABLE learning_courses ADD COLUMN IF NOT EXISTS assessment jsonb;
  ALTER TABLE learning_enrollments ADD COLUMN IF NOT EXISTS public_share boolean NOT NULL DEFAULT false;
  CREATE INDEX IF NOT EXISTS learning_published_courses ON learning_courses(published_at DESC,id DESC) WHERE published_at IS NOT NULL;
  CREATE INDEX IF NOT EXISTS learning_previous_version ON learning_courses(previous_version_id) WHERE published_at IS NOT NULL;
  CREATE TABLE IF NOT EXISTS learning_exercise_files (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    course_id integer NOT NULL REFERENCES learning_courses(id) ON DELETE CASCADE,
    filename text NOT NULL,
    content bytea NOT NULL CHECK(octet_length(content) BETWEEN 1 AND 5242880),
    mime text NOT NULL
  );
  CREATE INDEX IF NOT EXISTS learning_exercise_course ON learning_exercise_files(course_id,id);
  CREATE TABLE IF NOT EXISTS learning_lesson_progress (
    user_id text NOT NULL,
    course_id integer NOT NULL,
    lesson integer NOT NULL CHECK (lesson > 0),
    seconds integer NOT NULL DEFAULT 0 CHECK (seconds >= 0),
    opened_at timestamptz,
    completed_at timestamptz,
    PRIMARY KEY(user_id,course_id,lesson),
    FOREIGN KEY(user_id,course_id) REFERENCES learning_enrollments(user_id,course_id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS learning_lesson_activity ON learning_lesson_progress(user_id,completed_at) WHERE completed_at IS NOT NULL;
  CREATE TABLE IF NOT EXISTS learning_lesson_answers (
    user_id text NOT NULL,
    course_id integer NOT NULL,
    lesson integer NOT NULL,
    choice smallint NOT NULL,
    attempts integer NOT NULL DEFAULT 1,
    PRIMARY KEY(user_id,course_id,lesson,choice),
    FOREIGN KEY(user_id,course_id) REFERENCES learning_enrollments(user_id,course_id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS learning_lesson_answers_course ON learning_lesson_answers(course_id,lesson);
  CREATE TABLE IF NOT EXISTS learning_assessment_attempts (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id text NOT NULL,
    course_id integer NOT NULL,
    question_indices integer[] NOT NULL,
    started_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz,
    score smallint CHECK (score BETWEEN 0 AND 100),
    passed boolean,
    result jsonb,
    FOREIGN KEY(user_id,course_id) REFERENCES learning_enrollments(user_id,course_id) ON DELETE CASCADE
  );
  CREATE UNIQUE INDEX IF NOT EXISTS learning_assessment_open_attempt
    ON learning_assessment_attempts(user_id,course_id) WHERE finished_at IS NULL;
  CREATE INDEX IF NOT EXISTS learning_assessment_course ON learning_assessment_attempts(course_id,finished_at);
  CREATE TABLE IF NOT EXISTS learning_notes (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id text NOT NULL,
    course_id integer NOT NULL,
    lesson integer NOT NULL CHECK (lesson > 0),
    seconds integer NOT NULL DEFAULT 0 CHECK (seconds >= 0),
    body text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY(user_id,course_id) REFERENCES learning_enrollments(user_id,course_id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS learning_notes_by_course ON learning_notes(user_id,course_id,lesson,id);
  CREATE TABLE IF NOT EXISTS learning_preferences (
    user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
    career_goal text NOT NULL DEFAULT '',
    weekly_minutes integer NOT NULL DEFAULT 60 CHECK (weekly_minutes BETWEEN 15 AND 600),
    remind boolean NOT NULL DEFAULT false,
    reminded_week date
  );

  ALTER TABLE learning_paths ADD COLUMN IF NOT EXISTS instructor_id text REFERENCES "user"(id) ON DELETE SET NULL;
  ALTER TABLE learning_paths ADD COLUMN IF NOT EXISTS target_role text NOT NULL DEFAULT '';
  ALTER TABLE learning_paths ADD COLUMN IF NOT EXISTS prerequisites text NOT NULL DEFAULT '';
  ALTER TABLE learning_paths ADD COLUMN IF NOT EXISTS launch_track text UNIQUE;
  CREATE TABLE IF NOT EXISTS learning_path_members (
    user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
    path_id integer NOT NULL REFERENCES learning_paths(id) ON DELETE CASCADE,
    followed boolean NOT NULL DEFAULT false,
    certificate_id uuid UNIQUE,
    completed_at timestamptz,
    profile_visible boolean NOT NULL DEFAULT false,
    public_share boolean NOT NULL DEFAULT false,
    PRIMARY KEY(user_id,path_id),
    CHECK ((certificate_id IS NULL) = (completed_at IS NULL))
  );
  CREATE TABLE IF NOT EXISTS learning_submissions (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id text NOT NULL,
    course_id integer NOT NULL,
    work_url text NOT NULL,
    contribution text NOT NULL,
    status text NOT NULL CHECK (status IN ('submitted','changes','resubmitted','approved')),
    revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
    review jsonb,
    reviewed_by text REFERENCES "user"(id) ON DELETE SET NULL,
    reviewed_at timestamptz,
    updated_at timestamptz NOT NULL DEFAULT now(),
    project_id integer UNIQUE REFERENCES projects(id) ON DELETE SET NULL,
    UNIQUE(user_id,course_id),
    FOREIGN KEY(user_id,course_id) REFERENCES learning_enrollments(user_id,course_id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS learning_submission_queue ON learning_submissions(course_id,status,updated_at DESC);
  ALTER TABLE learning_submissions ADD COLUMN IF NOT EXISTS case_study jsonb;
  ALTER TABLE learning_submissions ADD COLUMN IF NOT EXISTS public_share boolean NOT NULL DEFAULT false;
  CREATE TABLE IF NOT EXISTS learning_project_revisions (
    submission_id integer NOT NULL REFERENCES learning_submissions(id) ON DELETE CASCADE,
    revision integer NOT NULL,
    work_url text NOT NULL,
    contribution text NOT NULL,
    case_study jsonb,
    submitted_at timestamptz NOT NULL,
    review jsonb,
    decision text,
    reviewed_at timestamptz,
    PRIMARY KEY(submission_id,revision)
  );
  INSERT INTO learning_project_revisions(submission_id,revision,work_url,contribution,case_study,submitted_at,review,decision,reviewed_at)
    SELECT id,revision,work_url,contribution,case_study,updated_at,
      CASE WHEN status IN ('approved','changes') THEN review END,
      CASE WHEN status IN ('approved','changes') THEN status END,
      CASE WHEN status IN ('approved','changes') THEN reviewed_at END
    FROM learning_submissions ON CONFLICT DO NOTHING;

  CREATE TABLE IF NOT EXISTS learning_discussions (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    course_id integer NOT NULL REFERENCES learning_courses(id) ON DELETE CASCADE,
    lesson integer NOT NULL CHECK (lesson > 0),
    author_id text REFERENCES "user"(id) ON DELETE SET NULL,
    parent_id integer REFERENCES learning_discussions(id) ON DELETE CASCADE,
    body text NOT NULL,
    hidden_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS learning_discussion_lesson ON learning_discussions(course_id,lesson,id DESC);
  CREATE TABLE IF NOT EXISTS learning_discussion_reports (
    entry_id integer NOT NULL REFERENCES learning_discussions(id) ON DELETE CASCADE,
    user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
    reason text NOT NULL,
    PRIMARY KEY(entry_id,user_id)
  );
  CREATE TABLE IF NOT EXISTS learning_ratings (
    user_id text NOT NULL,
    course_id integer NOT NULL,
    stars smallint NOT NULL CHECK (stars BETWEEN 1 AND 5),
    PRIMARY KEY(user_id,course_id),
    FOREIGN KEY(user_id,course_id) REFERENCES learning_enrollments(user_id,course_id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS learning_ratings_by_course ON learning_ratings(course_id);
  CREATE TABLE IF NOT EXISTS learning_office_hours (
    course_id integer NOT NULL REFERENCES learning_courses(id) ON DELETE CASCADE,
    event_id integer NOT NULL REFERENCES professional_events(id) ON DELETE CASCADE,
    PRIMARY KEY(course_id,event_id)
  );
  CREATE TABLE IF NOT EXISTS learning_assignments (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id integer NOT NULL REFERENCES professional_companies(id) ON DELETE CASCADE,
    path_id integer NOT NULL REFERENCES learning_paths(id) ON DELETE CASCADE,
    employee_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
    due_on date NOT NULL,
    assigned_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(company_id,path_id,employee_id)
  );
  CREATE INDEX IF NOT EXISTS learning_assignments_by_employee ON learning_assignments(employee_id,due_on,id);
`;
