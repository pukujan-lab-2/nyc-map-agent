import { cached } from "../../lib/ttlCache";

export type ExternalLevel = "free" | "slow" | "jam" | "unknown";

export interface ExternalTrafficLink {
  id: string;
  name: string;
  speed: number;
  free: number | null;
  ratio: number | null;
  level: ExternalLevel;
  asOf: string;
  coords: Array<[number, number]>;
}

export interface ExternalIncidentResult {
  links: ExternalTrafficLink[];
  features: GeoJSON.Feature[];
}

export const NYC_BBOX = {
  west: -74.26,
  south: 40.49,
  east: -73.70,
  north: 40.92,
} as const;

export const NYC_BUS_CORRIDOR_PROBES: ReadonlyArray<{ id: string; name: string; lat: number; lon: number }> = [
  { id: "tt-2av", name: "2nd Ave (Midtown)", lat: 40.752, lon: -73.971 },
  { id: "tt-5av", name: "5th Ave (Midtown)", lat: 40.755, lon: -73.979 },
  { id: "tt-bdwy-uws", name: "Broadway (Upper West Side)", lat: 40.785, lon: -73.979 },
  { id: "tt-14st", name: "14th St Busway", lat: 40.736, lon: -73.991 },
  { id: "tt-34st", name: "34th St Crosstown", lat: 40.749, lon: -73.987 },
  { id: "tt-125st", name: "125th St (Harlem)", lat: 40.808, lon: -73.948 },
  { id: "tt-flatbush", name: "Flatbush Ave (Brooklyn)", lat: 40.6745, lon: -73.9722 },
  { id: "tt-fulton-bk", name: "Fulton St (Downtown Brooklyn)", lat: 40.684, lon: -73.975 },
  { id: "tt-utica", name: "Utica Ave (Brooklyn)", lat: 40.654, lon: -73.931 },
  { id: "tt-nostrand", name: "Nostrand Ave (Brooklyn)", lat: 40.662, lon: -73.95 },
  { id: "tt-queens-blvd", name: "Queens Blvd (Elmhurst)", lat: 40.732, lon: -73.868 },
  { id: "tt-northern-blvd", name: "Northern Blvd (Jackson Heights)", lat: 40.755, lon: -73.88 },
  { id: "tt-hillside", name: "Hillside Ave (Jamaica)", lat: 40.713, lon: -73.792 },
  { id: "tt-jamaica", name: "Jamaica Ave (Downtown Jamaica)", lat: 40.703, lon: -73.8 },
  { id: "tt-fordham", name: "Fordham Rd (Bronx)", lat: 40.862, lon: -73.897 },
  { id: "tt-concourse", name: "Grand Concourse (Bronx)", lat: 40.842, lon: -73.912 },
];

function text(v: unknown): string {
  return typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";
}

function classifyRatio(ratio: number | null): ExternalLevel {
  if (ratio === null || !Number.isFinite(ratio)) return "unknown";
  return ratio >= 0.75 ? "free" : ratio >= 0.45 ? "slow" : "jam";
}

function inNycBounds(lon: number, lat: number): boolean {
  return (
    Number.isFinite(lon) &&
    Number.isFinite(lat) &&
    lat >= NYC_BBOX.south &&
    lat <= NYC_BBOX.north &&
    lon >= NYC_BBOX.west &&
    lon <= NYC_BBOX.east
  );
}

