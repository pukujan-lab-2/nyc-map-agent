import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { matchSchematicEntry, type SchematicIndexEntry } from "./schematicRegistry";

const INDEX = JSON.parse(
  readFileSync(resolve(process.cwd(), "public/transit/schematics/index.json"), "utf8"),
) as SchematicIndexEntry[];

describe("matchSchematicEntry airport terminal matching", () => {
  it("routes generic LaGuardia and JFK names to Terminal B and Terminal 4", () => {
    expect(matchSchematicEntry(INDEX, null, "LaGuardia Airport")?.id).toBe("laguardia-terminal-b");
    expect(matchSchematicEntry(INDEX, null, "LGA")?.id).toBe("laguardia-terminal-b");
    expect(matchSchematicEntry(INDEX, null, "JFK Airport")?.id).toBe("jfk-terminal-4");
    expect(matchSchematicEntry(INDEX, null, "Kennedy Airport")?.id).toBe("jfk-terminal-4");
  });

  it("matches explicit airport terminals accurately", () => {
    expect(matchSchematicEntry(INDEX, null, "LaGuardia Terminal A")?.id).toBe("laguardia-terminal-a");
    expect(matchSchematicEntry(INDEX, null, "Marine Air Terminal")?.id).toBe("laguardia-terminal-a");
    expect(matchSchematicEntry(INDEX, null, "LGA Terminal C")?.id).toBe("laguardia-terminal-c");
    expect(matchSchematicEntry(INDEX, null, "JFK Terminal 1")?.id).toBe("jfk-terminal-1");
    expect(matchSchematicEntry(INDEX, null, "JFK Terminal 5")?.id).toBe("jfk-terminal-5");
    expect(matchSchematicEntry(INDEX, null, "JFK Terminal 7")?.id).toBe("jfk-terminal-7");
    expect(matchSchematicEntry(INDEX, null, "JFK T8")?.id).toBe("jfk-terminal-8");
  });

  it("keeps subway stations unaffected by airport aliases", () => {
    expect(matchSchematicEntry(INDEX, "R20", "14 St-Union Sq")?.id).toBe("union-sq");
    expect(matchSchematicEntry(INDEX, null, "Grand Central-42 St")?.id).toBe("grand-central-42-st");
  });
});
