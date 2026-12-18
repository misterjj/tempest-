// Recadrer la vue d'Owlbear sur un endroit de la carte : les boutons « Retrouver » du panneau et de
// la palette des zones.

import OBR from "@owlbear-rodeo/sdk";
import { zoneBounds, type Zone } from "./zones";

type Point = { x: number; y: number };

/** La vue se cadre sur ce rectangle de la carte, avec `pad` de marge tout autour. */
export function frameView(min: Point, max: Point, pad: number) {
  const low = { x: min.x - pad, y: min.y - pad };
  const high = { x: max.x + pad, y: max.y + pad };
  return OBR.viewport.animateToBounds({
    min: low,
    max: high,
    width: high.x - low.x,
    height: high.y - low.y,
    center: { x: (low.x + high.x) / 2, y: (low.y + high.y) / 2 },
  });
}

/** La vue se cadre sur ce qui est peint dans la zone, avec un peu de marge ; rien si elle est vide. */
export async function frameZone(zone: Zone) {
  const bounds = zoneBounds(zone);
  if (!bounds) return;
  const pad = Math.max(bounds.max.x - bounds.min.x, bounds.max.y - bounds.min.y) * 0.15;
  await frameView(bounds.min, bounds.max, pad);
}
