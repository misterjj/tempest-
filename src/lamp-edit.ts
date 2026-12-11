// Édition des lumières sur la carte, partagée par l'outil Lumières et le panneau : trouver celle
// qu'on vise, et ce qu'il faut retirer pour en supprimer.

import type { Lamp } from "./state";

/** Une lumière et le centre de son porteur sur la carte. */
export type LampOnMap = { lamp: Lamp; at: { x: number; y: number } };

/** La lumière dont le centre est le plus proche du point, à moins de `reach`, ou undefined. */
export function nearestLamp(lamps: LampOnMap[], point: { x: number; y: number }, reach: number) {
  let best: LampOnMap | undefined;
  let bestDistance = reach;
  for (const candidate of lamps) {
    const distance = Math.hypot(point.x - candidate.at.x, point.y - candidate.at.y);
    if (distance < bestDistance) [best, bestDistance] = [candidate, distance];
  }
  return best?.lamp;
}

/**
 * Ce qu'il faut faire pour supprimer ces lumières, `present` étant les objets de la scène :
 * - `markers` : icônes à supprimer. Leur lumière part avec elles (voir lamp-carriers.ts), et Ctrl+Z
 *   dans Owlbear rend les deux ;
 * - `dropped` : lumières à retirer de l'état (les autres) ;
 * - `freed` : objets qui ne portent plus aucune lumière, dont la marque est à enlever.
 */
export function planLampRemoval(lamps: Lamp[], ids: string[], present: Set<string>) {
  const chosen = lamps.filter((lamp) => ids.includes(lamp.id));
  const markers = chosen.filter((lamp) => lamp.marker && present.has(lamp.item)).map((lamp) => lamp.item);
  const dropped = chosen.filter((lamp) => !markers.includes(lamp.item)).map((lamp) => lamp.id);
  const stillCarried = new Set(lamps.filter((lamp) => !dropped.includes(lamp.id)).map((lamp) => lamp.item));
  const freed = [...new Set(chosen.filter((lamp) => dropped.includes(lamp.id)).map((lamp) => lamp.item))].filter(
    (item) => item && !stillCarried.has(item) && present.has(item),
  );
  return { markers, dropped, freed };
}
