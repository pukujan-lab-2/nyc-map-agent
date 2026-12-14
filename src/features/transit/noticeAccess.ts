import type { Outage } from "./hooks";
import { stationOf } from "./model";

// MTA Subway Stations, 2026-12-13, https://data.ny.gov/resource/39hk-dx4f.json
// GTFS stop IDs with ada, ada_northbound and ada_southbound all 1.
// Station designation only. This cannot establish a step-free transfer or exit.
const stations = new Set([
  "104", "109", "115", "120", "123", "124", "125", "127", "128", "132", "137", "138", "142", "205", "208",
  "211", "213", "217", "221", "222", "224", "229", "232", "235", "238", "244", "247", "250", "301", "402",
  "407", "412", "414", "415", "418", "420", "423", "503", "601", "604", "608", "613", "615", "621", "628",
  "630", "631", "634", "637", "639", "640", "701", "707", "710", "712", "718", "719", "723", "725", "726",
  "901", "902", "A02", "A06", "A07", "A09", "A15", "A24", "A27", "A28", "A31", "A32", "A38", "A41", "A45",
  "A48", "A55", "A61", "A65", "B04", "B06", "B08", "B10", "B16", "B21", "D03", "D04", "D07", "D11", "D15",
  "D17", "D19", "D20", "D21", "D24", "D26", "D28", "D32", "D35", "D39", "D43", "E01", "F01", "F06", "F11",
  "F24", "F27", "F35", "G05", "G06", "G07", "G08", "G14", "G16", "G21", "G22", "G26", "G29", "H01", "H03",
  "H06", "H11", "H15", "J15", "L01", "L02", "L03", "L06", "L08", "L10", "L12", "L17", "L26", "L29", "M01",
  "M08", "M12", "M16", "M21", "M22", "N02", "N04", "Q03", "Q04", "Q05", "R03", "R09", "R14", "R16", "R17",
  "R20", "R25", "R29", "R30", "R31", "R41", "R44", "R45", "S01", "S03", "S09", "S11", "S19", "S22", "S25",
  "S31",
]);

export function accessibleStation(id: string, outages: readonly Pick<Outage, "equipment" | "stops">[]) {
  return stations.has(id) && !outages.some(o => o.equipment === "Elevator" && o.stops.some(stop => stationOf("subway", stop) === id));
}
