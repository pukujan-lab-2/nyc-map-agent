-- migrate:up
-- Which floor a restroom is on and what it is inside or near (#249), worked
-- out from OpenStreetMap at ingest (server/lib/indoorFloor.ts): the level,
-- a label such as "Level 2", the named mall or department store around it,
-- "the food court" when one is on the same floor close by, and, for a
-- building with more than one floor, its floors and outline. Null when
-- OpenStreetMap says nothing; a floor is never guessed.
ALTER TABLE core.osm_toilets ADD COLUMN floor jsonb;
ALTER TABLE core.place_toilets ADD COLUMN floor jsonb;
-- Google's "located in" (the place's containing place), kept with the rest of
-- Google's values so TRUNCATE core.place_toilet_google still removes them all.
ALTER TABLE core.place_toilet_google ADD COLUMN located_in text;

-- migrate:down
ALTER TABLE core.place_toilet_google DROP COLUMN IF EXISTS located_in;
ALTER TABLE core.place_toilets DROP COLUMN IF EXISTS floor;
ALTER TABLE core.osm_toilets DROP COLUMN IF EXISTS floor;
