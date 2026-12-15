// Icône d'une lumière posée : une ampoule sur un disque à la couleur de la lumière. Owlbear refuse
// les images data: ; chaque couleur a donc son adresse, /icone/rrggbb.svg, que le site fabrique à la
// demande (functions/icone, et en dev vite.config.ts). Le MJ change l'adresse quand la couleur change.

/** Clarté perçue d'une couleur #rrggbb, de 0 (noir) à 1 (blanc). */
function lightness(color: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255);
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** Icône pour une couleur #rrggbb ; le trait reste lisible sur un disque sombre. */
export function markerSvg(color: string) {
  const ink = lightness(color) < 0.45 ? "#f4ead8" : "#3a2a12";
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">` +
    `<circle cx="32" cy="32" r="29" fill="${color}" stroke="${ink}" stroke-width="4"/>` +
    `<g fill="none" stroke="${ink}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" transform="translate(14 13) scale(1.5)">` +
    `<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-4 10.5c.8.8 1 1.5 1 2.5h6c0-1 .2-1.7 1-2.5A6 6 0 0 0 12 3z"/></g></svg>`;
  return svg;
}

/** Couleur demandée par une adresse d'icône (« ff00aa » ou « ff00aa.svg »), ou null. */
export function markerColor(name: string) {
  const match = /^([0-9a-f]{6})(\.svg)?$/i.exec(name);
  return match ? `#${match[1].toLowerCase()}` : null;
}

/** Adresse de l'icône d'une lumière de cette couleur, sur le site de l'extension. */
export const markerUrl = (color: string, origin: string) => `${origin}/icone/${color.slice(1).toLowerCase()}.svg`;
