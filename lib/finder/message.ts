/* The offer message: short, polite, and yours to edit. The Finder only ever
   copies it to your clipboard — you send it yourself. */

const shortTitle = (t: string) => {
  const s = String(t || "").replace(/\s+/g, " ").trim();
  if (!s) return "this";
  return s.length > 60 ? `${s.slice(0, 57).replace(/\s+\S*$/, "")}…` : s;
};

export function offerMessage(d: { title: string; openingCents: number | null; askingCents?: number | null }): string {
  const item = shortTitle(d.title);
  if (d.openingCents == null) {
    return `Hi! Is your ${item} still available? I'm interested — could you tell me a bit more about its condition? Thanks!`;
  }
  const price = `$${Math.round(d.openingCents / 100).toLocaleString("en-US")}`;
  return `Hi! Is your ${item} still available? I'm interested and can pick it up this week with cash. Would you take ${price}? No worries if not — thanks for your time!`;
}
