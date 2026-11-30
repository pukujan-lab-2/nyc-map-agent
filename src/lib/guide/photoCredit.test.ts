import { describe, expect, it } from "vitest";
import { photoCredit } from "./photoCredit";

describe("photo credits on the walk card", () => {
  it("keeps the person and drops the wiki markup", () => {
    // The Chrysler Building's, on the owner's walk on 2026-11-29.
    expect(photoCredit("w:User:Overand derivative work: Overand (talk)")).toBe("Overand");
    expect(photoCredit("User:Alsandro")).toBe("Alsandro");
    expect(photoCredit("Americasroof (talk)")).toBe("Americasroof");
    expect(photoCredit("Nyjockboy2 (talk)Nyjockboy2")).toBe("Nyjockboy2");
    expect(photoCredit("David Shankbone; cropped by Beyond My Ken (talk) 13:28, 30 January 2011 (UTC)")).toBe("David Shankbone");
    expect(photoCredit("Photograph by Mike Peel (www.mikepeel.net).")).toBe("Mike Peel");
    expect(photoCredit("No machine-readable author provided. Aude assumed (based on copyright claims).")).toBe("Aude");
    expect(photoCredit("This photo was taken by participant/team Free Culture NYU as part of the Commons:Wiki Loves Monuments")).toBe("Free Culture NYU");
    expect(photoCredit('User "H0n0r"; his orginal license is used here.')).toBe("H0n0r");
  });
  it("leaves a plain name alone", () => {
    expect(photoCredit("Ryan Browne, Cook+Fox Architects")).toBe("Ryan Browne, Cook+Fox Architects");
    expect(photoCredit("Sam Valadi")).toBe("Sam Valadi");
    expect(photoCredit("")).toBeNull();
  });
});
