-- migrate:up
-- Cached AI-reasoned notice walkthroughs (#379), keyed by content and prompt version so each MTA notice version is
-- reasoned once on the server and served cleanly to every rider with deterministic graph verification.
CREATE TABLE IF NOT EXISTS core.notice_walks (
  hash           text PRIMARY KEY,
  notice_id      text NOT NULL,
  route          text NOT NULL DEFAULT '',
  prompt_version integer NOT NULL,
  model          text NOT NULL,
  walk_json      jsonb NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  last_used_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notice_walks_notice_id_idx ON core.notice_walks (notice_id);

-- migrate:down
DROP TABLE IF EXISTS core.notice_walks;
