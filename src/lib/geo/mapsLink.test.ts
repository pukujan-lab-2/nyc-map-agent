import { describe, expect, it } from "vitest";
import { formatReverseAddress } from "@/lib/api/geosearch";
import { googleMapsLink } from "./mapsLink";

const q = (url: string) => new URL(url).searchParams;
const JOJU = { name: "Joju", lon: -73.879222, lat: 40.7407803 };

describe("googleMapsLink", () => {
  it("pins Google's place id when we have it", () => {
    const url = googleMapsLink({ ...JOJU, address: "83-25 Broadway, Elmhurst, NY 11373", placeId: "ChIJ123" });
    expect(q(url).get("query_place_id")).toBe("ChIJ123");
    expect(q(url).get("query")).toBe("Joju, 83-25 Broadway, Elmhurst, NY 11373");
  });
  it("else searches the name and street address, the way to the right Joju", () => {
    const url = googleMapsLink({ ...JOJU, address: "83-25 Broadway, Elmhurst, NY 11373" });
    expect(q(url).get("api")).toBe("1");
    expect(q(url).get("query")).toBe("Joju, 83-25 Broadway, Elmhurst, NY 11373");
  });
  it("else a search for the name centred on its door, never 'near' the coordinates (that listed every JoJu)", () => {
    const url = googleMapsLink(JOJU);
    expect(url).toBe("https://www.google.com/maps/search/Joju/@40.740780,-73.879222,19z");
    expect(url).not.toContain("near");
  });
  it("a public restroom with no real name links its address or point", () => {
    expect(q(googleMapsLink({ name: "Public restroom", lon: -73.99, lat: 40.75 })).get("query")).toBe("40.750000,-73.990000");
    expect(q(googleMapsLink({ name: "Restroom", address: "1 Main St, Brooklyn, NY", lon: -73.99, lat: 40.75 })).get("query")).toBe("1 Main St, Brooklyn, NY");
  });
});

describe("formatReverseAddress", () => {
  it("writes Joju's address as Queens writes it", () => {
    expect(formatReverseAddress({ housenumber: "8325", street: "BROADWAY", postalcode: "11373", borough: "Queens", neighbourhood: "Elmhurst" })).toBe("83-25 Broadway, Elmhurst, NY 11373");
    expect(formatReverseAddress({ housenumber: "10215", street: "QUEENS BOULEVARD", postalcode: "11375", borough: "Queens", neighbourhood: "Forest Hills" })).toBe("102-15 Queens Boulevard, Forest Hills, NY 11375");
  });
  it("other boroughs keep their numbers and use their own name", () => {
    expect(formatReverseAddress({ housenumber: "1603", street: "2 AVENUE", postalcode: "10028", borough: "Manhattan" })).toBe("1603 2 Avenue, New York, NY 10028");
    expect(formatReverseAddress({ street: "BROADWAY", borough: "Queens" })).toBeNull();
  });
});
