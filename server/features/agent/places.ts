/**
 * Landmark and station names win over street-address geocoding. NYC GeoSearch
 * matches tokens, so "Grand Central" can land on "700 Esplanade Gardens Plaza"
 * in Harlem. We check a curated landmark list, then GTFS station names, and
 * only then fall back to GeoSearch (best confidence first).
 */
import type { LngLatTuple } from "../../../src/features/agent/schema";
import type { Station } from "./transit";

interface Landmark { label: string; at: LngLatTuple; aliases: string[] }

export const LANDMARKS: readonly Landmark[] = [
  { label: "Grand Central Terminal", at: [-73.9772, 40.7527], aliases: ["grand central", "grand central terminal", "grand central station", "gct"] },
  { label: "Penn Station", at: [-73.9935, 40.7506], aliases: ["penn station", "penn", "pennsylvania station", "moynihan train hall", "moynihan"] },
  { label: "Port Authority Bus Terminal", at: [-73.9903, 40.7570], aliases: ["port authority", "port authority bus terminal", "pabt"] },
  { label: "Times Square", at: [-73.9855, 40.7580], aliases: ["times square", "times sq", "times sq 42 st"] },
  { label: "Union Square", at: [-73.9903, 40.7359], aliases: ["union square", "union sq"] },
  { label: "Barclays Center", at: [-73.9754, 40.6826], aliases: ["barclays center", "barclays", "barclays centre"] },
  { label: "World Trade Center (Oculus)", at: [-74.0110, 40.7114], aliases: ["world trade center", "wtc", "oculus", "the oculus", "wtc oculus", "one world trade center"] },
  { label: "Columbus Circle", at: [-73.9819, 40.7681], aliases: ["columbus circle"] },
  { label: "Herald Square", at: [-73.9878, 40.7497], aliases: ["herald square", "herald sq"] },
  { label: "Empire State Building", at: [-73.9857, 40.7484], aliases: ["empire state building", "empire state"] },
  { label: "Rockefeller Center", at: [-73.9787, 40.7587], aliases: ["rockefeller center", "rockefeller centre", "30 rock"] },
  { label: "Madison Square Garden", at: [-73.9934, 40.7505], aliases: ["madison square garden", "msg"] },
  { label: "Yankee Stadium", at: [-73.9262, 40.8296], aliases: ["yankee stadium"] },
  { label: "Citi Field", at: [-73.8458, 40.7571], aliases: ["citi field"] },
  { label: "Brooklyn Bridge", at: [-73.9969, 40.7061], aliases: ["brooklyn bridge"] },
  { label: "Central Park", at: [-73.9654, 40.7829], aliases: ["central park"] },
  { label: "Washington Square Park", at: [-73.9973, 40.7308], aliases: ["washington square park", "washington square"] },
  { label: "JFK Airport (Terminal 4)", at: [-73.7824, 40.6437], aliases: ["jfk", "jfk airport", "kennedy airport", "jfk terminal 4", "jfk t4"] },
  { label: "JFK Airport (Terminal 1)", at: [-73.7900, 40.6429], aliases: ["jfk terminal 1", "jfk t1"] },
  { label: "JFK Airport (Terminal 5)", at: [-73.7766, 40.6459], aliases: ["jfk terminal 5", "jfk t5"] },
  { label: "JFK Airport (Terminal 7)", at: [-73.7819, 40.6485], aliases: ["jfk terminal 7", "jfk t7"] },
  { label: "JFK Airport (Terminal 8)", at: [-73.7888, 40.6470], aliases: ["jfk terminal 8", "jfk t8"] },
  { label: "Rockaway Beach (Beach 98 St boardwalk)", at: [-73.8197, 40.5833], aliases: ["rockaway beach", "rockaway beach boardwalk", "the rockaways", "rockaways", "rockaway boardwalk"] },
  { label: "LaGuardia Airport (Terminal B)", at: [-73.8726, 40.7734], aliases: ["laguardia", "lga", "laguardia airport", "lga terminal b", "laguardia terminal b"] },
  { label: "LaGuardia Airport (Terminal A)", at: [-73.8860, 40.7728], aliases: ["laguardia terminal a", "lga terminal a", "marine air terminal"] },
  { label: "LaGuardia Airport (Terminal C)", at: [-73.8648, 40.7706], aliases: ["laguardia terminal c", "lga terminal c"] },
  // Neighbourhoods by name. GeoSearch reads a bare "Flushing" as the venue
  // "Flushing Bay" at LaGuardia, so each sits at its main corner and station.
  { label: "Flushing (Main St and Roosevelt Ave)", at: [-73.8303, 40.7596], aliases: ["flushing", "downtown flushing", "flushing chinatown"] },
  { label: "Jackson Heights (Roosevelt Ave and 74 St)", at: [-73.8913, 40.7468], aliases: ["jackson heights"] },
  { label: "Elmhurst (Broadway and Elmhurst Ave)", at: [-73.8820, 40.7424], aliases: ["elmhurst"] },
  { label: "Corona (Roosevelt Ave and 103 St)", at: [-73.8627, 40.7499], aliases: ["corona"] },
  { label: "Jamaica (Parsons Blvd and Archer Ave)", at: [-73.8010, 40.7022], aliases: ["jamaica", "downtown jamaica"] },
  { label: "Astoria (30 Ave and 31 St)", at: [-73.9216, 40.7668], aliases: ["astoria"] },
  { label: "Long Island City (Court Sq)", at: [-73.9456, 40.7471], aliases: ["long island city", "lic"] },
  { label: "Chinatown (Canal St and Mott St)", at: [-73.9970, 40.7158], aliases: ["chinatown", "manhattan chinatown"] },
  { label: "Koreatown (W 32 St and Broadway)", at: [-73.9867, 40.7479], aliases: ["koreatown", "k town", "ktown"] },
  { label: "Harlem (125 St and Lenox Ave)", at: [-73.9455, 40.8077], aliases: ["harlem"] },
  { label: "Washington Heights (181 St and St Nicholas Ave)", at: [-73.9336, 40.8496], aliases: ["washington heights"] },
  { label: "Downtown Brooklyn (Jay St-MetroTech)", at: [-73.9874, 40.6923], aliases: ["downtown brooklyn"] },
  { label: "Williamsburg (Bedford Ave and N 7 St)", at: [-73.9566, 40.7172], aliases: ["williamsburg"] },
  { label: "Bushwick (Myrtle-Wyckoff Aves)", at: [-73.9122, 40.6995], aliases: ["bushwick"] },
  { label: "Sunset Park (8 Ave and 62 St)", at: [-74.0113, 40.6352], aliases: ["sunset park", "brooklyn chinatown"] },
  { label: "Flatbush (Flatbush Ave and Church Ave)", at: [-73.9586, 40.6509], aliases: ["flatbush"] },
  { label: "Brighton Beach (Brighton Beach Ave)", at: [-73.9614, 40.5777], aliases: ["brighton beach"] },
  { label: "Coney Island (Stillwell Ave)", at: [-73.9811, 40.5773], aliases: ["coney island"] },
];

