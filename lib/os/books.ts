import { prisma } from "@/lib/db";
import { isChannel, sellerFeeCents } from "@/lib/sources/fees";

/* Operate: the money side of a deal (ARCHITECTURE-OS.md Phase 3). Every
   number here is the user's own entry (or written by their own acquired /
   sold move) — nothing is estimated except where it says so. Profit is
   realized when a deal is sold, and booked in the month it sold. */

export const LEDGER_KINDS = {
  purchase: { label: "Purchase price", group: "cogs" },
  buyer_fees: { label: "Buyer / auction fees", group: "cogs" },
  tax: { label: "Sales tax", group: "cogs" },
  title: { label: "Title / registration", group: "cogs" },
  parts: { label: "Parts", group: "cogs" },
  labor: { label: "Labor", group: "cogs" },
  transport: { label: "Towing / transport", group: "cogs" },
  storage: { label: "Storage / holding", group: "cogs" },
  other: { label: "Other cost", group: "cogs" },
  selling_fees: { label: "Selling fees", group: "selling" },
  shipping: { label: "Shipping", group: "selling" },
  sale: { label: "Sale", group: "income" },
  refund: { label: "Refund / money back", group: "refund" },
} as const;
export type LedgerKind = keyof typeof LEDGER_KINDS;
export const isLedgerKind = (k: unknown): k is LedgerKind => typeof k === "string" && k in LEDGER_KINDS;

export const INVENTORY_STATES = ["acquired", "reconditioning", "listed"] as const;

type Entry = { kind: string; amountCents: number };

/** Money totals for one deal's entries. */
export function totals(entries: Entry[]) {
  let revenue = 0, cogs = 0, selling = 0, refunds = 0;
  for (const e of entries) {
    const g = isLedgerKind(e.kind) ? LEDGER_KINDS[e.kind].group : "cogs";
    if (g === "income") revenue += e.amountCents;
    else if (g === "selling") selling += e.amountCents;
    else if (g === "refund") refunds += e.amountCents;
    else cogs += e.amountCents;
  }
  cogs -= refunds;
  const costBasis = cogs; // what's in the item before it sells
  const profit = revenue - cogs - selling;
  return { revenue, cogs, selling, costBasis, profit, roi: cogs + selling > 0 && revenue > 0 ? profit / (cogs + selling) : null };
}

const days = (a: Date | null | undefined, b: Date | null | undefined = new Date()) =>
  a && b ? Math.max(0, Math.round((b.getTime() - a.getTime()) / 86_400_000)) : null;

/** Estimated net if a listed item sells at its list price on its channel. */
export function listedEstimate(listPriceCents: number | null, channel: string | null, costBasis: number) {
  if (!listPriceCents) return null;
  const fee = channel && isChannel(channel) ? sellerFeeCents(channel, listPriceCents) : 0;
  return { feeCents: fee, netCents: listPriceCents - fee, profitCents: listPriceCents - fee - costBasis };
}

