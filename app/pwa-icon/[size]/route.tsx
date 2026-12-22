import { ImageResponse } from "next/og";

export const runtime = "nodejs";

/** PNG app icons for the web manifest (192 / 512): the blue arrow on black. */
export async function GET(_req: Request, { params }: { params: { size: string } }) {
  const size = params.size === "512" ? 512 : 192;
  return new ImageResponse(
    (
      <div style={{ width: size, height: size, display: "flex", background: "#0A0B0D", alignItems: "center", justifyContent: "center" }}>
        <svg width={size * 0.8} height={size * 0.8} viewBox="0 0 32 32">
          <path d="M9 5H23V15L16 27L9 15Z" fill="#2E5BFF" />
          <circle cx="16" cy="10" r="1.8" fill="#0A0B0D" />
        </svg>
      </div>
    ),
    { width: size, height: size, headers: { "cache-control": "public, max-age=604800, immutable" } }
  );
}
