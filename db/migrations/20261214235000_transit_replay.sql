-- migrate:up
-- One compressed JSON document per route and observer poll. Public vehicles only.
CREATE TABLE IF NOT EXISTS raw.transit_replay (
  system text NOT NULL CHECK (system IN ('subway', 'bus')),
  route text NOT NULL,
  observed_at timestamptz NOT NULL,
  vehicles jsonb NOT NULL CHECK (jsonb_typeof(vehicles) = 'array'),
  PRIMARY KEY (system, route, observed_at)
);
CREATE INDEX IF NOT EXISTS transit_replay_retention ON raw.transit_replay(observed_at);
-- migrate:down
DROP TABLE IF EXISTS raw.transit_replay;
