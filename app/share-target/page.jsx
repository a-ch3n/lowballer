"use client";

import { useEffect } from "react";

/* Web Share Target landing (see app/manifest.ts). Shared title / text / url
   arrive as query params; they're handed to the appraiser through
   sessionStorage and the URL is cleared, so nothing shared lingers in
   history. Only what the user chose to share is read. */
export default function ShareTarget() {
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const payload = { title: p.get("title") || "", text: p.get("text") || "", url: p.get("url") || "", at: Date.now() };
    try { sessionStorage.setItem("lb_share", JSON.stringify(payload)); } catch {}
    window.location.replace("/");
  }, []);
  return <div style={{ minHeight: "100vh", background: "#0A0B0D" }} />;
}
