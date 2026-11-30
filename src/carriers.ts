// Centre des objets porteurs de lumière, partagé par le rendu et l'outil Lumières.

import OBR, { isImage, type Item } from "@owlbear-rodeo/sdk";

/**
 * Centre d'un objet. La position d'une image (un token) est déjà son centre ; celle d'une forme
 * est son coin haut gauche, celle d'un tracé son premier point : pour eux, le centre vient de leur
 * cadre réel, tel qu'Owlbear le calcule.
 */
export async function carrierCenter(item: Item) {
  if (isImage(item)) return { x: item.position.x, y: item.position.y };
  try {
    const { center } = await OBR.scene.items.getItemBounds([item.id]);
    return { x: center.x, y: center.y };
  } catch {
    return { x: item.position.x, y: item.position.y };
  }
}
