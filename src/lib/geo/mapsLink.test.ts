import { describe, expect, it } from "vitest";
import { googleMapsLink } from "./mapsLink";

const q = (url: string) => new URL(url).searchParams;

describe("googleMapsLink", () => {
  it("searches by name and address, and pins Google's place id when we have it", () => {
    const url = googleMapsLink({ name: "Joju", address: "83-25 Broadway", lon: -73.879222, lat: 40.7407803, placeId: "ChIJ123" });
    expect(url.startsWith("https://www.google.com/maps/search/?")).toBe(true);
    expect(q(url).get("api")).toBe("1");
    expect(q(url).get("query")).toBe("Joju, 83-25 Broadway");
    expect(q(url).get("query_place_id")).toBe("ChIJ123");
  });
  it("without an address searches the name near the point, never bare coordinates", () => {
    const url = googleMapsLink({ name: "Joju", lon: -73.879222, lat: 40.7407803 });
    expect(q(url).get("query")).toBe("Joju near 40.740780,-73.879222");
    expect(q(url).has("query_place_id")).toBe(false);
  });
  it("a public restroom with no real name falls back to the point", () => {
    expect(q(googleMapsLink({ name: "Public restroom", lon: -73.99, lat: 40.75 })).get("query")).toBe("40.750000,-73.990000");
    expect(q(googleMapsLink({ name: "Bryant Park", lon: -73.98, lat: 40.75 })).get("query")).toBe("Bryant Park near 40.750000,-73.980000");
  });
});
