-- migrate:up
-- Adds live service/weather condition keys ('normal' | 'wet' | 'alert' | 'wet_alert')
-- to promoted adjustments plus a durable run-by-run retrain audit ledger.
ALTER TABLE marts.transit_learned_adjustments
  ADD COLUMN IF NOT EXISTS condition text NOT NULL DEFAULT 'normal';

ALTER TABLE marts.transit_learned_adjustments
  DROP CONSTRAINT IF EXISTS transit_learned_adj_condition_chk;

ALTER TABLE marts.transit_learned_adjustments
  ADD CONSTRAINT transit_learned_adj_condition_chk
  CHECK (condition IN ('normal', 'wet', 'alert', 'wet_alert'));

ALTER TABLE marts.transit_learned_adjustments
  DROP CONSTRAINT IF EXISTS transit_learned_adjustments_pkey;

ALTER TABLE marts.transit_learned_adjustments
  ADD PRIMARY KEY (version_id, system, route, dir, from_stop, to_stop, sched, band, lead_bucket, condition);

DROP INDEX IF EXISTS marts.transit_learned_adj_lookup;
CREATE INDEX IF NOT EXISTS transit_learned_adj_lookup
  ON marts.transit_learned_adjustments (version_id, system, route, sched, band, condition);

CREATE TABLE IF NOT EXISTS core.transit_retrain_runs (
  run_id text PRIMARY KEY,
  ran_at timestamptz NOT NULL DEFAULT now(),
  train_end_utc timestamptz,
  promoted boolean NOT NULL,
  version_id text,
  subway_eval jsonb,
  bus_eval jsonb,
  seasonal_sources jsonb,
  notes text
);
CREATE INDEX IF NOT EXISTS transit_retrain_runs_ran_at
  ON core.transit_retrain_runs (ran_at DESC);

-- migrate:down
DROP TABLE IF EXISTS core.transit_retrain_runs;

DELETE FROM marts.transit_learned_adjustments WHERE condition <> 'normal';

DROP INDEX IF EXISTS marts.transit_learned_adj_lookup;
ALTER TABLE marts.transit_learned_adjustments
  DROP CONSTRAINT IF EXISTS transit_learned_adjustments_pkey;
ALTER TABLE marts.transit_learned_adjustments
  ADD PRIMARY KEY (version_id, system, route, dir, from_stop, to_stop, sched, band, lead_bucket);
CREATE INDEX IF NOT EXISTS transit_learned_adj_lookup
  ON marts.transit_learned_adjustments (version_id, system, route, sched, band);

ALTER TABLE marts.transit_learned_adjustments
  DROP CONSTRAINT IF EXISTS transit_learned_adj_condition_chk;
ALTER TABLE marts.transit_learned_adjustments
  DROP COLUMN IF EXISTS condition;