/** What a user-driven move to acquired / listed / sold also records. */
export async function onTransition(
  userId: string,
  dealId: string,
  to: string,
  b: { amountCents?: unknown; listPriceCents?: unknown; channel?: unknown; feesCents?: unknown }
) {
  const cents = (v: unknown) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) && n > 0 && n < 1e11 ? n : null;
  };
  const channel = isChannel(b.channel) ? (b.channel as string) : null;
  const now = new Date();
  const d = await prisma.deal.findFirst({ where: { id: dealId, userId }, select: { acquiredAt: true, listedAt: true } });
  if (!d) return;
  const ops: any[] = [];
  if (to === "acquired") {
    ops.push(prisma.deal.update({ where: { id: dealId }, data: { acquiredAt: d.acquiredAt ?? now } }));
    const amt = cents(b.amountCents);
    if (amt) ops.push(prisma.ledgerEntry.create({ data: { dealId, userId, kind: "purchase", amountCents: amt, note: "Recorded when marked acquired" } }));
  }
  if (to === "listed") {
    ops.push(
      prisma.deal.update({
        where: { id: dealId },
        data: { listedAt: now, ...(cents(b.listPriceCents) ? { listPriceCents: cents(b.listPriceCents) } : {}), ...(channel ? { listedOn: channel } : {}) },
      })
    );
  }
  if (to === "sold") {
    const amt = cents(b.amountCents);
    ops.push(prisma.deal.update({ where: { id: dealId }, data: { soldAt: now, ...(amt ? { soldCents: amt } : {}), ...(channel ? { listedOn: channel } : {}) } }));
    if (amt) {
      ops.push(prisma.ledgerEntry.create({ data: { dealId, userId, kind: "sale", amountCents: amt, note: channel ? `Sold on ${channel}` : "Sale" } }));
      const fee = b.feesCents !== undefined ? cents(b.feesCents) : channel ? sellerFeeCents(channel as any, amt) : null;
      if (fee) ops.push(prisma.ledgerEntry.create({ data: { dealId, userId, kind: "selling_fees", amountCents: fee, note: b.feesCents !== undefined ? "Entered at sale" : "Estimated from the platform's fee table" } }));
    }
  }
  if (ops.length) await prisma.$transaction(ops);
}

/** Inventory: everything bought and not sold yet. */
export async function inventory(userId: string) {
  const deals = await prisma.deal.findMany({
    where: { userId, archivedAt: null, state: { in: [...INVENTORY_STATES] } },
    orderBy: { acquiredAt: "asc" },
    select: {
      id: true, title: true, vertical: true, state: true, askingCents: true, acquiredAt: true, listedAt: true, listPriceCents: true, listedOn: true,
      recon: true, flip: true, ledger: { select: { kind: true, amountCents: true } },
    },
  });
  return deals.map((d) => {
    const t = totals(d.ledger);
    const recon = Array.isArray(d.recon) ? (d.recon as any[]) : [];
    return {
      id: d.id, title: d.title, vertical: d.vertical, state: d.state,
      costBasis: t.costBasis, entries: d.ledger.length,
      daysHeld: days(d.acquiredAt), daysListed: days(d.listedAt),
      listPriceCents: d.listPriceCents, listedOn: d.listedOn,
      estimate: listedEstimate(d.listPriceCents, d.listedOn, t.costBasis),
      recon: { done: recon.filter((r) => r?.done).length, total: recon.length },
    };
  });
}

/** P&L for a year, booked by the month each deal sold. */
export async function books(userId: string, year: number) {
  const from = new Date(Date.UTC(year, 0, 1)), to = new Date(Date.UTC(year + 1, 0, 1));
  const sold = await prisma.deal.findMany({
    where: { userId, soldAt: { gte: from, lt: to } },
    orderBy: { soldAt: "asc" },
    select: { id: true, title: true, vertical: true, soldAt: true, acquiredAt: true, listedOn: true, ledger: { select: { kind: true, amountCents: true } } },
  });
  const months = Array.from({ length: 12 }, (_, m) => ({ month: m + 1, deals: 0, revenue: 0, cogs: 0, selling: 0, profit: 0 }));
  const byVertical: Record<string, { deals: number; revenue: number; profit: number }> = {};
  const rows = sold.map((d) => {
    const t = totals(d.ledger);
    const m = months[d.soldAt!.getUTCMonth()];
    m.deals++; m.revenue += t.revenue; m.cogs += t.cogs; m.selling += t.selling; m.profit += t.profit;
    const v = (byVertical[d.vertical] ||= { deals: 0, revenue: 0, profit: 0 });
    v.deals++; v.revenue += t.revenue; v.profit += t.profit;
    return { id: d.id, title: d.title, vertical: d.vertical, soldAt: d.soldAt, channel: d.listedOn, daysToSell: days(d.acquiredAt, d.soldAt), ...t };
  });
  const sum = months.reduce((a, m) => ({ deals: a.deals + m.deals, revenue: a.revenue + m.revenue, cogs: a.cogs + m.cogs, selling: a.selling + m.selling, profit: a.profit + m.profit }), { deals: 0, revenue: 0, cogs: 0, selling: 0, profit: 0 });
  const missingSale = rows.filter((r) => r.revenue === 0).length;
  return { year, months, total: sum, byVertical, deals: rows, missingSale };
}

