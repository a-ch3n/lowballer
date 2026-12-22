import crypto from "crypto";

import { get, put } from "@vercel/blob";

import { prisma } from "@/lib/db";

/* Listing / condition photos in Vercel Blob, private. Stored only for
   signed-in users' deals, served back only to their owner through
   /api/photos/:id. Off (no-op) until BLOB_READ_WRITE_TOKEN is set.
   Inputs are photos the client already compressed (JPEG/PNG/WebP), which
   carry no EXIF after the browser/app re-encodes them. */

export const photosEnabled = () => !!process.env.BLOB_READ_WRITE_TOKEN;

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };

export async function storePhotos(userId: string, dealId: string, images: { type: string; data: string }[], kind = "listing") {
  if (!photosEnabled() || !images?.length) return 0;
  const results = await Promise.allSettled(
    images.slice(0, 6).map(async (im) => {
      const buf = Buffer.from(im.data, "base64");
      const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
      const dup = await prisma.photo.findFirst({ where: { userId, dealId, sha256 }, select: { id: true } });
      if (dup) return;
      const pathname = `deals/${userId}/${dealId}/${sha256.slice(0, 24)}.${EXT[im.type] || "jpg"}`;
      const blob = await put(pathname, buf, { access: "private", contentType: im.type, addRandomSuffix: true });
      await prisma.photo.create({ data: { userId, dealId, kind, storageKey: blob.pathname, bytes: buf.length, sha256 } });
    })
  );
  for (const r of results) if (r.status === "rejected") console.error("storePhotos:", r.reason);
  return results.filter((r) => r.status === "fulfilled").length;
}

/** The photo's bytes, only for its owner. */
export async function readPhoto(userId: string, id: string) {
  if (!photosEnabled()) return null;
  const p = await prisma.photo.findFirst({ where: { id, userId } });
  if (!p) return null;
  const r = await get(p.storageKey, { access: "private" });
  if (!r || r.statusCode !== 200) return null;
  return { stream: r.stream, contentType: r.blob.contentType || "image/jpeg" };
}
