// Pictogrammes au trait, dans le style de Spellcast FX : 24 × 24, simple contour, couleur du texte.

import type { WeatherKind } from "../state";

const PATHS = {
  "burst-lightning": '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  "burst-gust": '<path d="M3 8h11a3 3 0 1 0-3-3"/><path d="M3 12h16a3 3 0 1 1-3 3"/><path d="M3 16h7"/>',
  "burst-quake": '<path d="M2 12h3l2-5 3 10 3-12 3 9 2-2h4"/>',
  smoke: '<path d="M6 10c-2 0-3-2-2-3.5S7 5 8 6c0-2 3-3 4.5-1.5C14 3 17 4 17 6.5c2 0 3 2 1.5 3.5"/><path d="M4 14h16"/><path d="M6 18c2-1 4 1 6 0s4-1 6 0"/>',
  pool: '<ellipse cx="12" cy="13" rx="9" ry="6"/><path d="M7 13c1.5-1 3 1 5 0s3.5-1 5 0"/>',
  waterfall: '<path d="M4 4h16"/><path d="M7 4v11M12 4v13M17 4v11"/><path d="M4 19c2 1.5 4-1 6 .5s4 1.5 6 0 3-1 4 0"/>',
  shore: '<path d="M3 9c3-2 5 2 9 0s6-2 9 0"/><path d="M3 14c3-2 5 2 9 0s6-2 9 0"/><path d="M3 20h18" stroke-dasharray="1 3"/>',
  lava: '<path d="M3 15c2-1 3 1 5 0s2-3 4-3 3 3 5 3 3-2 4-2"/><path d="M3 19c2-1 3 1 5 0s3-1 5 0 3 1 5 0"/><path d="M12 9c-1-2 0-4 2-6 0 2 2 3 1 5"/>',
  water: '<path d="M12 3c3 4 6 7 6 11a6 6 0 0 1-12 0c0-4 3-7 6-11z"/><path d="M9 14a3 3 0 0 0 3 3"/>',
  swap: '<path d="M4 8h13l-3-3M20 16H7l3 3"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>',
  reset: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  rain: '<path d="M16 13a4 4 0 0 0-1-7.9A5 5 0 0 0 5.2 7 3.5 3.5 0 0 0 6 13.9"/><path d="M8 16l-1 3M12 16l-1 3M16 16l-1 3"/>',
  snow: '<path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9"/><path d="M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5"/>',
  fog: '<path d="M3 8h13M6 12h15M3 16h11M8 20h10"/>',
  sand: '<path d="M3 8h10a2.5 2.5 0 1 0-2.5-2.5"/><path d="M3 12h15a3 3 0 1 1-3 3"/><path d="M3 16h7"/><circle cx="19" cy="6" r=".6"/><circle cx="21" cy="11" r=".6"/>',
  embers: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
  hail: '<path d="M16 13a4 4 0 0 0-1-7.9A5 5 0 0 0 5.2 7 3.5 3.5 0 0 0 6 13.9"/><circle cx="8" cy="17.5" r="1.3"/><circle cx="12" cy="20.5" r="1.3"/><circle cx="16" cy="17.5" r="1.3"/>',
  leaves: '<path d="M5 19C5 11 10 5 20 4c-1 10-7 15-15 15z"/><path d="M5 19l8-8"/>',
  fireflies: '<circle cx="7" cy="8" r="1.5"/><circle cx="17" cy="6" r="1"/><circle cx="15" cy="15" r="2"/><circle cx="6.5" cy="18" r="1"/><path d="M15 10.5v1M15 18.5v1M10.5 15h1M18.5 15h1"/>',
  clouds: '<path d="M17.5 19a4.5 4.5 0 0 0 .5-9 6 6 0 0 0-11.6 1.5A4 4 0 0 0 7 19z"/>',
  sunrays: '<circle cx="6" cy="6" r="2.5"/><path d="M10 10l9 9M7.5 13l6 6M13 7.5l6 6"/>',
  wind: '<path d="M12.8 19.6A2 2 0 1 0 14 16H2"/><path d="M17.5 8a2.5 2.5 0 1 1 2 4H2"/><path d="M9.8 4.4A2 2 0 1 1 11 8H2"/>',
  heat: '<path d="M8 20c-2-3 2-5 0-8s2-5 0-8M13 20c-2-3 2-5 0-8s2-5 0-8M18 20c-2-3 2-5 0-8s2-5 0-8"/>',
  stars: '<path d="M9 3l1.5 4.5L15 9l-4.5 1.5L9 15l-1.5-4.5L3 9l4.5-1.5z"/><path d="M17.5 13l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9z"/><circle cx="18.5" cy="5" r=".8"/>',
  bubbles: '<circle cx="9" cy="15" r="5"/><circle cx="16.5" cy="7.5" r="3"/><circle cx="18.5" cy="16" r="1.5"/><path d="M6.5 13.5a2.5 2.5 0 0 1 2-2"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 3.9M6.6 6.6C3.8 8.4 2 12 2 12s3.6 7 10 7a9.6 9.6 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  pencil: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  sliders: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  arrow: '<path d="M12 20V4M6 10l6-6 6 6"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
  target: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="1.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z"/>',
  // Onglets du panneau.
  moods: '<path d="M11 3l1.8 5.2L18 10l-5.2 1.8L11 17l-1.8-5.2L4 10l5.2-1.8z"/><path d="M18.5 15l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  filters: '<circle cx="9" cy="9.5" r="5"/><circle cx="15" cy="9.5" r="5"/><circle cx="12" cy="14.5" r="5"/>',
  speaker: '<path d="M4 9.5v5h3.5L12 18V6L7.5 9.5z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  star: '<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  ear: '<path d="M7 9a5 5 0 0 1 10 0c0 3-3 4-3 7a3 3 0 0 1-5.5 1.6"/><path d="M10 9.5a2 2 0 0 1 4 0c0 1.2-1 1.6-1.5 2.5"/>',
  wall: '<rect x="3" y="5" width="18" height="14" rx="1"/><path d="M3 9.7h18M3 14.3h18M9 5v4.7M15 5v4.7M6 9.7v4.6M12 9.7v4.6M18 9.7v4.6M9 14.3V19M15 14.3V19"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  zone: '<path d="M4 7l5-3 6 3 5-3v13l-5 3-6-3-5 3z"/><path d="M9 4v13M15 7v13"/>',
  speakerOff: '<path d="M4 9.5v5h3.5L12 18V6L7.5 9.5z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
  lamp: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-4 10.5c.8.8 1 1.5 1 2.5h6c0-1 .2-1.7 1-2.5A6 6 0 0 0 12 3z"/>',
  // Formes de lumière : une source et ce qu'elle éclaire (en pointillé).
  lampAround: '<circle cx="12" cy="12" r="2.5"/><circle cx="12" cy="12" r="8.5" stroke-dasharray="2 2.6"/>',
  lampCone: '<circle cx="12" cy="19" r="2"/><path d="M10.8 17.2 5 6M13.2 17.2 19 6" /><path d="M5 6q7-4 14 0" stroke-dasharray="2 2.6"/>',
} as const;

export type IconName = keyof typeof PATHS;

export const icon = (name: IconName, className = "") =>
  `<svg class="icon ${className}" viewBox="0 0 24 24" aria-hidden="true">${PATHS[name]}</svg>`;

export const weatherIcon = (kind: WeatherKind) => icon(kind);
