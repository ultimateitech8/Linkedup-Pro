import { db } from './database.js';

export async function recordOperation(name:string,mode:string,success:boolean) {
  try {
    await db.query(`INSERT INTO platform_process_health(name,mode,last_success_at,last_failure_at,failure_count)
      VALUES($1,$2,CASE WHEN $3 THEN now() END,CASE WHEN NOT $3 THEN now() END,CASE WHEN $3 THEN 0 ELSE 1 END)
      ON CONFLICT(name,mode) DO UPDATE SET
        last_success_at=COALESCE(EXCLUDED.last_success_at,platform_process_health.last_success_at),
        last_failure_at=COALESCE(EXCLUDED.last_failure_at,platform_process_health.last_failure_at),
        failure_count=platform_process_health.failure_count+EXCLUDED.failure_count`,[name,mode,success]);
  } catch {
    console.error('Could not record platform health.');
  }
}

export async function monitorOperation<T>(name:string, mode:string, operation:() => Promise<T>) {
  try {
    const result = await operation();
    await recordOperation(name,mode,true);
    return result;
  } catch (error) {
    await recordOperation(name,mode,false);
    throw error;
  }
}

export async function platformHealth() {
  const [processes,funnels] = await Promise.all([
    db.query(`SELECT name,mode,last_success_at AS "lastSuccessAt",last_failure_at AS "lastFailureAt",failure_count AS failures
      FROM platform_process_health ORDER BY name,mode`),
    db.query(`WITH signups AS (
      SELECT "onboardingStatus" FROM "user" WHERE "createdAt">=now()-interval '30 days'
    ), searchers AS (
      SELECT user_id,min(day) AS first_search FROM platform_job_search_visits
      WHERE day>=(now() AT TIME ZONE 'UTC')::date-29 GROUP BY user_id
    ), enrollments AS (
      SELECT completed_at FROM learning_enrollments WHERE enrolled_at>=now()-interval '30 days'
    ) SELECT (SELECT count(*)::int FROM signups) AS signups,
      (SELECT count(*)::int FROM signups WHERE "onboardingStatus"='complete') AS activated,
      (SELECT count(*)::int FROM searchers) AS searchers,
      (SELECT count(*)::int FROM searchers s WHERE EXISTS (SELECT 1 FROM applications a
        WHERE a.user_id=s.user_id AND a.created_at>=s.first_search::timestamp AT TIME ZONE 'UTC')) AS applicants,
      (SELECT count(*)::int FROM enrollments) AS enrollments,
      (SELECT count(*)::int FROM enrollments WHERE completed_at IS NOT NULL) AS completed,
      (SELECT count(*)::int FROM scheduled_feed_posts WHERE publish_at<now()-interval '5 minutes') AS "overduePosts"`)
  ]);
  return { processes:processes.rows,metrics:funnels.rows[0] };
}
