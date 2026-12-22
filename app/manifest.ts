import type { MetadataRoute } from "next";

/* Web app manifest: makes lowballer.org installable and registers it as a
   share target, so "Share → Lowballer" from Facebook, Craigslist, OfferUp
   etc. on Android / desktop Chrome opens the appraiser with the link
   (/share-target). iOS uses the native app's share extension instead. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Lowballer",
    short_name: "Lowballer",
    description: "Know your number before you make the offer.",
    start_url: "/",
    display: "standalone",
    background_color: "#0A0B0D",
    theme_color: "#0A0B0D",
    icons: [
      { src: "/pwa-icon/192", sizes: "192x192", type: "image/png" },
      { src: "/pwa-icon/512", sizes: "512x512", type: "image/png" },
      { src: "/pwa-icon/512", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    // Not in Next's manifest type yet; a standard Web Share Target entry.
    ...({ share_target: { action: "/share-target", method: "GET", params: { title: "title", text: "text", url: "url" } } } as object),
  };
}
