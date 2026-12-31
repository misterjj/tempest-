// Hauteur d'une palette : celle de son contenu, tant qu'elle tient à l'écran. Au-delà, le contenu
// défile sous la barre de titre (voir palette.css).

import OBR from "@owlbear-rodeo/sdk";
import { MARGIN } from "./move";

/** Hauteur d'une fenêtre dont le haut est à `top` : jamais plus bas que l'écran, sinon la fin ne se verrait pas. */
export const fittedHeight = (wanted: number, top: number, viewport: number) => Math.min(Math.ceil(wanted), viewport - Math.max(top, MARGIN) - MARGIN);

/** Ajuste la fenêtre `id` à sa barre de titre et à son contenu ; sa place est dans l'adresse (voir floating.ts). */
export function fitWindow(id: string, bar: HTMLElement, content: HTMLElement) {
  const wanted = bar.getBoundingClientRect().height + content.getBoundingClientRect().height;
  const top = Number(new URLSearchParams(location.search).get("top")) || 0;
  OBR.viewport
    .getHeight()
    .then((viewport) => OBR.popover.setHeight(id, fittedHeight(wanted, top, viewport)))
    .catch(() => {});
}
