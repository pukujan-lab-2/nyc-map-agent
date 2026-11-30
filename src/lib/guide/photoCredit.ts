/**
 * A Wikimedia photo's author as a short credit (owner, 2026-11-29: the walk card printed
 * "Photo: w:User:Overand derivative work: Overand (talk)"). Wiki markup, talk links, timestamps, crop notes and
 * boilerplate go; the person's name stays. The link to the photo's page keeps the full licence.
 */
export function photoCredit(artist: string | null | undefined): string | null {
  let a = (artist ?? "").trim();
  if (!a) return null;
  a = a
    .replace(/^.*?\.(jpe?g|png|tiff?|svg):\s*/i, "")
    .replace(/^this photo was taken by participant\/team\s+(.+?)\s+as part of .*$/i, "$1")
    .replace(/^no machine-readable author provided\.\s*(.+?)\s+assumed.*$/i, "$1")
    .replace(/^photograph by\s+/i, "")
    .replace(/^user\s+"([^"]+)".*$/i, "$1")
    .replace(/\s*\d{1,2}:\d{2},\s*\d{1,2}\s+\w+\s+\d{4}\s*(\(UTC\))?/g, "")
    .replace(/\((talk|utc|original work|attribution required|[^)]*\.(net|com|org)[^)]*)\)/gi, "")
    .replace(/\b(w:)?user:/gi, "")
    .replace(/^(.+?)\s+derivative work:\s*(.+)$/i, "$2")
    .replace(/\s+(on wiki\s+\S+|cropped by .*)$/i, "")
    .replace(/[;.,\s]+$/g, "")
    .replace(/\s*;\s*/g, ", ")
    .replace(/\s{2,}/g, " ")
    .trim();
  // "Nyjockboy2 (talk)Nyjockboy2": a name written twice.
  a = a.replace(/^(.+?)\s*\1$/, "$1");
  if (!a) return null;
  return a.length > 40 ? `${a.slice(0, 39).trimEnd()}…` : a;
}
