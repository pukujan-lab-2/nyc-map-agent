-- migrate:up
-- An answer given at the restroom (the phone's own location within about 25 m)
-- or after arriving only in Street view, which can be a walk from home (#249).
-- Cards count only answers given on site; the others are kept, never shown.
ALTER TABLE core.restroom_answers ADD COLUMN on_site boolean NOT NULL DEFAULT true;

-- migrate:down
ALTER TABLE core.restroom_answers DROP COLUMN IF EXISTS on_site;
