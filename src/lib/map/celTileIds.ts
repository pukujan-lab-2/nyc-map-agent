/**
 * Which tiles the cartoon city reads (#341): the city tiles at zoom 16 and the basemap's streets at
 * zoom 14, and the tiles that cover a circle. Tiny and dependency-free, so the map's main thread can
 * use it without pulling in the tile decoder.
 */
export const CITY_Z = 16;
export const ROAD_Z = 14;

export interface TileId { z: number; x: number; y: number }
export const tileKey = (t: TileId) => `${t.z}/${t.x}/${t.y}`;

const lngToX = (lng: number, n: number) => ((lng + 180) / 360) * n;
const latToY = (lat: number, n: number) => ((1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2) * n;

/** The tiles at zoom `z` that cover a circle of `radiusM` metres around a point, closest tile first. */
export function tilesAround(lng: number, lat: number, radiusM: number, z: number): TileId[] {
  const n = 2 ** z;
  const cx = lngToX(lng, n), cy = latToY(lat, n);
  const dLat = radiusM / 111_320, dLng = radiusM / (111_320 * Math.cos((lat * Math.PI) / 180));
  const x0 = Math.floor(lngToX(lng - dLng, n)), x1 = Math.floor(lngToX(lng + dLng, n));
  const y0 = Math.floor(latToY(lat + dLat, n)), y1 = Math.floor(latToY(lat - dLat, n));
  const out: TileId[] = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push({ z, x, y });
  out.sort((a, b) => {
    const da = (a.x + 0.5 - cx) ** 2 + (a.y + 0.5 - cy) ** 2;
    const db = (b.x + 0.5 - cx) ** 2 + (b.y + 0.5 - cy) ** 2;
    return da - db;
  });
  return out;
}

