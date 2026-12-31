SELECT count(*) FILTER (WHERE status = 'completed') AS completed,
       round(extract(epoch FROM max(updated_at) - min(created_at))::numeric, 1) AS seconds,
       round(count(*) / extract(epoch FROM max(updated_at) - min(created_at))::numeric, 1) AS jobs_per_sec
FROM jobs;