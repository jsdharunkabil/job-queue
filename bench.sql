TRUNCATE jobs;
INSERT INTO jobs (type, payload)
SELECT 'send_email', jsonb_build_object('to', 'user' || g || '@example.com', 'delayMs', 100)
FROM generate_series(1, 400) AS g;