/** The overview: pipeline, money tied up, profit, what needs attention. */
export async function overview(userId: string) {
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const yearStart = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  const [byState, inv, soldYear, recent] = await Promise.all([
    prisma.deal.groupBy({ by: ["state"], where: { userId, archivedAt: null }, _count: { _all: true }, _sum: { askingCents: true } }),
    inventory(userId),
    prisma.deal.findMany({ where: { userId, soldAt: { gte: yearStart } }, select: { soldAt: true, acquiredAt: true, ledger: { select: { kind: true, amountCents: true } } } }),
    prisma.dealEvent.findMany({
      where: { deal: { userId } }, orderBy: { createdAt: "desc" }, take: 12,
      select: { type: true, actor: true, payload: true, createdAt: true, deal: { select: { id: true, title: true } } },
    }),
  ]);
  let profitMonth = 0, profitYear = 0, revenueYear = 0;
  const holds: number[] = [];
  for (const d of soldYear) {
    const t = totals(d.ledger);
    profitYear += t.profit; revenueYear += t.revenue;
    if (d.soldAt! >= monthStart) profitMonth += t.profit;
    const h = days(d.acquiredAt, d.soldAt);
    if (h != null) holds.push(h);
  }
  const attention = [
    ...inv.filter((i) => i.state === "listed" && (i.daysListed ?? 0) >= 30).map((i) => ({ id: i.id, title: i.title, why: `Listed ${i.daysListed} days — consider a price drop or another platform` })),
    ...inv.filter((i) => i.entries === 0).map((i) => ({ id: i.id, title: i.title, why: "Bought, but no purchase price logged — profit can't be tracked" })),
    ...inv.filter((i) => i.state === "reconditioning" && i.recon.total > 0 && i.recon.done === i.recon.total).map((i) => ({ id: i.id, title: i.title, why: "Recon checklist done — ready to list" })),
  ].slice(0, 8);
  return {
    pipeline: Object.fromEntries(byState.map((s) => [s.state, { count: s._count._all, askingCents: s._sum.askingCents || 0 }])),
    inventory: { count: inv.length, costBasis: inv.reduce((a, i) => a + i.costBasis, 0), listedValue: inv.reduce((a, i) => a + (i.listPriceCents || 0), 0) },
    profit: { month: profitMonth, year: profitYear, revenueYear, soldYear: soldYear.length },
    avgDaysToSell: holds.length ? Math.round(holds.reduce((a, b) => a + b, 0) / holds.length) : null,
    attention,
    recent,
  };
}

/** CSV of every ledger entry (for an accountant or a spreadsheet). */
export async function ledgerCsv(userId: string, year?: number) {
  const where: any = { userId };
  if (year) where.occurredAt = { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) };
  const rows = await prisma.ledgerEntry.findMany({ where, orderBy: { occurredAt: "asc" }, select: { occurredAt: true, kind: true, amountCents: true, note: true, deal: { select: { title: true, vertical: true } } } });
  const esc = (v: unknown) => {
    const s = String(v ?? "");
    // Leading = + - @ would run as a formula in a spreadsheet.
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const lines = [["date", "deal", "type", "kind", "direction", "amount", "note"].join(",")];
  for (const r of rows) {
    const g = isLedgerKind(r.kind) ? LEDGER_KINDS[r.kind].group : "cogs";
    lines.push([r.occurredAt.toISOString().slice(0, 10), r.deal.title, r.deal.vertical, r.kind, g === "income" || g === "refund" ? "in" : "out", (r.amountCents / 100).toFixed(2), r.note || ""].map(esc).join(","));
  }
  return lines.join("\n") + "\n";
}
