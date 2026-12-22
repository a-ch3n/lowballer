import { cached, DAY, getJson } from "./cache";

/* Mapbox geocoding + driving directions (MAPBOX_TOKEN). Used for pickup
   distance from the user's home location. Off without a token. */

export const mapsEnabled = () => !!process.env.MAPBOX_TOKEN;
export type Point = { lat: number; lng: number };

export async function geocode(text: string): Promise<(Point & { label: string }) | null> {
  const q = text.trim().slice(0, 160);
  if (!mapsEnabled() || q.length < 2) return null;
  const hit = await cached(`mapbox:geo:${q.toLowerCase()}`, "mapbox-geocode", 30 * DAY, async () => {
    const d = await getJson(`https://api.mapbox.com/search/geocode/v6/forward?q=${encodeURIComponent(q)}&country=us&limit=1&access_token=${process.env.MAPBOX_TOKEN}`);
    const f = d?.features?.[0];
    if (!f) return null;
    const [lng, lat] = f.geometry.coordinates;
    return { lat, lng, label: String(f.properties?.full_address || f.properties?.name || q) };
  });
  return hit?.value ?? null;
}

export type Drive = { miles: number; minutes: number; source: { name: string; fetchedAt: string } };

const r3 = (n: number) => Math.round(n * 1000) / 1000;

export async function drive(from: Point, to: Point): Promise<Drive | null> {
  if (!mapsEnabled()) return null;
  const coords = `${r3(from.lng)},${r3(from.lat)};${r3(to.lng)},${r3(to.lat)}`;
  const hit = await cached(`mapbox:drive:${coords}`, "mapbox-directions", 30 * DAY, async () => {
    const d = await getJson(`https://api.mapbox.com/directions/v5/mapbox/driving/${coords}?overview=false&access_token=${process.env.MAPBOX_TOKEN}`);
    const r = d?.routes?.[0];
    if (!r) return null;
    return { miles: Math.round((r.distance / 1609.344) * 10) / 10, minutes: Math.round(r.duration / 60) };
  });
  if (!hit) return null;
  return { ...(hit.value as any), source: { name: "Mapbox driving directions", fetchedAt: hit.fetchedAt } };
}
