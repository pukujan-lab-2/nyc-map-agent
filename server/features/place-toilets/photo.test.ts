import { describe, expect, it, vi } from "vitest";
import { fetchPlacePhoto } from "./photo";

const env = { OCTO_BASE_URL: "https://octo.example" };

describe("fetchPlacePhoto", () => {
  it("asks for the place's photos, then the first one's address, and keeps the author to credit", async () => {
    const get = vi.fn()
      .mockResolvedValueOnce({ photos: [{ name: "places/ChIJabc/photos/P1", authorAttributions: [{ displayName: "Ana", uri: "https://maps.google.com/contrib/1" }] }] })
      .mockResolvedValueOnce({ photoUri: "https://lh3.googleusercontent.com/p/x" });
    const photo = await fetchPlacePhoto("ChIJabc", "plain-key", get, env);
    expect(photo).toEqual({ url: "https://lh3.googleusercontent.com/p/x", author: "Ana", authorUrl: "https://maps.google.com/contrib/1", source: "google" });
    expect(get.mock.calls[0][0]).toBe("https://places.googleapis.com/v1/places/ChIJabc");
    expect(get.mock.calls[0][1]).toMatchObject({ "x-goog-fieldmask": "photos", "x-goog-api-key": "plain-key" });
    expect(get.mock.calls[1][0]).toBe("https://places.googleapis.com/v1/places/ChIJabc/photos/P1/media?maxWidthPx=800&skipHttpRedirect=true");
  });
  it("goes through the vault proxy with a working key", async () => {
    const get = vi.fn().mockResolvedValueOnce({ photos: [] });
    await fetchPlacePhoto("ChIJabc", "octo_tmp_123", get, env);
    expect(get.mock.calls[0][0]).toBe("https://octo.example/api/vault/proxy");
    expect(get.mock.calls[0][1]).toMatchObject({ "x-octo-target": "https://places.googleapis.com/v1/places/ChIJabc" });
  });
  it("is null with no photo, a strange photo name, or an address that is not https", async () => {
    expect(await fetchPlacePhoto("a", "k", vi.fn().mockResolvedValueOnce({}), env)).toBeNull();
    expect(await fetchPlacePhoto("a", "k", vi.fn().mockResolvedValueOnce({ photos: [{ name: "../../etc" }] }), env)).toBeNull();
    const get = vi.fn().mockResolvedValueOnce({ photos: [{ name: "places/a/photos/b" }] }).mockResolvedValueOnce({ photoUri: "javascript:alert(1)" });
    expect(await fetchPlacePhoto("a", "k", get, env)).toBeNull();
  });
});
