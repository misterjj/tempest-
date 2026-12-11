// Cadre des objets porteurs de lumière, partagé par le rendu et l'outil Lumières.

import OBR, { isImage, type Item } from "@owlbear-rodeo/sdk";
import { halfSizeOf, outlineOf } from "./carrier-shape";

/**
 * Centre, demi-côtés (avant sa rotation) et contour d'un objet : une lumière « forme de l'objet »
 * l'épouse.
 * La position d'une image (un token) est déjà son centre ; celle d'une forme est son coin haut
 * gauche, celle d'un tracé son premier point : pour eux, le centre vient du cadre qu'Owlbear
 * calcule. Les formes et les images ont une taille propre ; les autres (tracés, textes) prennent
 * la taille de ce cadre, sans rotation.
 */
export async function carrierFrame(item: Item, sceneDpi: number) {
  const half = halfSizeOf(item, sceneDpi);
  const outline = outlineOf(item);
  if (half && isImage(item)) return { x: item.position.x, y: item.position.y, ...half, outline };
  try {
    const bounds = await OBR.scene.items.getItemBounds([item.id]);
    return { x: bounds.center.x, y: bounds.center.y, ...(half ?? { halfWidth: bounds.width / 2, halfHeight: bounds.height / 2 }), outline };
  } catch {
    return { x: item.position.x, y: item.position.y, ...(half ?? { halfWidth: 0, halfHeight: 0 }), outline };
  }
}
