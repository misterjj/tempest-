// Éclairs de la pluie et de la grêle, calculés sur l'heure de l'ordinateur : le rendu y prend
// l'éclat, et le son le coup de tonnerre. Chaque joueur fait le même calcul, sans message : les
// éclairs tombent ensemble sur tous les écrans (à l'écart près entre les horloges).
// Fichier sans Owlbear ni navigateur.

/** Par fenêtres de 2,5 s, une chance d'éclair, qui tombe dans sa première seconde et demie. */
const WINDOW = 2.5;
/** Après ce temps, l'éclat est éteint (moins de 1 %). */
export const FLASH_SECONDS = 0.7;

/** Hachage entier : même fenêtre, même tirage, sur toutes les machines. */
function hash(n: number, salt: number) {
  let x = Math.imul(n ^ salt, 0x9e3779b1);
  x ^= x >>> 15;
  x = Math.imul(x, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

/** Heure de l'éclair de la fenêtre `bin` (en secondes), ou null s'il n'y en a pas. */
function strikeOf(bin: number, level: number) {
  if (hash(bin, 0x51ed) >= level * 0.45) return null;
  return bin * WINDOW + hash(bin, 0x93a7) * 1.5;
}

/** Éclats d'un éclair `since` secondes après sa chute : un premier coup, puis un second. */
export function flashShape(since: number) {
  if (since <= 0 || since >= FLASH_SECONDS) return 0;
  return Math.min(1, Math.exp(-since * 9) + (since >= 0.18 ? 0.7 * Math.exp(-(since - 0.18) * 12) : 0));
}

/** Éclat à l'heure `t` (secondes), pour une fréquence d'éclairs `level` (0 à 1). */
export function flashAt(level: number, t: number) {
  if (level <= 0) return 0;
  const strike = strikeOf(Math.floor(t / WINDOW), level);
  return strike === null ? 0 : flashShape(t - strike);
}

/** Éclairs qui tombent entre `from` et `to` (secondes). */
export function strikesBetween(level: number, from: number, to: number) {
  const out: number[] = [];
  if (level <= 0) return out;
  for (let bin = Math.floor(from / WINDOW); bin * WINDOW <= to; bin++) {
    const strike = strikeOf(bin, level);
    if (strike !== null && strike >= from && strike < to) out.push(strike);
  }
  return out;
}

/** Prochain éclair après `t`, dans la minute, ou null. */
export function nextStrike(level: number, t: number) {
  return strikesBetween(level, t, t + 60)[0] ?? null;
}
