export const jobDeadlineReached = (alias = 'j') => `${alias}.application_deadline < (now() AT TIME ZONE 'UTC')::date`;
export const publishedJobFor = (alias = 'j') => `${alias}.publication_status='published' AND NOT ${alias}.closed AND ${alias}.moderation_hidden_at IS NULL`;
export const openJobFor = (alias = 'j') => `${publishedJobFor(alias)} AND NOT COALESCE(${jobDeadlineReached(alias)},false)`;
export const publishedJob = publishedJobFor();
export const openJob = openJobFor();