/** Trailing place words, any number of them: "Fulton Street, Manhattan, NY" ends in two. */
const PLACE_TAIL = /(?:,?\s*\b(?:new york city|new york|nyc|ny|usa|lower manhattan|manhattan|brooklyn|queens|the bronx|bronx|staten island)\b)+[\s,.]*$/;
const BOROUGHS: Array<[RegExp, string]> = [[/manhattan/, "M"], [/brooklyn/, "Bk"], [/queens/, "Q"], [/bronx/, "Bx"], [/staten island/, "SI"]];

/** The borough a place's trailing words name ("Fulton St, Brooklyn" → "Bk"), as the MTA's station list writes it. */
export function boroughOf(text: string): string | null {
  const tail = PLACE_TAIL.exec(text.toLowerCase())?.[0] ?? "";
  return BOROUGHS.find(([re]) => re.test(tail))?.[1] ?? null;
}

/** Lowercase, "&"→"and", drop punctuation, collapse spaces, drop trailing ", Manhattan, NY…". */
export function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(PLACE_TAIL, "")
    .replace(/&/g, " and ")
    .replace(/\bstreet\b/g, "st")
    .replace(/\bsquare\b/g, "sq")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function matchLandmark(text: string): Landmark | null {
  const q = norm(text).replace(/^the /, "");
  return LANDMARKS.find((l) => l.aliases.some((a) => norm(a) === q)) ?? null;
}

const STATION_WORD = / (station|stop|subway station)$/;

/** "86 St (4 5 6 trains)" → the name and the trains; the form a place read-back writes back into the question. */
const TRAINS = /\s*\(([1-7A-Z ]+?) trains?\)/;

/**
 * Exact (normalized) station name match, ignoring a trailing " station". "34 St-Herald Sq" also matches "34 st herald sq".
 * Trains in brackets ("86 St (4 5 6 trains)", from a read-back) pick the one of several same-name stations that serves them,
 * and a borough named at the end ("Fulton St, Brooklyn") picks the one in that borough.
 */
export function matchStation(text: string, stations: Station[]): Station | null {
  const trains = TRAINS.exec(text)?.[1].split(" ").filter(Boolean) ?? [];
  const bare = text.replace(TRAINS, "");
  const borough = boroughOf(bare);
  const named = (q: string) => {
    if (q.length < 3) return null;
    const hits = stations.filter((s) => norm(s.name) === q && trains.every((r) => s.routes.includes(r)) && (!borough || !s.borough || s.borough === borough));
    // Several stations share a name ("59 St" is in Brooklyn and Manhattan): with no borough or train
    // said, Manhattan's. A trip to "59 Street" went to Bay Ridge (2026-11-12).
    return hits.find((s) => s.borough === "M") ?? hits[0] ?? null;
  };
  // "Fulton Street Station, Fulton Street & Broadway, Manhattan": the part before the comma says
  // it is a station, so it is matched alone. Without "station" it may be an address, and is not.
  const head = norm(bare.split(",")[0]);
  return named(norm(bare).replace(STATION_WORD, "")) ?? (STATION_WORD.test(head) ? named(head.replace(STATION_WORD, "")) : null);
}

export interface GeoCandidate { label: string; at: LngLatTuple; confidence: number }

/** Highest confidence wins; GeoSearch's order breaks ties. Below minConfidence, nothing. */
export function bestCandidate(cands: GeoCandidate[], minConfidence = 0.5): GeoCandidate | null {
  let best: GeoCandidate | null = null;
  for (const c of cands) if (c.confidence >= minConfidence && (!best || c.confidence > best.confidence)) best = c;
  return best;
}
