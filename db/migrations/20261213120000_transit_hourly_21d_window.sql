-- migrate:up
-- Narrow marts.transit_segment_hourly from 60 days to 21 days so
-- REFRESH MATERIALIZED VIEW CONCURRENTLY stays well below Octo's 30s
-- statement_timeout (at ~6.67M rows over 60 days it exceeded 30s and
-- halted downstream bus sampling and prediction scoring after Dec 1).
-- Unlimited raw history lives in Octo DuckLake; 21 days keeps three
-- full weekday/Saturday/Sunday schedule cycles for live blending.
DROP MATERIALIZED VIEW IF EXISTS marts.transit_coverage_hourly;
DROP MATERIALIZED VIEW IF EXISTS marts.transit_coverage;
DROP MATERIALIZED VIEW IF EXISTS marts.transit_segment_hourly;

CREATE MATERIALIZED VIEW marts.transit_segment_hourly AS
SELECT
  system, route, coalesce(dir, -1)::smallint AS dir, from_stop, to_stop, kind,
  extract(isodow FROM observed_at AT TIME ZONE 'America/New_York')::smallint AS dow,
  extract(hour FROM observed_at AT TIME ZONE 'America/New_York')::smallint AS hour,
  count(*)::int AS n,
  percentile_cont(0.5) WITHIN GROUP (ORDER BY seconds)::real AS median_s,
  percentile_cont(0.8) WITHIN GROUP (ORDER BY seconds)::real AS p80_s
FROM raw.transit_segment_obs
WHERE observed_at > now() - interval '21 days'
GROUP BY 1, 2, 3, 4, 5, 6, 7, 8;
CREATE UNIQUE INDEX IF NOT EXISTS transit_segment_hourly_key
  ON marts.transit_segment_hourly (system, route, dir, from_stop, to_stop, kind, dow, hour);

CREATE MATERIALIZED VIEW marts.transit_coverage AS
SELECT system, route, sched, band,
  count(*)::int AS segments,
  (count(*) FILTER (WHERE n >= used_min))::int AS used,
  (count(*) FILTER (WHERE n >= 5))::int AS solid,
  sum(n)::int AS samples,
  now() AS refreshed_at
FROM (
  SELECT 'subway' AS system, 3 AS used_min, route,
    (CASE WHEN dow <= 5 THEN 1 ELSE dow END)::smallint AS sched,
    (CASE WHEN hour <= 4 THEN 0 WHEN hour <= 6 THEN 5 WHEN hour <= 9 THEN 7 WHEN hour <= 15 THEN 10 WHEN hour <= 19 THEN 16 ELSE 20 END)::smallint AS band,
    dir, from_stop, to_stop, sum(n) AS n
  FROM marts.transit_segment_hourly WHERE system = 'subway' AND kind = 'travel'
  GROUP BY 3, 4, 5, 6, 7, 8
  UNION ALL
  SELECT 'bus', 2, route,
    (CASE WHEN dow <= 5 THEN 1 ELSE dow END)::smallint,
    (CASE WHEN hour <= 4 THEN 0 WHEN hour <= 6 THEN 5 WHEN hour <= 9 THEN 7 WHEN hour <= 15 THEN 10 WHEN hour <= 19 THEN 16 ELSE 20 END)::smallint,
    dir, from_stop, to_stop, sum(cardinality(samples))
  FROM raw.transit_bus_segment_samples WHERE kind = 'travel'
  GROUP BY 3, 4, 5, 6, 7, 8
) s
GROUP BY system, route, sched, band;
CREATE UNIQUE INDEX IF NOT EXISTS transit_coverage_key
  ON marts.transit_coverage (system, route, sched, band);

CREATE MATERIALIZED VIEW marts.transit_coverage_hourly AS
SELECT system, route, sched, hour,
  count(*)::int AS segments,
  (count(*) FILTER (WHERE n >= 5))::int AS solid,
  (count(*) FILTER (WHERE n >= 8))::int AS enough,
  sum(n)::int AS samples
FROM (
  SELECT 'subway' AS system, route, (CASE WHEN dow <= 5 THEN 1 ELSE dow END)::smallint AS sched, hour, dir, from_stop, to_stop, sum(n) AS n
  FROM marts.transit_segment_hourly WHERE system = 'subway' AND kind = 'travel'
  GROUP BY 2, 3, 4, 5, 6, 7
  UNION ALL
  SELECT 'bus', route, (CASE WHEN dow <= 5 THEN 1 ELSE dow END)::smallint, hour, dir, from_stop, to_stop, sum(cardinality(samples))
  FROM raw.transit_bus_segment_samples WHERE kind = 'travel'
  GROUP BY 2, 3, 4, 5, 6, 7
) s
GROUP BY system, route, sched, hour;
CREATE UNIQUE INDEX IF NOT EXISTS transit_coverage_hourly_key
  ON marts.transit_coverage_hourly (system, route, sched, hour);

