import { prisma } from "@/lib/db";

/* Plans are bundles of entitlements; code asks for an entitlement, never a
   plan name (ARCHITECTURE-OS.md §7). Pro from Stripe is derived from the
   User row the webhook already maintains; Entitlement rows add grants, IAP
   and future tiers on top. */

export const ENT = {
  unlimited: "appraisals.unlimited",
  repricing: "repricing.frequency",
  paidSources: "sources.paid",
  seats: "seats",
  budget: "budget.monthlyCents",
} as const;

type UserLike = { id: string; subscriptionStatus?: string | null } | null | undefined;

/** Stripe Pro, from the User row (no query). */
export const stripePro = (user: UserLike) => !!user && (user.subscriptionStatus === "active" || user.subscriptionStatus === "trialing");

/** All active entitlement keys for a user. */
export async function entitlements(user: UserLike): Promise<Set<string>> {
  const keys = new Set<string>();
  if (!user) return keys;
  if (stripePro(user)) keys.add(ENT.unlimited);
  try {
    const rows = await prisma.entitlement.findMany({
      where: { userId: user.id, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
      select: { key: true },
    });
    for (const r of rows) keys.add(r.key);
  } catch (e) {
    console.error("entitlements:", e); // fail closed on extras; Stripe Pro still applies
  }
  return keys;
}

/** Unlimited (Pro) appraisals: Stripe Pro, or a grant / IAP row. */
export async function isPro(user: UserLike): Promise<boolean> {
  if (!user) return false;
  if (stripePro(user)) return true;
  return (await entitlements(user)).has(ENT.unlimited);
}
