import { createHash } from "node:crypto";
import { octoQuery } from "../../../api/_lib/octo";
import type { AiNoticeWalk } from "../../../src/features/transit/aiNoticeWalk";
import { AiNoticeWalkSchema } from "./noticeWalkSchema";

/**
 * Persistent cache for validated AI-reasoned notice walks (`core.notice_walks` in Octo Postgres, plus an in-memory map).
 * Follows the resilient backoff pattern of `ClipStore`: if Octo is unconfigured or the migration is not yet applied,
 * reads/writes fall back to in-memory without failing requests.
 */
export type WalkQuery = <T>(sql: string, params?: unknown[]) => Promise<{ rows: T[] }>;

export interface CachedWalk {
  hash: string;
  noticeId: string;
  route: string;
  promptVersion: number;
  model: string;
  walk: AiNoticeWalk;
}

const DB_RETRY_MS = 10 * 60_000;

export const noticeWalkDb = (env = process.env): WalkQuery | null =>
  env.OCTO_API_KEY && env.OCTO_WORKSPACE_ID ? (sql, params) => octoQuery(sql, params, { rowLimit: 100 }) : null;

export function walkHash(noticeId: string, route: string, rawText: string, promptVersion: number): string {
  return createHash("sha256")
    .update(["notice-walk-v1", String(promptVersion), noticeId, route, rawText].join("\u0000"))
    .digest("hex");
}

export class NoticeWalkStore {
  private mem = new Map<string, CachedWalk>();
  private dbDownUntil = 0;

  constructor(private db: WalkQuery | null = null, private now: () => number = Date.now) {}

  private async query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] } | null> {
    if (!this.db || this.now() < this.dbDownUntil) return null;
    try {
      const res = await this.db<T>(sql, params);
      this.dbDownUntil = 0;
      return res;
    } catch {
      this.dbDownUntil = this.now() + DB_RETRY_MS;
      return null;
    }
  }

  peek(hash: string): CachedWalk | null {
    return this.mem.get(hash) ?? null;
  }

  allCached(): CachedWalk[] {
    return [...this.mem.values()];
  }

  async get(hash: string): Promise<CachedWalk | null> {
    const local = this.mem.get(hash);
    if (local) return local;
    const res = await this.query<{
      hash: string;
      notice_id: string;
      route: string;
      prompt_version: number | string;
      model: string;
      walk_json: unknown;
    }>(
      "SELECT hash, notice_id, route, prompt_version, model, walk_json FROM core.notice_walks WHERE hash = $1 LIMIT 1",
      [hash],
    );
    const row = res?.rows[0];
    if (!row) return null;
    const raw = typeof row.walk_json === "string" ? safeJson(row.walk_json) : row.walk_json;
    const parsed = AiNoticeWalkSchema.safeParse(raw);
    if (!parsed.success) return null;
    const item: CachedWalk = {
      hash: row.hash,
      noticeId: row.notice_id,
      route: row.route,
      promptVersion: Number(row.prompt_version),
      model: row.model,
      walk: parsed.data,
    };
    this.mem.set(hash, item);
    void this.query("UPDATE core.notice_walks SET last_used_at = now() WHERE hash = $1", [hash]);
    return item;
  }

  async set(entry: CachedWalk): Promise<void> {
    this.mem.set(entry.hash, entry);
    await this.query(
      `INSERT INTO core.notice_walks (hash, notice_id, route, prompt_version, model, walk_json)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)
       ON CONFLICT (hash) DO UPDATE SET walk_json = EXCLUDED.walk_json, model = EXCLUDED.model, last_used_at = now()`,
      [entry.hash, entry.noticeId, entry.route, entry.promptVersion, entry.model, JSON.stringify(entry.walk)],
    );
  }
}

function safeJson(raw: string): unknown {
  try { return JSON.parse(raw); } catch { return null; }
}
