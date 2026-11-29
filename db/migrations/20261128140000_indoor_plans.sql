-- migrate:up
-- Indoor floor plans for the malls and department stores OpenStreetMap maps
-- room by room (#249): one row per building with at least 20 rooms,
-- corridors or areas on whole levels (server/lib/indoorFloor.ts). A building
-- without that has no row, so the app draws no plan for it.
--   plan  the rooms, corridors and areas as a GeoJSON FeatureCollection,
--         each with its OpenStreetMap level, kind and name
CREATE TABLE core.indoor_plans (
  building_id   text PRIMARY KEY,
  name          text,
  levels        integer[] NOT NULL,
  plan          jsonb NOT NULL,
  refreshed_at  timestamptz NOT NULL DEFAULT now()
);

-- migrate:down
DROP TABLE IF EXISTS core.indoor_plans;
