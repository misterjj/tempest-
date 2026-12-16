// Centre des objets qui portent un son : la position d'Owlbear est le coin d'un rectangle ou d'un
// dessin, et seulement pour une image son point d'ancrage. Le son part du milieu de l'objet.

import OBR from "@owlbear-rodeo/sdk";

type Point = { x: number; y: number };

/** Centre de chaque objet (ceux qui n'existent plus sont absents). */
export async function centersOf(ids: string[]): Promise<Map<string, Point>> {
  const entries = await Promise.all(
    [...new Set(ids)].map(async (id) => {
      try {
        const { center } = await OBR.scene.items.getItemBounds([id]);
        return [[id, { x: center.x, y: center.y }]] as [string, Point][];
      } catch {
        return [];
      }
    }),
  );
  return new Map(entries.flat());
}
