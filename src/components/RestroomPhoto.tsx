import { useQuery } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { findFacingImage, hasMapillaryToken, mapillaryImageLink } from "@/lib/api/mapillary";
import { reverseAddress } from "@/lib/api/geosearch";
import { googleMapsLink } from "@/lib/geo/mapsLink";

interface StorePhoto {
  url: string;
  credit: string;
  creditUrl: string | null;
  alt: string;
}

/**
 * What the place looks like (#249): Google's photo of the business when the
 * ingest matched it and the server has a Places key (/api/v1/place-toilets/photo),
 * else a Mapillary street photo taken facing it from within 45 m, else nothing,
 * since no photo beats a photo of the wrong door. Then a link to the place's own
 * page on Google Maps, found by name and address (never bare coordinates).
 * Loads only when a card opens, so the map itself stays photo-free.
 */
export function RestroomPhoto({ lon, lat, name, address, placeId, photoId, hideMapLink = false }: { lon: number; lat: number; name: string; address?: string | null; placeId?: string | null; photoId?: string | null; hideMapLink?: boolean }) {
  const photo = useQuery({
    queryKey: ["restroom-photo", photoId ?? "", lon.toFixed(5), lat.toFixed(5)],
    queryFn: async (): Promise<StorePhoto | null> => {
      if (photoId) {
        const res = await fetch(`${window.location.origin}/api/v1/place-toilets/photo?id=${encodeURIComponent(photoId)}`).catch(() => null);
        const body = res?.ok ? ((await res.json()) as { url?: string; author?: string | null; authorUrl?: string | null }) : null;
        if (body?.url) return { url: body.url, credit: body.author ? `${body.author} · Google` : "Google", creditUrl: body.authorUrl ?? null, alt: name };
      }
      const img = hasMapillaryToken ? await findFacingImage({ lon, lat }).catch(() => null) : null;
      return img?.thumbnailUrl
        ? { url: img.thumbnailUrl, credit: `Street photo${img.capturedAt ? ` · ${img.capturedAt}` : ""} · Mapillary`, creditUrl: mapillaryImageLink(img.id), alt: `${name} from the street` }
        : null;
    },
    staleTime: Infinity,
    retry: false,
  });
  const img = photo.data ?? null;
  // No address and no Google match: the city's reverse lookup gives the street address, so the
  // link finds this place and not another branch of the same name (Joju, 2026-11-29).
  const found = useQuery({
    queryKey: ["restroom-address", lon.toFixed(5), lat.toFixed(5)],
    queryFn: () => reverseAddress(lon, lat).catch(() => null),
    enabled: !address && !placeId,
    staleTime: Infinity,
    retry: false,
  });
  const mapHref = googleMapsLink({ name, address: address ?? found.data ?? null, lon, lat, placeId });
  if (hideMapLink && !img) return null;
  return (
    <div className="mt-2 space-y-1" data-testid="restroom-photo">
      {img ? (
        <figure className="space-y-1" data-testid="restroom-store-photo">
          <a href={mapHref} target="_blank" rel="noreferrer" className="block">
            <img src={img.url} alt={img.alt} loading="lazy" referrerPolicy="no-referrer" className="max-h-44 w-full rounded-lg object-cover" />
          </a>
          <figcaption className="text-[11px] text-muted-foreground">
            {img.creditUrl ? <a href={img.creditUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2">{img.credit}</a> : img.credit}
          </figcaption>
        </figure>
      ) : null}
      {hideMapLink ? null : (
        <a href={mapHref} target="_blank" rel="noreferrer"
          data-testid="restroom-google-maps"
          className="inline-flex min-h-11 items-center gap-1 text-xs text-foreground underline underline-offset-2">
          <ExternalLink className="h-3 w-3" aria-hidden="true" /> Open in Google Maps
        </a>
      )}
    </div>
  );
}