-- migrate:down
DROP MATERIALIZED VIEW IF EXISTS marts.transit_coverage_hourly;
DROP MATERIALIZED VIEW IF EXISTS marts.transit_coverage;
DROP MATERIALIZED VIEW IF EXISTS marts.transit_segment_hourly;

CREATE MATERIALIZED VIEW marts.transit_segment_hourly AS
SELECT
  system, route, coalesce(dir, -1)::smallint AS dir, from_stop, to_stop, kind,
  extract(isodow FROM observed_at AT TIME ZONE 'America/New_York')::smallint AS dow,
  extract(hour FROM observed_at AT TIME ZONE 'America/New_York')::smallint AS hour,
  count(*)::int AS n,
  percentile_cont(0.5) WITHIN GROUP (ORDER BY seconds)::real AS median_s,
  percentile_cont(0.8) WITHIN GROUP (ORDER BY seconds)::real AS p80_s
FROM raw.transit_segment_obs
WHERE observed_at > now() - interval '60 days'
GROUP BY 1, 2, 3, 4, 5, 6, 7, 8;
CREATE UNIQUE INDEX IF NOT EXISTS transit_segment_hourly_key
  ON marts.transit_segment_hourly (system, route, dir, from_stop, to_stop, kind, dow, hour);

CREATE MATERIALIZED VIEW marts.transit_coverage AS
SELECT system, route, sched, band,
  count(*)::int AS segments,
  (count(*) FILTER (WHERE n >= used_min))::int AS used,
  (count(*) FILTER (WHERE n >= 5))::int AS solid,
  sum(n)::int AS samples,
  now() AS refreshed_at
FROM (
  SELECT 'subway' AS system, 3 AS used_min, route,
    (CASE WHEN dow <= 5 THEN 1 ELSE dow END)::smallint AS sched,
    (CASE WHEN hour <= 4 THEN 0 WHEN hour <= 6 THEN 5 WHEN hour <= 9 THEN 7 WHEN hour <= 15 THEN 10 WHEN hour <= 19 THEN 16 ELSE 20 END)::smallint AS band,
    dir, from_stop, to_stop, sum(n) AS n
  FROM marts.transit_segment_hourly WHERE system = 'subway' AND kind = 'travel'
  GROUP BY 3, 4, 5, 6, 7, 8
  UNION ALL
  SELECT 'bus', 2, route,
    (CASE WHEN dow <= 5 THEN 1 ELSE dow END)::smallint,
    (CASE WHEN hour <= 4 THEN 0 WHEN hour <= 6 THEN 5 WHEN hour <= 9 THEN 7 WHEN hour <= 15 THEN 10 WHEN hour <= 19 THEN 16 ELSE 20 END)::smallint,
    dir, from_stop, to_stop, sum(cardinality(samples))
  FROM raw.transit_bus_segment_samples WHERE kind = 'travel'
  GROUP BY 3, 4, 5, 6, 7, 8
) s
GROUP BY system, route, sched, band;
CREATE UNIQUE INDEX IF NOT EXISTS transit_coverage_key
  ON marts.transit_coverage (system, route, sched, band);

CREATE MATERIALIZED VIEW marts.transit_coverage_hourly AS
SELECT system, route, sched, hour,
  count(*)::int AS segments,
  (count(*) FILTER (WHERE n >= 5))::int AS solid,
  (count(*) FILTER (WHERE n >= 8))::int AS enough,
  sum(n)::int AS samples
FROM (
  SELECT 'subway' AS system, route, (CASE WHEN dow <= 5 THEN 1 ELSE dow END)::smallint AS sched, hour, dir, from_stop, to_stop, sum(n) AS n
  FROM marts.transit_segment_hourly WHERE system = 'subway' AND kind = 'travel'
  GROUP BY 2, 3, 4, 5, 6, 7
  UNION ALL
  SELECT 'bus', route, (CASE WHEN dow <= 5 THEN 1 ELSE dow END)::smallint, hour, dir, from_stop, to_stop, sum(cardinality(samples))
  FROM raw.transit_bus_segment_samples WHERE kind = 'travel'
  GROUP BY 2, 3, 4, 5, 6, 7
) s
GROUP BY system, route, sched, hour;
CREATE UNIQUE INDEX IF NOT EXISTS transit_coverage_hourly_key
  ON marts.transit_coverage_hourly (system, route, sched, hour);
