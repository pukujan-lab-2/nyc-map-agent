-- migrate:up
-- The reminder after a restroom walk (owner, 2026-11-30) can say the place has no restroom at all, and,
-- after "Used it", that staff let them in without buying anything (#249).
ALTER TABLE core.restroom_answers DROP CONSTRAINT IF EXISTS restroom_answers_problem_check;
ALTER TABLE core.restroom_answers ADD CONSTRAINT restroom_answers_problem_check
  CHECK (problem IN ('closed', 'customers_only', 'out_of_order', 'not_found', 'no_restroom'));
ALTER TABLE core.restroom_answers ADD COLUMN staff_let_in boolean;

-- migrate:down
ALTER TABLE core.restroom_answers DROP COLUMN IF EXISTS staff_let_in;
UPDATE core.restroom_answers SET problem = NULL WHERE problem = 'no_restroom';
ALTER TABLE core.restroom_answers DROP CONSTRAINT IF EXISTS restroom_answers_problem_check;
ALTER TABLE core.restroom_answers ADD CONSTRAINT restroom_answers_problem_check
  CHECK (problem IN ('closed', 'customers_only', 'out_of_order', 'not_found'));
