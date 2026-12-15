// Cloudflare Pages : /icone/rrggbb.svg rend l'icône d'une lumière de cette couleur (voir src/lamp-marker.ts).
import { markerColor, markerSvg } from "../../src/lamp-marker";

export const onRequestGet = ({ params }: { params: { color?: string | string[] } }) => {
  const color = markerColor(String(params.color ?? ""));
  if (!color) return new Response("Not found", { status: 404 });
  return new Response(markerSvg(color), {
    headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=31536000, immutable", "Access-Control-Allow-Origin": "*" },
  });
};
