import { prisma } from "@/lib/db";

/* One free full appraisal per account, then Pro. Counted on the User row
   (`freeUsesConsumed`, left over from the old free tier — so anyone who
   already used free appraisals back then doesn't get another). Claims are
   atomic: two runs at once can't both get the last free one. A claim is
   refunded if the analysis fails, so a failed run never costs the preview. */

export const FREE_PREVIEWS = Math.max(0, Number(process.env.FREE_PREVIEWS ?? 1) || 0);

export function previewsLeft(user: { freeUsesConsumed?: number | null } | null | undefined): number {
  if (!user) return FREE_PREVIEWS; // what they'll get once they sign in
  return Math.max(0, FREE_PREVIEWS - (user.freeUsesConsumed || 0));
}

/** True if a free preview was claimed for this user. */
export async function claimPreview(userId: string): Promise<boolean> {
  if (!FREE_PREVIEWS) return false;
  const r = await prisma.user.updateMany({
    where: { id: userId, freeUsesConsumed: { lt: FREE_PREVIEWS } },
    data: { freeUsesConsumed: { increment: 1 } },
  });
  return r.count === 1;
}

/** Gives back a claimed preview (the run failed). Fails soft. */
export async function refundPreview(userId: string): Promise<void> {
  await prisma.user
    .updateMany({ where: { id: userId, freeUsesConsumed: { gt: 0 } }, data: { freeUsesConsumed: { decrement: 1 } } })
    .catch((e: unknown) => console.error("refund preview:", e));
}
