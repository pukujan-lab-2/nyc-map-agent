import { afterEach, describe, expect, it, vi } from "vitest";
import { trafficNear } from "../transit/conditions";
import {
  hereTrafficLinks,
  ny511Events,
  NYC_BUS_CORRIDOR_PROBES,
  parseHereFlow,
  parseNy511Events,
  parseTomTomFlowSegment,
  parseTomTomIncidents,
  tomtomCorridorFlow,
  tomtomIncidents,
} from "./externalTraffic";

describe("externalTraffic", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("parses TomTom Incidents v5 LineString and Point events and allows 80m bus matching", () => {
    const res = parseTomTomIncidents(
      {
        incidents: [
          {
            geometry: {
              type: "LineString",
              coordinates: [
                [-73.9722, 40.674],
                [-73.9722, 40.675],
              ],
            },
            properties: {
              iconCategory: 8,
              magnitudeOfDelay: 4,
              roadNumbers: ["Flatbush Ave"],
              from: "7th Ave",
              to: "Plaza St",
              endTime: "2026-12-14T18:00:00Z",
              events: [{ description: "Closed due to water main work" }],
            },
          },
          {
            geometry: { type: "Point", coordinates: [-73.868, 40.732] },
            properties: {
              iconCategory: 6,
              magnitudeOfDelay: 1,
              from: "Queens Blvd",
              to: "Woodhaven Blvd",
              events: [{ description: "Slow traffic" }],
            },
          },
          {
            geometry: { type: "Point", coordinates: [-74.1, 40.7] },
            properties: { iconCategory: 6, magnitudeOfDelay: 0, events: [{ description: "Info" }] },
          },
        ],
      },
      "2026-12-14T06:00:00Z",
    );

    expect(res.links).toHaveLength(2);
    expect(res.links[0]?.level).toBe("jam");
    expect(res.links[1]?.level).toBe("slow");
    expect(res.features).toHaveLength(1);
    expect(res.features[0]?.properties?.kind).toBe("closure");
    // Point incident expanded to a short segment matches a bus stop 20m away
    expect(trafficNear(res.links, -73.8682, 40.732)).toBe(1);
    expect(trafficNear(res.links, -73.9723, 40.6745)).toBe(2);
  });

  it("parses TomTom Flow Segment v4 MPH readings on major bus corridors", () => {
    const link = parseTomTomFlowSegment(
      "tt-flatbush",
      "Flatbush Ave",
      {
        flowSegmentData: {
          currentSpeed: 8,
          freeFlowSpeed: 20,
          coordinates: {
            coordinate: [
              { latitude: 40.674, longitude: -73.972 },
              { latitude: 40.676, longitude: -73.973 },
            ],
          },
        },
      },
      "2026-12-14T06:00:00Z",
    );

    expect(link).not.toBeNull();
    expect(link?.level).toBe("jam");
    expect(link?.speed).toBe(8);
    expect(link?.free).toBe(20);
    expect(link?.coords).toEqual([
      [-73.972, 40.674],
      [-73.973, 40.676],
    ]);
    expect(NYC_BUS_CORRIDOR_PROBES.length).toBeGreaterThanOrEqual(16);
  });

  it("parses HERE v7 flow and filters 511NY events cleanly to NYC bounds", () => {
    const here = parseHereFlow({
      results: [
        {
          location: {
            description: "2nd Ave",
            shape: {
              links: [
                {
                  points: [
                    { lat: 40.751, lng: -73.971 },
                    { lat: 40.753, lng: -73.97 },
                  ],
                },
              ],
            },
          },
          currentFlow: { speed: 5.0, freeFlow: 9.0, traversability: "open" },
        },
      ],
    });
    expect(here).toHaveLength(1);
    expect(here[0]?.level).toBe("slow");

    const ny = parseNy511Events([
      {
        ID: "nyc-1",
        EventType: "Accident",
        RoadwayName: "Northern Blvd",
        Description: "Right lane blocked",
        Latitude: 40.755,
        Longitude: -73.88,
      },
      {
        ID: "upstate-1",
        EventType: "Accident",
        RoadwayName: "I-90",
        Latitude: 42.65,
        Longitude: -73.75,
      },
    ]);
    expect(ny.links).toHaveLength(1);
    expect(ny.links[0]?.level).toBe("jam");
    expect(ny.features).toHaveLength(1);
  });

  it("returns empty safely when external API keys are unset", async () => {
    vi.stubEnv("TOMTOM_API_KEY", "");
    vi.stubEnv("HERE_API_KEY", "");
    vi.stubEnv("NY511_API_KEY", "");
    expect(await tomtomIncidents()).toEqual({ links: [], features: [] });
    expect(await tomtomCorridorFlow()).toEqual([]);
    expect(await hereTrafficLinks()).toEqual([]);
    expect(await ny511Events()).toEqual({ links: [], features: [] });
  });
});
