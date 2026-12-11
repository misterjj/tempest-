// Centre et forme des objets porteurs de lumière, partagés par le rendu et l'outil Lumières.

import OBR, { isImage, type Item } from "@owlbear-rodeo/sdk";
import { carrierShapeOf, type CarrierShape } from "./carrier-shape";

/**
 * Centre d'un objet, et pour une forme dessinée sa forme (sa lumière part de son bord). La position
 * d'une image (un token) est déjà son centre ; celle d'une forme est son coin haut gauche, celle
 * d'un tracé son premier point : pour eux, le centre vient du cadre qu'Owlbear calcule.
 */
export async function carrierFrame(item: Item): Promise<{ x: number; y: number; shape?: CarrierShape }> {
  const shape = carrierShapeOf(item);
  if (isImage(item)) return { x: item.position.x, y: item.position.y };
  try {
    const { center } = await OBR.scene.items.getItemBounds([item.id]);
    return { x: center.x, y: center.y, shape };
  } catch {
    return { x: item.position.x, y: item.position.y, shape };
  }
}