function extractCoordLine(geom: unknown): Array<[number, number]> {
  if (!geom || typeof geom !== "object") return [];
  const g = geom as { type?: string; coordinates?: unknown };
  if (g.type === "Point" && Array.isArray(g.coordinates) && g.coordinates.length >= 2) {
    const lon = Number(g.coordinates[0]);
    const lat = Number(g.coordinates[1]);
    if (!inNycBounds(lon, lat)) return [];
    // Expand point incidents ~35m east-west so distance checks and line renderers match cleanly.
    return [
      [Number((lon - 0.0003).toFixed(6)), Number(lat.toFixed(6))],
      [Number((lon + 0.0003).toFixed(6)), Number(lat.toFixed(6))],
    ];
  }
  if (g.type === "LineString" && Array.isArray(g.coordinates)) {
    const pts = g.coordinates
      .filter((c): c is [unknown, unknown] => Array.isArray(c) && c.length >= 2)
      .map((c) => [Number(c[0]), Number(c[1])] as [number, number])
      .filter(([lon, lat]) => inNycBounds(lon, lat));
    return pts.length >= 2 ? pts : [];
  }
  if (g.type === "MultiLineString" && Array.isArray(g.coordinates)) {
    for (const part of g.coordinates) {
      if (!Array.isArray(part)) continue;
      const pts = part
        .filter((c): c is [unknown, unknown] => Array.isArray(c) && c.length >= 2)
        .map((c) => [Number(c[0]), Number(c[1])] as [number, number])
        .filter(([lon, lat]) => inNycBounds(lon, lat));
      if (pts.length >= 2) return pts;
    }
  }
  return [];
}

export function parseTomTomIncidents(payload: unknown, asOf = new Date().toISOString()): ExternalIncidentResult {
  const empty: ExternalIncidentResult = { links: [], features: [] };
  if (!payload || typeof payload !== "object") return empty;
  const incidents = (payload as { incidents?: unknown[] }).incidents;
  if (!Array.isArray(incidents)) return empty;

  const links: ExternalTrafficLink[] = [];
  const features: GeoJSON.Feature[] = [];

  for (let i = 0; i < incidents.length; i++) {
    const inc = incidents[i] as {
      geometry?: { type?: string; coordinates?: unknown };
      properties?: {
        iconCategory?: unknown;
        magnitudeOfDelay?: unknown;
        events?: Array<{ description?: unknown }>;
        from?: unknown;
        to?: unknown;
        roadNumbers?: unknown[];
        endTime?: unknown;
      };
    };
    const coords = extractCoordLine(inc?.geometry);
    if (coords.length < 2) continue;

    const props = inc.properties ?? {};
    const icon = Number(props.iconCategory ?? 0);
    const delayMag = Number(props.magnitudeOfDelay ?? 0);
    const desc = text(props.events?.[0]?.description);
    const isClosed = icon === 8 || /\bclosed\b/i.test(desc);
    const isJam = isClosed || delayMag >= 3;
    const isSlow = !isJam && delayMag >= 1;
    if (!isJam && !isSlow) continue;

    const roads = Array.isArray(props.roadNumbers) ? props.roadNumbers.map(text).filter(Boolean).join(", ") : "";
    const fromStr = text(props.from);
    const toStr = text(props.to);
    const span = fromStr && toStr ? `${fromStr} – ${toStr}` : fromStr || toStr;
    const label = [roads, span].filter(Boolean).join(" · ") || desc || "Street traffic delay";
    const level: ExternalLevel = isJam ? "jam" : "slow";
    const ratio = isJam ? 0.25 : 0.55;

    links.push({
      id: `tt-inc-${i}`,
      name: label,
      speed: isJam ? 4 : 10,
      free: 20,
      ratio,
      level,
      asOf,
      coords,
    });

    if (isJam) {
      features.push({
        type: "Feature",
        properties: {
          kind: "closure",
          name: label,
          purpose: desc || (isClosed ? "Road closed" : "Major incident"),
          until: typeof props.endTime === "string" ? props.endTime.slice(0, 10) : "",
        },
        geometry: { type: "LineString", coordinates: coords },
      });
    }
  }

  return { links, features };
}

