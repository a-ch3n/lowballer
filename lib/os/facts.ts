import { prisma } from "@/lib/db";
import { ebayActive } from "@/lib/sources/ebay";
import { drive, geocode } from "@/lib/sources/maps";
import { checkVin, complaints, decodeVin, recalls } from "@/lib/sources/nhtsa";

/* Pulls the free / configured data sources for one deal and stores the
   result on Deal.facts (each part keeps its own source + fetchedAt). Every
   source is optional and fails soft. */

export async function enrichDeal(userId: string, dealId: string) {
  const [deal, user] = await Promise.all([
    prisma.deal.findFirst({ where: { id: dealId, userId } }),
    prisma.user.findUnique({ where: { id: userId }, select: { homeLat: true, homeLng: true, homeText: true } }),
  ]);
  if (!deal) return null;
  const raw: any = deal.raw || {};
  const f = raw.car || raw.sal || {};
  const facts: Record<string, unknown> = { ...((deal.facts as any) || {}) };

  // Vehicles: VIN decode, then recalls + complaints for the decoded (or listed) car.
  if (deal.vertical === "car" || deal.vertical === "salvage") {
    const vin = deal.vin ? await decodeVin(deal.vin) : null;
    facts.vin = vin;
    const v = vin?.year && vin.make && vin.model ? { year: vin.year, make: vin.make, model: vin.model } : { year: Number(f.year) || 0, make: String(f.make || ""), model: String(f.model || "").split(" ")[0] };
    const [rc, cp] = await Promise.all([recalls(v), complaints(v)]);
    facts.recalls = rc;
    facts.complaints = cp;
  }

  // Pickup distance from the user's home.
  let lat = deal.lat, lng = deal.lng;
  if ((lat == null || lng == null) && deal.locationText) {
    const g = await geocode(deal.locationText);
    if (g) {
      lat = g.lat;
      lng = g.lng;
      await prisma.deal.update({ where: { id: deal.id }, data: { lat, lng } }).catch(() => {});
    }
  }
  if (user?.homeLat != null && user.homeLng != null && lat != null && lng != null) {
    const d = await drive({ lat: user.homeLat, lng: user.homeLng }, { lat, lng });
    facts.distance = d ? { ...d, from: user.homeText } : null;
  }

  // Goods: what the same thing is listed for on eBay right now.
  if (deal.vertical === "goods") {
    const it = raw.item || {};
    const q = [it.brand, it.name].filter(Boolean).join(" ") || deal.title;
    facts.ebay = await ebayActive(q, { usedOnly: !/new|sealed/i.test(String(it.condition || "")) });
  }

  facts.updatedAt = new Date().toISOString();
  await prisma.deal.update({ where: { id: deal.id }, data: { facts: facts as any } });
  return facts;
}

export { checkVin };
