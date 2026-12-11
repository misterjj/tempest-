// Lumières portées par une icône posée sur la carte (cachée aux joueurs) : on la déplace et on la
// supprime comme un pion. Ce module rapproche les icônes de la scène et les lumières de l'état.

import { LAMP_KEY, LAMP_MARKER_KEY, type Lamp } from "./state";

/** Objet qui porte une lumière : un pion éclairé ou une icône de lumière posée. */
export function carriesLamp(item: { metadata: Record<string, unknown> }) {
  return item.metadata[LAMP_KEY] !== undefined || item.metadata[LAMP_MARKER_KEY] !== undefined;
}

/**
 * Lumières après un changement des icônes de la scène, ou null si rien ne change.
 * - Une icône supprimée emporte sa lumière, gardée dans `removed` : si l'icône revient (Ctrl+Z),
 *   elle retrouve ses réglages.
 * - Une icône sans lumière (copiée-collée) en reçoit une, tant que la limite le permet.
 */
export function reconcileMarkers(lamps: Lamp[], markers: string[], removed: Map<string, Lamp>, fresh: (item: string) => Lamp, limit: number): Lamp[] | null {
  const present = new Set(markers);
  const kept = lamps.filter((lamp) => !lamp.marker || present.has(lamp.item));
  for (const lamp of lamps) if (!kept.includes(lamp)) removed.set(lamp.item, lamp);
  const carried = new Set(kept.map((lamp) => lamp.item));
  const added = markers
    .filter((item) => !carried.has(item))
    .slice(0, Math.max(0, limit - kept.length))
    .map((item) => {
      const lamp = removed.get(item) ?? fresh(item);
      removed.delete(item);
      return lamp;
    });
  return kept.length === lamps.length && !added.length ? null : [...kept, ...added];
}
