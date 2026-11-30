import { describe, expect, it } from "vitest";
import { atlasCell, FACADE_CATEGORIES, facadeCategory } from "./storefrontCategory";

describe("storefront facades", () => {
  it("maps OSM tags to the ten categories", () => {
    expect(facadeCategory("restaurant", "food")).toBe("restaurant");
    expect(facadeCategory("cafe", "food")).toBe("cafe");
    expect(facadeCategory("convenience", "shop")).toBe("deli");
    expect(facadeCategory("pharmacy", "health")).toBe("pharmacy");
    expect(facadeCategory("bank", "money")).toBe("bank");
    expect(facadeCategory("clothes", "shop")).toBe("clothing");
    expect(facadeCategory("supermarket", "shop")).toBe("supermarket");
    expect(facadeCategory("department_store", "shop")).toBe("mall");
    expect(facadeCategory("pub", "food")).toBe("bar");
    expect(facadeCategory("hardware", "shop")).toBe("generic");
    expect(facadeCategory(undefined, "mall")).toBe("mall");
  });
  it("never gives a shop another kind's symbols (owner, Broadway in Elmhurst, 2026-11-29)", () => {
    // Eyeglass Factory on Broadway is an optician: no pharmacy cross, no shelves of boxes.
    expect(facadeCategory("optician", "shop")).toBe("generic");
    expect(facadeCategory("optician", "health")).toBe("generic");
    for (const kind of ["dentist", "clinic", "doctors", "hospital"]) expect(facadeCategory(kind, "health")).toBe("generic");
    for (const kind of ["beauty", "hairdresser", "cosmetics", "jewelry", "gift", "shoes"]) expect(facadeCategory(kind, "shop")).toBe("generic");
    for (const kind of ["atm", "money_lender", "payday_loan"]) expect(facadeCategory(kind, "money")).toBe("generic");
    expect(facadeCategory("seafood", "food")).toBe("generic");
    expect(facadeCategory("alcohol", "shop")).toBe("generic");
    expect(facadeCategory("butcher", "shop")).toBe("generic");
    expect(facadeCategory("", undefined)).toBe("generic");
  });
  it("gives each kind of shop its own front", () => {
    expect(facadeCategory("fast_food", "food")).toBe("restaurant");
    expect(facadeCategory("bakery", "shop")).toBe("cafe");
    expect(facadeCategory("deli", "shop")).toBe("deli");
    expect(facadeCategory("greengrocer", "shop")).toBe("deli");
    expect(facadeCategory("chemist", "shop")).toBe("pharmacy");
    expect(facadeCategory("bureau_de_change", "money")).toBe("bank");
    expect(facadeCategory("boutique", "shop")).toBe("clothing");
    expect(facadeCategory("Pharmacy", "health")).toBe("pharmacy");
    expect(facadeCategory("mall", "shop")).toBe("mall");
    expect(facadeCategory("nightclub", "food")).toBe("bar");
  });
  it("has one atlas cell per category", () => {
    expect(FACADE_CATEGORIES).toHaveLength(10);
    expect(atlasCell("restaurant")).toEqual([0, 0]);
    expect(atlasCell("generic")).toEqual([4, 1]);
  });
});
