-- migrate:up
-- Promoted ML model registry, distilled adjustment lookups, corridor regime alerts,
-- and elevator survival-analysis estimates produced by ml/transit/.
CREATE TABLE IF NOT EXISTS core.transit_model_versions (
  version_id text NOT NULL,
  system text NOT NULL CHECK (system IN ('subway', 'bus')),
  status text NOT NULL CHECK (status IN ('shadow', 'active', 'rolled_back')),
  train_snapshot_id text NOT NULL,
  eval_snapshot_id text NOT NULL,
  metrics jsonb NOT NULL,
  promoted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (version_id, system)
);
CREATE INDEX IF NOT EXISTS transit_model_versions_active
  ON core.transit_model_versions (system, status, promoted_at DESC);

CREATE TABLE IF NOT EXISTS marts.transit_learned_adjustments (
  version_id text NOT NULL,
  system text NOT NULL CHECK (system IN ('subway', 'bus')),
  route text NOT NULL,
  dir smallint NOT NULL,
  from_stop text NOT NULL,
  to_stop text NOT NULL,
  sched smallint NOT NULL,
  band smallint NOT NULL,
  lead_bucket smallint NOT NULL,
  weight_live real NOT NULL,
  delta_s real NOT NULL,
  p80_spread_s real NOT NULL,
  PRIMARY KEY (version_id, system, route, dir, from_stop, to_stop, sched, band, lead_bucket)
);
CREATE INDEX IF NOT EXISTS transit_learned_adj_lookup
  ON marts.transit_learned_adjustments (version_id, system, route, sched, band);

CREATE TABLE IF NOT EXISTS marts.transit_corridor_status (
  corridor_id text PRIMARY KEY,
  routes text[] NOT NULL,
  status text NOT NULL CHECK (status IN ('normal', 'elevated', 'slow')),
  changepoint_ratio real NOT NULL,
  baseline_ratio real NOT NULL,
  detected_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS marts.transit_elevator_risk (
  equipment_id text PRIMARY KEY,
  station text NOT NULL,
  ada boolean NOT NULL,
  median_repair_h real NOT NULL,
  p80_repair_h real NOT NULL,
  risk_24h real NOT NULL,
  updated_at timestamptz NOT NULL
);

-- migrate:down
DROP TABLE IF EXISTS marts.transit_elevator_risk;
DROP TABLE IF EXISTS marts.transit_corridor_status;
DROP TABLE IF EXISTS marts.transit_learned_adjustments;
DROP TABLE IF EXISTS core.transit_model_versions;
