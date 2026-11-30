/**
 * Whether the street names painted on the asphalt (streetSigns.ts) are drawn. The cartoon city
 * (celCity.ts) turns them off while it is on screen (#341): seen from the sidewalk they read huge and,
 * from the far side, mirrored, and its own streets carry crosswalks and centre lines instead. The
 * blades on the corner poles keep the names.
 */
let hidden = false;
export const roadNamesHidden = () => hidden;
export function hideRoadNames(on: boolean): void {
  hidden = on;
}
