import { useQuery } from "@tanstack/react-query";
import type { AiNoticeWalk } from "./aiNoticeWalk";

const BASE = (import.meta.env.VITE_API_BASE ?? "").replace(/\/$/, "");

export function useAiWalk(qs: string): AiNoticeWalk | null {
  const { data } = useQuery<AiNoticeWalk | null>({
    queryKey: ["ai-walk", qs],
    enabled: Boolean(qs) && !import.meta.env.VITE_E2E,
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: async ({ signal }) => {
      try {
        const res = await fetch(`${BASE}/api/v1/transit-notices/walk?${qs}`, { signal });
        if (!res.ok) return null;
        const w = ((await res.json()) as { walk?: AiNoticeWalk | null }).walk;
        return w?.version === 1 && Array.isArray(w.overview) ? w : null;
      } catch {
        return null;
      }
    },
  });
  return data ?? null;
}