export function parseTomTomFlowSegment(
  id: string,
  name: string,
  payload: unknown,
  asOf = new Date().toISOString(),
): ExternalTrafficLink | null {
  if (!payload || typeof payload !== "object") return null;
  const seg = (payload as {
    flowSegmentData?: {
      currentSpeed?: unknown;
      freeFlowSpeed?: unknown;
      coordinates?: { coordinate?: Array<{ latitude?: unknown; longitude?: unknown }> };
    };
  }).flowSegmentData;
  if (!seg) return null;

  const speed = Number(seg.currentSpeed);
  const freeRaw = Number(seg.freeFlowSpeed);
  const free = Number.isFinite(freeRaw) && freeRaw > 0 ? freeRaw : null;
  const rawPts = seg.coordinates?.coordinate;
  if (!Number.isFinite(speed) || speed < 0 || !Array.isArray(rawPts)) return null;

  const coords = rawPts
    .map((p) => [Number(p.longitude), Number(p.latitude)] as [number, number])
    .filter(([lon, lat]) => inNycBounds(lon, lat));
  if (coords.length < 2) return null;

  const ratio = free ? Math.min(1.2, speed / free) : null;
  return {
    id,
    name,
    speed: Math.round(speed * 10) / 10,
    free: free !== null ? Math.round(free * 10) / 10 : null,
    ratio,
    level: classifyRatio(ratio),
    asOf,
    coords,
  };
}

export function parseHereFlow(payload: unknown, asOf = new Date().toISOString()): ExternalTrafficLink[] {
  if (!payload || typeof payload !== "object") return [];
  const results = (payload as { results?: unknown[] }).results;
  if (!Array.isArray(results)) return [];

  const links: ExternalTrafficLink[] = [];
  for (let i = 0; i < results.length; i++) {
    const item = results[i] as {
      location?: {
        description?: unknown;
        shape?: { links?: Array<{ points?: Array<{ lat?: unknown; lng?: unknown }> }> };
      };
      currentFlow?: { speed?: unknown; freeFlow?: unknown; traversability?: unknown };
    };
    const shapeLinks = item?.location?.shape?.links;
    if (!Array.isArray(shapeLinks) || !shapeLinks.length) continue;

    const coords: Array<[number, number]> = [];
    for (const sl of shapeLinks) {
      for (const pt of sl.points ?? []) {
        const lon = Number(pt.lng);
        const lat = Number(pt.lat);
        if (inNycBounds(lon, lat)) coords.push([lon, lat]);
      }
    }
    if (coords.length < 2) continue;

    const flow = item.currentFlow ?? {};
    const speedMph = Number(flow.speed ?? -1) * 2.23694;
    const freeMph = Number(flow.freeFlow ?? -1) * 2.23694;
    const closed = text(flow.traversability).toLowerCase() === "closed";
    if (!closed && (!Number.isFinite(speedMph) || speedMph < 0)) continue;

    const free = Number.isFinite(freeMph) && freeMph > 0 ? Math.round(freeMph * 10) / 10 : null;
    const speed = closed ? 0 : Math.round(speedMph * 10) / 10;
    const ratio = closed ? 0.1 : free ? Math.min(1.2, speed / free) : null;

    links.push({
      id: `here-${i}`,
      name: text(item.location?.description) || "NYC Corridor",
      speed,
      free,
      ratio,
      level: classifyRatio(ratio),
      asOf,
      coords,
    });
  }
  return links;
}

export function parseNy511Events(payload: unknown, asOf = new Date().toISOString()): ExternalIncidentResult {
  const empty: ExternalIncidentResult = { links: [], features: [] };
  if (!Array.isArray(payload)) return empty;

  const links: ExternalTrafficLink[] = [];
  const features: GeoJSON.Feature[] = [];

  for (let i = 0; i < payload.length; i++) {
    const ev = payload[i] as {
      ID?: unknown;
      EventType?: unknown;
      RoadwayName?: unknown;
      Description?: unknown;
      Latitude?: unknown;
      Longitude?: unknown;
      PlannedEndDate?: unknown;
      LanesAffected?: unknown;
    };
    const lat = Number(ev?.Latitude);
    const lon = Number(ev?.Longitude);
    if (!inNycBounds(lon, lat)) continue;

    const coords = extractCoordLine({ type: "Point", coordinates: [lon, lat] });
    if (coords.length < 2) continue;

    const evType = text(ev?.EventType).toLowerCase();
    const lanes = text(ev?.LanesAffected).toLowerCase();
    const isMajor =
      evType.includes("closure") ||
      evType.includes("accident") ||
      lanes.includes("all lanes") ||
      lanes.includes("closed");
    const label = [ev?.RoadwayName, ev?.Description].map(text).filter(Boolean).join(": ") || "511NY event";

    links.push({
      id: `ny511-${text(ev?.ID) || String(i)}`,
      name: label,
      speed: isMajor ? 4 : 11,
      free: 20,
      ratio: isMajor ? 0.25 : 0.6,
      level: isMajor ? "jam" : "slow",
      asOf,
      coords,
    });

    if (isMajor) {
      features.push({
        type: "Feature",
        properties: {
          kind: "closure",
          name: label,
          purpose: text(ev?.EventType) || "Incident",
          until: typeof ev?.PlannedEndDate === "string" ? ev.PlannedEndDate.slice(0, 10) : "",
        },
        geometry: { type: "LineString", coordinates: coords },
      });
    }
  }

  return { links, features };
}

