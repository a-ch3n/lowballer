import { cached, DAY, getJson } from "./cache";

/* NHTSA — free, no key. vPIC decodes a VIN; the recalls and complaints
   APIs are per make / model / year (campaigns for the model, NOT proof a
   given car's recall is still open — nhtsa.gov/recalls with the VIN says
   that). */

const TRANSLIT: Record<string, number> = {
  A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8, J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9, S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9,
};
const WEIGHTS = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];

/** Normalizes a VIN and checks it: 17 chars, no I/O/Q, and the check digit
 *  (position 9). A bad check digit means a typo or a made-up VIN (North
 *  American VINs always carry a valid one). */
export function checkVin(raw: unknown): { ok: false; error: string } | { ok: true; vin: string; checkDigitValid: boolean } {
  const vin = String(raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (vin.length !== 17) return { ok: false, error: "A VIN is 17 characters" };
  if (/[IOQ]/.test(vin)) return { ok: false, error: "VINs never contain I, O or Q" };
  let sum = 0;
  for (let i = 0; i < 17; i++) {
    const ch = vin[i];
    const v = /\d/.test(ch) ? Number(ch) : TRANSLIT[ch];
    sum += v * WEIGHTS[i];
  }
  const r = sum % 11;
  const expected = r === 10 ? "X" : String(r);
  return { ok: true, vin, checkDigitValid: vin[8] === expected };
}

export type VinDecode = {
  vin: string;
  year: number | null;
  make: string;
  model: string;
  trim: string;
  series: string;
  body: string;
  drive: string;
  engine: string;
  fuel: string;
  vehicleType: string;
  plantCountry: string;
  checkDigitValid: boolean;
  decodeNote: string;
  source: { name: string; url: string; fetchedAt: string };
};

const title = (s: string) => (s && s === s.toUpperCase() && s.length > 3 ? s.charAt(0) + s.slice(1).toLowerCase() : s || "");

export async function decodeVin(raw: unknown): Promise<VinDecode | null> {
  const c = checkVin(raw);
  if (!c.ok) return null;
  const url = `https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/${c.vin}?format=json`;
  const hit = await cached(`nhtsa:vin:${c.vin}`, "nhtsa-vpic", 365 * DAY, async () => {
    const r = (await getJson(url))?.Results?.[0];
    if (!r || !r.Make) return null;
    const engine = [r.DisplacementL && `${Number(r.DisplacementL).toFixed(1)}L`, r.EngineCylinders && `${r.EngineCylinders}-cyl`, r.EngineModel].filter(Boolean).join(" ");
    return {
      year: Number(r.ModelYear) || null,
      make: title(String(r.Make || "")),
      model: String(r.Model || ""),
      trim: String(r.Trim || ""),
      series: String(r.Series || ""),
      body: String(r.BodyClass || ""),
      drive: String(r.DriveType || ""),
      engine,
      fuel: String(r.FuelTypePrimary || ""),
      vehicleType: String(r.VehicleType || ""),
      plantCountry: String(r.PlantCountry || ""),
      // vPIC error code "0" = clean decode; anything else carries a note.
      decodeNote: r.ErrorCode && r.ErrorCode !== "0" ? String(r.ErrorText || "").slice(0, 300) : "",
    };
  });
  if (!hit) return null;
  return { ...(hit.value as any), vin: c.vin, checkDigitValid: c.checkDigitValid, source: { name: "NHTSA vPIC", url: `https://vpic.nhtsa.dot.gov/decoder/Decoder?VIN=${c.vin}`, fetchedAt: hit.fetchedAt } };
}

export type Recalls = {
  count: number;
  items: { campaign: string; component: string; summary: string; consequence: string; remedy: string; date: string; parkIt: boolean }[];
  source: { name: string; url: string; fetchedAt: string };
};

const vehicleKey = (v: { make: string; model: string; year: number }) =>
  `${v.year}:${v.make.trim().toLowerCase()}:${v.model.trim().toLowerCase()}`;

export async function recalls(v: { make: string; model: string; year: number }): Promise<Recalls | null> {
  if (!v.make || !v.model || !v.year) return null;
  const q = `make=${encodeURIComponent(v.make)}&model=${encodeURIComponent(v.model)}&modelYear=${v.year}`;
  const hit = await cached(`nhtsa:recalls:${vehicleKey(v)}`, "nhtsa-recalls", 7 * DAY, async () => {
    const d = await getJson(`https://api.nhtsa.gov/recalls/recallsByVehicle?${q}`);
    const items = (d?.results || []).map((r: any) => ({
      campaign: String(r.NHTSACampaignNumber || ""),
      component: String(r.Component || ""),
      summary: String(r.Summary || "").slice(0, 600),
      consequence: String(r.Consequence || "").slice(0, 400),
      remedy: String(r.Remedy || "").slice(0, 400),
      date: String(r.ReportReceivedDate || ""),
      parkIt: !!r.parkIt || !!r.parkOutSide,
    }));
    return { count: items.length, items: items.slice(0, 25) };
  });
  if (!hit) return null;
  return { ...(hit.value as any), source: { name: "NHTSA recalls", url: `https://www.nhtsa.gov/recalls?${q}`, fetchedAt: hit.fetchedAt } };
}

export type Complaints = {
  count: number;
  crashes: number;
  fires: number;
  injuries: number;
  topComponents: { component: string; count: number }[];
  source: { name: string; url: string; fetchedAt: string };
};

export async function complaints(v: { make: string; model: string; year: number }): Promise<Complaints | null> {
  if (!v.make || !v.model || !v.year) return null;
  const q = `make=${encodeURIComponent(v.make)}&model=${encodeURIComponent(v.model)}&modelYear=${v.year}`;
  const hit = await cached(`nhtsa:complaints:${vehicleKey(v)}`, "nhtsa-complaints", 7 * DAY, async () => {
    const d = await getJson(`https://api.nhtsa.gov/complaints/complaintsByVehicle?${q}`);
    const rows: any[] = d?.results || [];
    const counts = new Map<string, number>();
    for (const r of rows) {
      for (const c of String(r.components || "").split(",")) {
        const k = c.trim();
        if (k && k !== "UNKNOWN OR OTHER") counts.set(k, (counts.get(k) || 0) + 1);
      }
    }
    return {
      count: rows.length,
      crashes: rows.filter((r) => r.crash).length,
      fires: rows.filter((r) => r.fire).length,
      injuries: rows.reduce((a, r) => a + (Number(r.numberOfInjuries) || 0), 0),
      topComponents: [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([component, count]) => ({ component, count })),
    };
  });
  if (!hit) return null;
  return { ...(hit.value as any), source: { name: "NHTSA complaints", url: `https://www.nhtsa.gov/vehicle/${v.year}/${encodeURIComponent(v.make)}/${encodeURIComponent(v.model)}`, fetchedAt: hit.fetchedAt } };
}
