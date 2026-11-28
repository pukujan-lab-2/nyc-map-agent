-- migrate:up
-- Business restroom hours from Google Places (#249; owner, 2026-11-27).
-- Kept in a table of its own so every Google value can be removed in one
-- step (TRUNCATE core.place_toilet_google): the route then falls back to
-- OpenStreetMap's hours alone. One row per core.place_toilets id; refreshed
-- weekly by scripts/ingest.ts (source google-hours) for places
-- OpenStreetMap has no hours for.
--   place_id      Google's place id, null when no nearby place matched
--   opening_hours the hours in OpenStreetMap syntax: weekday rules from
--                 Google's regular hours, then dated rules for the next seven
--                 days from its current hours (holidays included)
--   weekday_text  Google's own "Monday: 10:00 AM – 9:30 PM" lines, for the card
--   fetched_at    when we asked Google; open now is hidden past seven days
CREATE TABLE core.place_toilet_google (
  id             text PRIMARY KEY,
  place_id       text,
  opening_hours  text,
  weekday_text   text,
  fetched_at     timestamptz NOT NULL
);

-- migrate:down
DROP TABLE IF EXISTS core.place_toilet_google;