async function fetchJsonSafe(url: string): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(12_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

export async function tomtomIncidents(): Promise<ExternalIncidentResult> {
  const key = process.env.TOMTOM_API_KEY?.trim();
  if (!key) return { links: [], features: [] };
  return cached("traffic:tomtom:incidents", 5 * 60_000, async () => {
    try {
      const fields = "{incidents{type,geometry{type,coordinates},properties{iconCategory,magnitudeOfDelay,events{description},from,to,roadNumbers,endTime}}}";
      const q = new URLSearchParams({
        bbox: `${NYC_BBOX.west},${NYC_BBOX.south},${NYC_BBOX.east},${NYC_BBOX.north}`,
        fields,
        language: "en-US",
        key,
      });
      const payload = await fetchJsonSafe(`https://api.tomtom.com/traffic/services/5/incidentDetails?${q}`);
      return parseTomTomIncidents(payload);
    } catch {
      return { links: [], features: [] };
    }
  });
}

export async function tomtomCorridorFlow(): Promise<ExternalTrafficLink[]> {
  const key = process.env.TOMTOM_API_KEY?.trim();
  if (!key) return [];
  return cached("traffic:tomtom:corridors", 15 * 60_000, async () => {
    const out: ExternalTrafficLink[] = [];
    // Poll in batches of 4 so we stay under TomTom's 5 QPS free-tier ceiling.
    for (let i = 0; i < NYC_BUS_CORRIDOR_PROBES.length; i += 4) {
      const batch = NYC_BUS_CORRIDOR_PROBES.slice(i, i + 4);
      const settled = await Promise.all(
        batch.map(async (p) => {
          try {
            const url = `https://api.tomtom.com/traffic/services/4/flowSegmentData/relative0/12/json?point=${p.lat},${p.lon}&unit=MPH&key=${encodeURIComponent(key)}`;
            return parseTomTomFlowSegment(p.id, p.name, await fetchJsonSafe(url));
          } catch {
            return null;
          }
        }),
      );
      for (const link of settled) if (link) out.push(link);
      if (i + 4 < NYC_BUS_CORRIDOR_PROBES.length) await new Promise((r) => setTimeout(r, 250));
    }
    return out;
  });
}

export async function hereTrafficLinks(): Promise<ExternalTrafficLink[]> {
  const key = process.env.HERE_API_KEY?.trim();
  if (!key) return [];
  return cached("traffic:here:flow", 15 * 60_000, async () => {
    try {
      const url = `https://data.traffic.hereapi.com/v7/flow?locationReferencing=shape&in=bbox:-74.05,40.62,-73.80,40.86&apiKey=${encodeURIComponent(key)}`;
      return parseHereFlow(await fetchJsonSafe(url));
    } catch {
      return [];
    }
  });
}

export async function ny511Events(): Promise<ExternalIncidentResult> {
  const key = process.env.NY511_API_KEY?.trim();
  if (!key) return { links: [], features: [] };
  return cached("traffic:ny511:events", 5 * 60_000, async () => {
    try {
      const url = `https://511ny.org/api/getevents?key=${encodeURIComponent(key)}&format=json`;
      return parseNy511Events(await fetchJsonSafe(url));
    } catch {
      return { links: [], features: [] };
    }
  });
}
