import { z } from "zod";
import { fail, json } from "../../../api/_lib/http";
import {
  loadActiveHazards,
  type FloodSensor,
  type HazardAlert,
  type Hazards,
} from "../../lib/floodHazards";

/**
 * GET /api/hazards : NWS active alerts that touch NYC (flood, flash flood,
 * coastal flood, heat, wind, winter storm, air quality) with their polygons or
 * forecast-zone shapes, plus FloodNet NYC street flood sensors that read water
 * right now. Cached ~5 min. `?mock=1` returns a fixed sample for QA.
 */
export type { FloodSensor, HazardAlert, Hazards };

function mock(): Hazards {
  return {
    mock: true,
    alerts: [
      {
        id: "mock-ffw",
        event: "Flash Flood Warning",
        headline: "Flash Flood Warning issued for Brooklyn and Queens (sample data)",
        severity: "Severe",
        ends: new Date(Date.now() + 3 * 3600_000).toISOString(),
        zones: ["NYZ075", "NYZ076"],
        geometry: {
          type: "Polygon",
          coordinates: [[[-74.0, 40.66], [-73.9, 40.66], [-73.88, 40.72], [-73.96, 40.74], [-74.0, 40.66]]],
        },
      },
    ],
    sensors: [
      { id: "mock-1", name: "BK - Atlantic Ave/Nevins St", lon: -73.9817, lat: 40.6858, depthMm: 140 },
      { id: "mock-2", name: "BK - 3rd Ave/Union St", lon: -73.9853, lat: 40.6779, depthMm: 60 },
      { id: "mock-3", name: "M - Delancey St/Clinton St", lon: -73.9866, lat: 40.7182, depthMm: 35 },
    ],
  };
}

/** `?mock=1` serves a fixed sample so QA can see every hazard visual. */
export const Query = z.object({ mock: z.enum(["1"]).optional() });

export async function GET(request: Request): Promise<Response> {
  if (new URL(request.url).searchParams.get("mock") === "1") return json(mock(), { maxAge: 60 });
  try {
    const body = await loadActiveHazards();
    return json(body, { maxAge: 300, browserMaxAge: 120 });
  } catch (err) {
    return fail(err);
  }
}
