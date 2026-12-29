// Shaders SkSL de Tempest!. Effets « VIEWPORT » posés en (0, 0) : `coord` est la position sur
// la carte, et `view` la convertit en position à l'écran (doc Owlbear : vec3(coord, 1) * view).
// Les couleurs sont renvoyées prémultipliées par l'opacité, comme l'attend Owlbear.
//
// Owlbear fournit déjà size, position, scale, rotation, model, view, modelView et time :
// ne jamais déclarer un uniform personnel sous l'un de ces noms avec un autre type
// (le shader ne se charge plus, et la carte devient noire).

import { LIVE_MAIN } from "./wall-live";
import { optionsOf, type FilterKind, type LampAnimation, type LampShape, type LeafShape, type WeatherKind } from "../state";
import { MASK_HELPERS } from "./mask";
import { FOLDED_OUTLINES, type CarrierOutline } from "../carrier-shape";

export const HEADER = `
uniform float time;
uniform float unit;
// time est l'heure Unix en secondes : trop grand pour animer sans perdre en précision.
float clock() {
  return mod(time, 1000.0);
}
// Hachage sans sinus : moins cher, et stable sur toutes les cartes graphiques.
float rnd(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(rnd(i), rnd(i + vec2(1.0, 0.0)), f.x), mix(rnd(i + vec2(0.0, 1.0)), rnd(i + vec2(1.0, 1.0)), f.x), f.y);
}
// Bruit fractal ; le niveau de qualité règle le nombre d'octaves (2 à 4).
float fbm(vec2 p, float octaves) {
  float value = 0.0;
  float amplitude = 0.5;
  for (int i = 0; i < 4; i++) {
    if (float(i) >= octaves) break;
    value += amplitude * vnoise(p);
    p = p * 2.03 + vec2(17.0, 9.0);
    amplitude *= 0.5;
  }
  return value;
}
`;

/**
 * Réglages communs des effets météo. Tout est exprimé en cases (`unit`) : les gouttes gardent la
 * même taille quelle que soit la carte. `angle` : sens du mouvement, 180 = vers le bas de l'écran.
 * `speed` : multiplicateur de la vitesse naturelle de l'effet (1 = naturelle).
 * `density` : 0 à 1, déjà réduite selon la qualité. `layers` : 1 à 3 selon la qualité.
 */
const WEATHER_UNIFORMS = `
uniform float angle;
uniform float speed;
uniform float density;
uniform float drops;
uniform float opacity;
uniform float layers;
uniform vec3 tint;
uniform float turbulence;
uniform float gusts;
uniform float variety;
uniform float patches;
`;

/** Uniforms des options de la météo (o_<option>) : seules celles de son type sont déclarées. */
const optionUniforms = (kind: WeatherKind) => optionsOf(kind).map((key) => `uniform float o_${key};`).join("\n");

/**
 * Outils des effets naturels. `travel` donne le chemin parcouru : avec des rafales, la vitesse
 * monte et retombe, mais le chemin reste continu (une vitesse variable multipliée par le temps
 * ferait sauter les particules). Sa dérivée ne descend jamais sous 0 : rien ne recule.
 */
const NATURAL = `
float travel(float base) {
  float c = clock();
  return base * (c + gusts * (sin(c * 0.37) + 0.6 * sin(c * 0.83 + 1.3)));
}
// -1 à 1 : la rafale en cours, au même rythme que travel.
float gustWave() {
  float c = clock();
  return (0.37 * cos(c * 0.37) + 0.498 * cos(c * 0.83 + 1.3)) / 0.868;
}
// Taille d'une particule : identique sans variété, de 0,45 à 1,55 fois au maximum.
float sizeOf(float seed) {
  return mix(1.0, 0.45 + 1.1 * fract(seed * 13.7), variety);
}
`;

/**
 * Direction, déformation du champ (turbulence), rafales et nappes : communs à toutes les météos.
 * Leurs bruits coûtent autant que les particules elles-mêmes : en basse qualité, deux ondes
 * remplacent ceux de la turbulence, et un réglage à zéro retire son code. Le code change plutôt que
 * de tester qualité ou réglage dans le shader : sur la carte graphique, un tel test coûte presque
 * autant que ce qu'il évite.
 */
function setup({ low, turbulent, patchy }: Required<Pick<WeatherLook, "low" | "turbulent" | "patchy">>) {
  const warp = low
    ? "0.5 * vec2(sin(at.y * 2.1 + at.x * 0.6 + clock() * 0.9), sin(at.x * 1.7 - at.y * 0.5 - clock() * 0.7))"
    : "vec2(vnoise(at + clock() * 0.15), vnoise(at + 7.3 - clock() * 0.12)) - 0.5";
  // Turbulence : le champ entier ondule lentement, comme poussé par des remous.
  const turbulence = `
  vec2 at = p / (size * 3.0);
  vec2 warp = ${warp};
  p += side * warp.x * turbulence * size * 1.4 + down * warp.y * turbulence * size * 0.6;`;
  // Nappes : plus dense par endroits, qui avancent.
  const patches = `
  float clump = smoothstep(0.2, 0.8, vnoise((coord - down * travel(size * 1.5)) / (size * 10.0)));
  dens *= mix(1.0, clump * 1.7, patches);`;
  return `
  float a = radians(angle);
  vec2 down = vec2(sin(a), -cos(a));
  vec2 side = vec2(-down.y, down.x);
  float size = unit * drops;${turbulent ? turbulence : ""}
  // Rafales : plus dense quand le vent forcit.
  float dens = density * (1.0 + gusts * 0.35 * gustWave());${patchy ? patches : ""}
`;
}

/** Éclairs, pour la pluie et la grêle. */
const LIGHTNING = `
  // Éclairs : par fenêtres de 2,5 s, une chance de coup de tonnerre, avec un double éclat.
  if (o_lightning > 0.0) {
    float window = clock() * 0.4;
    float bin = floor(window);
    float flash = 0.0;
    if (rnd(vec2(bin, 3.7)) < o_lightning * 0.45) {
      float since = fract(window) * 2.5 - rnd(vec2(bin, 9.1)) * 1.5;
      if (since > 0.0) flash = exp(-since * 9.0) + 0.7 * exp(-max(since - 0.18, 0.0) * 12.0) * step(0.18, since);
    }
    flash = clamp(flash, 0.0, 1.0);
    color = mix(color, vec3(1.0, 1.0, 0.97), flash);
    alpha = max(alpha, flash * 0.45);
  }`;

/** Corps de chaque météo : calcule `alpha` (0 à 1) et `color`. */
/**
 * Mouvement de chaque forme des feuilles : vitesse de chute, tours sur elle-même, balancement,
 * vitesse de retournement et taille (demi-longueur, en fraction de cellule).
 */
const LEAF_MOTION: Record<LeafShape, { fall: number; spin: number; sway: number; flip: number; size: number }> = {
  leaf: { fall: 1, spin: 1.3, sway: 1, flip: 1.7, size: 0.2 },
  maple: { fall: 1, spin: 1, sway: 1, flip: 1.4, size: 0.2 },
  // Le pétale plane : il tombe lentement et dérive beaucoup.
  petal: { fall: 0.6, spin: 0.9, sway: 1.5, flip: 1.2, size: 0.12 },
  // La plume se balance comme un pendule (voir sa rotation), sans tourner sur elle-même.
  feather: { fall: 0.5, spin: 0, sway: 1.5, flip: 0.6, size: 0.24 },
  // Les confettis papillonnent vite ; les pièces tombent droit en se retournant.
  confetti: { fall: 0.9, spin: 2.2, sway: 0.8, flip: 4, size: 0.09 },
  coin: { fall: 1.6, spin: 0.3, sway: 0.4, flip: 3, size: 0.1 },
};

/**
 * Dessin d'une particule, dans son repère tourné `d` (unités de cellule). Disponibles : len (demi-
 * longueur), flip (0,3 à 1 : la forme paraît plus étroite en se retournant), turn (-1 à 1, la face
 * vue), seed. Chaque forme pose `shape` (couverture, 0 à 1) et `own` (sa couleur).
 */
const LEAF_DRAW: Record<LeafShape, string> = {
  // Ovale pointu, nervure plus sombre ; la couleur varie un peu d'une feuille à l'autre.
  leaf: `
    float wid = len * 0.55 * flip * (1.0 - 0.6 * min(abs(d.x) / len, 1.0)) + 0.0001;
    shape = 1.0 - smoothstep(0.8, 1.0, length(vec2(d.x / len, d.y / wid)));
    vec3 hue = mix(tint, tint * vec3(1.2, 0.75, 0.55), fract(seed * 5.3) * variety);
    float vein = (1.0 - smoothstep(0.0, wid * 0.18 + 0.004, abs(d.y))) * step(abs(d.x), len * 0.8);
    own = hue * (0.75 + 0.25 * flip) * (1.0 - 0.3 * vein);`,
  // Feuille d'automne à cinq lobes pointus (érable), nervures vers chaque pointe, et sa queue.
  maple: `
    vec2 q = vec2(d.x, d.y / flip);
    float ang = atan(q.y, q.x);
    float reach = len * (0.45 + 0.55 * pow(abs(cos(ang * 2.5)), 3.0));
    float r = length(q);
    float stem = (1.0 - smoothstep(len * 0.03, len * 0.07, abs(q.y))) * step(-len * 1.25, q.x) * step(q.x, 0.0);
    shape = max(1.0 - smoothstep(reach * 0.88, reach, r), stem);
    vec3 hue = mix(tint, tint * vec3(1.25, 0.6, 0.35), fract(seed * 5.3) * variety);
    hue = mix(hue, vec3(0.95, 0.72, 0.18), fract(seed * 9.1) * variety * 0.45);
    float vein = (1.0 - smoothstep(0.0, 0.12, abs(sin(ang * 2.5)))) * step(r, reach * 0.85);
    own = hue * (0.75 + 0.25 * flip) * (1.0 - 0.28 * vein);`,
  // Pétale de cerisier : ovale encoché au bout, plus clair vers la pointe.
  petal: `
    vec2 q = vec2(d.x / len, d.y / (len * 0.68 * flip));
    float body = 1.0 - smoothstep(0.85, 1.0, length(vec2(q.x, q.y * (1.0 + 0.35 * smoothstep(0.2, -1.0, q.x)))));
    float notch = 1.0 - smoothstep(0.22, 0.32, length(vec2(q.x - 1.02, q.y * 0.8)));
    shape = body * (1.0 - notch);
    vec3 hue = mix(tint, vec3(1.0, 0.96, 0.97), fract(seed * 5.3) * variety * 0.6);
    own = mix(hue * vec3(0.92, 0.72, 0.8), min(hue * 1.08 + 0.05, vec3(1.0)), smoothstep(-0.9, 0.5, q.x)) * (0.82 + 0.18 * flip);`,
  // Plume : tuyau clair qui dépasse en pointe, barbes plus sombres en chevrons, bord effiloché.
  feather: `
    vec2 q = vec2(d.x / len, d.y / (len * 0.42 * (0.5 + 0.5 * flip)));
    float barbs = fract(q.x * 7.0 + abs(q.y) * 2.2 + seed * 3.0);
    float edge = 1.0 - 0.18 * barbs;
    float vane = (1.0 - smoothstep(0.8 * edge, edge, length(vec2(q.x * 1.0, q.y)))) * step(-0.75, q.x);
    float shaft = (1.0 - smoothstep(0.03, 0.07, abs(d.y) / len)) * step(-1.15, q.x) * step(q.x, 0.95);
    shape = max(vane, shaft);
    vec3 hue = tint * mix(1.0, 0.8, fract(seed * 5.3) * variety);
    own = mix(hue * (0.78 + 0.22 * smoothstep(0.0, 0.5, barbs)), min(hue * 1.15 + 0.08, vec3(1.0)), shaft) * (0.8 + 0.2 * flip);`,
  // Confettis : petits rectangles (ou rubans), de toutes les couleurs si aucune n'est choisie.
  confetti: `
    float strip = step(0.72, fract(seed * 3.3));
    vec2 q = vec2(d.x / (len * (1.0 + 1.4 * strip)), d.y / (len * 0.55 * flip));
    shape = (1.0 - smoothstep(0.8, 1.0, abs(q.x))) * (1.0 - smoothstep(0.8, 1.0, abs(q.y)));
    vec3 party = clamp(0.55 + 0.6 * cos(6.2832 * (fract(seed * 7.7) + vec3(0.0, 0.33, 0.67))), 0.0, 1.0);
    vec3 hue = mix(tint * (0.75 + 0.4 * fract(seed * 7.7) * variety), party, multi);
    own = hue * (0.55 + 0.45 * flip);`,
  // Pièce d'or : un disque qui se retourne (il s'amincit de profil) et brille quand il fait face.
  coin: `
    float face = abs(turn);
    float r = length(vec2(d.x / (len * (0.1 + 0.9 * face)), d.y / len));
    shape = 1.0 - smoothstep(0.82, 1.0, r);
    float rim = smoothstep(0.62, 0.72, r);
    vec3 hue = tint * mix(1.0, 0.85, fract(seed * 5.3) * variety);
    own = hue * mix(0.95 + 0.2 * (1.0 - r), 0.62, rim) * (0.55 + 0.45 * face);
    own = mix(own, vec3(1.0, 0.97, 0.85), pow(face, 14.0) * 0.75);`,
};

/** Feuilles, pétales ou objets qui tombent en tournoyant et se retournent. */
function leavesBody(shape: LeafShape) {
  const m = LEAF_MOTION[shape];
  const f = (value: number) => value.toFixed(2);
  // La plume oscille autour de l'horizontale, en phase avec son balancement ; le reste tourne.
  const rot = shape === "feather" ? "(seed - 0.5) * 0.6 + 0.55 * cos(c + seed * 6.28)" : `c * ${f(m.spin)} + seed * 6.28`;
  return `
  for (int i = 0; i < 3; i++) {
    float depth = float(i);
    if (depth >= layers) break;
    float cellSize = size * (1.3 + 0.4 * depth);
    float fall = size * (1.2 + 0.5 * depth) * speed * ${f(m.fall)};
    vec2 g = vec2(dot(p, side), dot(p, down) - travel(fall)) / cellSize + depth * vec2(6.1, 2.9);
    vec2 cell = floor(g);
    float seed = rnd(cell + depth * 37.0);
    if (seed > dens * 0.7) continue;
    float c = clock() * (0.8 + seed) * (0.6 + turbulence);
    vec2 d = g - cell - vec2(0.5 + ${f(m.sway)} * (0.1 + turbulence * 0.1) * sin(c + seed * 6.28), 0.5);
    float rot = ${rot};
    d = vec2(cos(rot) * d.x - sin(rot) * d.y, sin(rot) * d.x + cos(rot) * d.y);
    float turn = sin(c * ${f(m.flip)} + seed * 4.0);
    // En se retournant, la particule paraît plus étroite.
    float flip = 0.3 + 0.7 * abs(turn);
    float len = ${f(m.size)} * sizeOf(seed) * (1.0 - 0.15 * depth);
    float shape = 0.0;
    vec3 own = tint;
    ${LEAF_DRAW[shape]}
    if (shape * (0.95 - 0.15 * depth) > alpha) {
      alpha = shape * (0.95 - 0.15 * depth);
      color = clamp(own, 0.0, 1.0);
    }
  }`;
}

/**
 * Sable : voile étiré dans le sens du vent, et grains rapides. En basse qualité, moins de bruits
 * superposés, surtout dans les tourbillons, de loin l'effet le plus coûteux.
 */
function sandBody(low: boolean) {
  // Un tourbillon coûte par pixel qu'il couvre : en basse qualité, moins nombreux, et leur jupe et
  // leur ombre s'arrêtent plus près du cœur.
  const whirlShare = low ? "0.35" : "0.6";
  const whirlReach = low ? "2.0" : "2.6";
  const whirlFade = low ? "1.3" : "1.7";
  return `
  float along = dot(p, down);
  float across = dot(p, side);
  float d1 = min(dens, 1.0);
  // Bouffées : grandes nappes étirées dans le vent, déformées entre elles pour moutonner.
  vec2 q = vec2((along - travel(size * 7.0 * speed)) / (size * 14.0), across / (size * 4.0));
  vec2 warp2 = ${low ? "vec2(0.0)" : "vec2(vnoise(q * 0.5 + vec2(0.0, clock() * 0.04)), vnoise(q * 0.5 + vec2(5.2, 1.3))) - 0.5"};
  float sheet = fbm(q + warp2 * vec2(1.2, 0.5), layers + 1.0);
  float thick = smoothstep(0.3, 0.8, sheet);
  // Un voile léger partout, des bouffées plus épaisses par endroits.
  float haze = (0.12 + 0.55 * thick) * (0.3 + 0.7 * d1);
  // Filets de sable rasants : longs, très fins, rapides, groupés en bandes qui vont et viennent.
  vec2 r = vec2((along - travel(size * 18.0 * speed)) / (size * 2.8), across / (size * 0.07));
  float thread = smoothstep(0.62, 0.92, ${low ? "0.12 + 0.76 * vnoise(r)" : "vnoise(r) * 0.7 + vnoise(r * vec2(2.1, 1.0) + 3.1) * 0.3"});
  float band = smoothstep(0.35, 0.75, vnoise(vec2((along - travel(size * 9.0 * speed)) / (size * 5.0), across / (size * 1.2))));
  float threads = thread * band * (0.25 + 0.45 * d1) * mix(1.0, 0.6 + 0.8 * fract(sheet * 7.0), variety * 0.5);
  alpha = max(haze, threads);
  // Plus sombre là où c'est épais, plus clair dans les filets.
  color = tint * mix(1.06, 0.82, thick);
  color = mix(color, tint * 1.15, threads);
  // Tourbillons de poussière vus du dessus : un cœur dense qui tourne sur lui-même, des bras de
  // poussière en spirale, une jupe de sable soulevé autour, et son ombre sur le sol. Ils naissent,
  // errent lentement avec le vent et s'effacent.
  if (o_whirls > 0.0) {
    vec2 wg = (p - down * travel(size * 1.5 * speed)) / (size * 10.0);
    // Placés au hasard dans leur case : on regarde les quatre cases les plus proches, pour qu'un
    // tourbillon qui déborde sur la voisine ne soit jamais coupé.
    vec2 base = floor(wg - 0.5);
    for (int k = 0; k < 4; k++) {
      vec2 wc = base + vec2(float(k - (k / 2) * 2), float(k / 2));
      float ws = rnd(wc + 43.0);
      if (ws >= o_whirls * ${whirlShare}) continue;
      float life = fract(clock() * 0.05 * (0.7 + ws) + ws * 5.0);
      float grow = smoothstep(0.0, 0.15, life) * (1.0 - smoothstep(0.75, 1.0, life));
      vec2 center = vec2(0.2 + 0.6 * rnd(wc + 7.0), 0.2 + 0.6 * rnd(wc + 19.0))
        + 0.08 * vec2(sin(clock() * 0.21 + ws * 9.0), cos(clock() * 0.17 + ws * 4.0));
      float radius = (0.12 + 0.07 * fract(ws * 7.3)) * (0.75 + 0.25 * grow);
      vec2 d = (wg - wc - center) / radius;
      float rr = length(d);
      if (rr >= ${whirlReach}) continue;
      // Tout s'éteint avant la limite du calcul : aucun bord net.
      float reach = 1.0 - smoothstep(${whirlFade}, ${whirlReach}, rr);
      // Ombre portée, décalée comme par un soleil haut.
      vec2 ds = d - vec2(0.9, 0.7);
      float shadow = exp(-dot(ds, ds) * 0.9) * 0.55 * grow * reach;
      // Bord déchiqueté : le rayon varie avec l'angle, et bouge.
      float spin = clock() * (1.8 + ws);
      vec2 dir = d / max(rr, 0.001);
      float rough = rr * (1.0 + 0.45 * (${low ? "0.75 * vnoise" : "fbm"}(dir * 1.7 + vec2(spin * 0.3, ws * 9.0)${low ? "" : ", 2.0"}) - 0.5));
      // Rotation d'un bloc : bras en spirale, et filaments plus fins enroulés plus serré.
      float turn = atan(d.y, d.x) + rr * 1.6 - spin;
      vec2 sp = vec2(cos(turn), sin(turn)) * rr * 3.4 + vec2(clock() * 0.15, ws * 17.0);
      float turn2 = atan(d.y, d.x) + rr * 5.5 - spin * 1.3;
      vec2 sp2 = vec2(cos(turn2), sin(turn2)) * rr * 6.0 + vec2(ws * 5.0, clock() * 0.1);
      float arms = smoothstep(0.3, 0.75, ${low ? "1.25 * fbm(sp, 2.0)" : "fbm(sp, 4.0)"});
      float threadsW = smoothstep(0.6, 0.85, vnoise(sp2)) * (1.0 - smoothstep(0.4, 1.6, rr)) * 0.7;
      float body = exp(-rough * rough * 1.4);
      float skirt = exp(-rough * rough * 0.6) * 0.45;
      float devil = min(1.0, body * (0.7 + 0.3 * arms) + skirt * max(arms, threadsW)) * grow * reach;
      color = mix(color, tint * 0.3, shadow * (1.0 - devil));
      alpha = max(alpha, shadow);
      // Poussière dense plus sombre, bras et filaments éclairés plus clairs.
      float lit = max(arms * (0.3 + 0.7 * body), threadsW);
      color = mix(color, tint * mix(0.74, 1.1, lit), devil);
      alpha = max(alpha, devil * 0.95);
    }
  }`;
}

const BODIES: Record<WeatherKind, string> = {
  // Traits fins sur trois profondeurs, éclaboussures et éclairs en option.
  rain: `
  for (int i = 0; i < 3; i++) {
    float depth = float(i);
    if (depth >= layers) break;
    float width = size * (0.16 + 0.07 * depth);
    float height = size * (0.9 + 0.5 * depth);
    float fall = size * (10.0 + 4.0 * depth) * speed;
    vec2 g = vec2(dot(p, side) / width, (dot(p, down) - travel(fall)) / height) + depth * vec2(13.7, 7.3);
    vec2 cell = floor(g);
    float seed = rnd(cell + depth * 31.0);
    if (seed > dens) continue;
    vec2 f = g - cell;
    float sway = turbulence * 0.2 * sin(clock() * (1.5 + seed * 2.0) + seed * 6.28);
    float x = abs(f.x - 0.2 - 0.6 * fract(seed * 7.13) - sway) * width;
    float thin = size * 0.022 * sizeOf(seed);
    float len = min(0.35 + 0.35 * fract(seed * 3.71), 0.7) * mix(1.0, 0.6 + 0.8 * fract(seed * 5.1), variety);
    len = min(len, 0.9);
    // Chaque goutte démarre à sa propre hauteur dans sa case : pas de rangées alignées.
    float fy = f.y - fract(seed * 9.73) * (1.0 - len);
    // Bornes dans l'ordre : smoothstep inversé n'est pas garanti partout.
    float streak = (1.0 - smoothstep(0.0, thin, x)) * smoothstep(0.0, 0.15, fy) * (1.0 - smoothstep(len - 0.15, len, fy));
    // La goutte est en tête : la traînée pâlit derrière elle.
    streak *= 0.45 + 0.55 * smoothstep(0.0, len, fy);
    alpha = max(alpha, streak * (0.4 + 0.3 * depth));
  }
  // Éclaboussures : des ronds d'impact au sol, qui s'élargissent et s'effacent. Chaque case a son
  // rythme ; à chaque nouvel impact, on tire à nouveau s'il tombe, où et de quelle taille : les
  // ronds ne reviennent pas au même endroit.
  if (o_splashes > 0.0) {
    vec2 sg = coord / (size * 0.9);
    vec2 sc = floor(sg);
    float ss = rnd(sc + 91.0);
    float st = clock() * (1.2 + ss) + ss * 7.0;
    float sn = rnd(sc + floor(st) * vec2(17.31, 5.73) + 91.0);
    if (sn < dens * o_splashes * 1.2) {
      float life = fract(st);
      vec2 sf = sg - sc - (0.25 + 0.5 * vec2(fract(sn * 3.1), fract(sn * 5.7)));
      float r = life * 0.28 * sizeOf(sn);
      float ring = (1.0 - smoothstep(0.0, 0.035, abs(length(sf) - r))) * (1.0 - life);
      alpha = max(alpha, ring * 0.7);
    }
  }
  // Voile de pluie : une brume claire qui passe en rideaux pendant les grosses averses.
  if (o_veil > 0.0) {
    float sheet = fbm(vec2(dot(p, side) / (size * 6.0), (dot(p, down) - travel(size * 6.0 * speed)) / (size * 12.0)), layers);
    float haze = o_veil * min(dens * 1.5, 1.0) * (0.12 + 0.3 * smoothstep(0.35, 0.75, sheet));
    alpha = alpha + haze * (1.0 - alpha);
  }
${LIGHTNING}`,
  // Flocons ronds qui tombent lentement en se balançant.
  snow: `
  for (int i = 0; i < 3; i++) {
    float depth = float(i);
    if (depth >= layers) break;
    float cellSize = size * (0.5 + 0.3 * depth);
    float fall = size * (0.75 + 0.45 * depth) * speed;
    vec2 g = vec2(dot(p, side), dot(p, down) - travel(fall)) / cellSize + depth * vec2(5.1, 3.7);
    vec2 cell = floor(g);
    float seed = rnd(cell + depth * 17.0);
    if (seed > dens) continue;
    vec2 f = g - cell;
    float swing = 0.1 + turbulence * 0.3;
    vec2 center = vec2(0.5 + swing * sin(clock() * (0.8 + seed) + seed * 6.28), 0.5 + 0.3 * (fract(seed * 5.3) - 0.5));
    // Flocon doux : un cœur clair et un bord flou ; les plus proches sont plus gros.
    float r = (0.07 + 0.06 * fract(seed * 7.1)) * (0.75 + 0.25 * depth) * sizeOf(seed);
    float dd = length(f - center);
    float flake = (1.0 - smoothstep(r * 0.2, r, dd)) * 0.75 + exp(-dd * dd / (r * r * 0.08)) * 0.25;
    alpha = max(alpha, flake * (0.7 + 0.15 * depth));
  }
  // Flocons proches : gros flocons flous qui passent devant, plus vite, pour la profondeur.
  if (o_nearFlakes > 0.0) {
    float cellSize = size * 2.4;
    vec2 g = vec2(dot(p, side), dot(p, down) - travel(size * 2.6 * speed)) / cellSize + vec2(2.3, 8.1);
    vec2 cell = floor(g);
    float seed = rnd(cell + 71.0);
    if (seed < dens * o_nearFlakes * 0.6) {
      vec2 center = vec2(0.5 + 0.25 * sin(clock() * (0.5 + seed) + seed * 6.28), 0.5);
      float r = (0.07 + 0.05 * fract(seed * 7.1)) * sizeOf(seed);
      float bokeh = 1.0 - smoothstep(r * 0.1, r, length(g - cell - center));
      alpha = max(alpha, bokeh * 0.5);
    }
  }`,
  // Nappes de brume qui dérivent ; la variété change la taille des nappes.
  fog: `
  vec2 drift = down * travel(size * 0.4 * speed);
  float n = fbm((p - drift) / (size * 4.0), layers + 1.0);
  float n2 = fbm((p + drift * 0.6) / (size * mix(9.0, 15.0, variety)) + 3.7, layers);
  float cover = smoothstep(0.75 - dens * 0.55, 0.95, n * 0.65 + n2 * 0.55);
  alpha = cover * (0.35 + 0.55 * min(dens, 1.0));
  // Du relief : les nappes épaisses sont plus claires, les bords plus gris.
  color = tint * mix(0.86, 1.06, smoothstep(0.2, 0.9, cover));
  // Volutes : de longs filaments étirés dans le sens du vent.
  if (o_wisps > 0.0) {
    vec2 q = vec2(dot(p - drift * 1.6, down) / (size * 9.0), dot(p, side) / (size * 1.1));
    float strand = smoothstep(0.55, 0.8, fbm(q + vec2(0.0, clock() * 0.03), layers + 1.0));
    alpha = max(alpha, strand * o_wisps * (0.3 + 0.4 * min(dens * 1.5, 1.0)));
  }`,
  sand: sandBody(false),
  // Points incandescents qui montent en vacillant.
  embers: `
  vec3 hot = vec3(1.0, 0.92, 0.6);
  float glowSum = 0.0;
  for (int i = 0; i < 3; i++) {
    float depth = float(i);
    if (depth >= layers) break;
    float cellSize = size * (0.9 + 0.4 * depth);
    float rise = size * (0.9 + 0.4 * depth) * speed;
    vec2 g = vec2(dot(p, side), dot(p, down) - travel(rise)) / cellSize + depth * vec2(9.3, 2.1);
    vec2 cell = floor(g);
    float seed = rnd(cell + depth * 23.0);
    if (seed > dens * 0.6) continue;
    vec2 f = g - cell;
    float swing = 0.1 + turbulence * 0.35;
    vec2 center = vec2(0.5 + swing * sin(clock() * (0.7 + seed) + seed * 9.0), 0.5);
    float r = (0.03 + 0.02 * fract(seed * 3.3)) * sizeOf(seed);
    float d = length(f - center);
    // Lueur : un halo chaud plus large autour du point.
    float glow = exp(-d * d / (r * r)) + o_glow * 0.4 * exp(-d * d / (r * r * 12.0));
    float flicker = 0.6 + 0.4 * sin(clock() * (4.0 + seed * 6.0) + seed * 20.0);
    // Crépitement : vacillement plus profond, et de brefs éclats.
    float pop = step(1.0 - o_crackle * 0.3, rnd(vec2(seed * 91.0 + depth, floor(clock() * 10.0 + seed * 7.0))));
    flicker = mix(flicker, flicker * flicker * 0.6 + pop * 1.4, o_crackle);
    float life = smoothstep(0.0, 0.3, f.y) * (1.0 - smoothstep(0.7, 1.0, f.y));
    glowSum = max(glowSum, glow * flicker * life);
  }
  alpha = glowSum;
  color = mix(color, hot, smoothstep(0.5, 1.0, glowSum) * 0.6);`,
  // Grêlons rapides, et des rebonds au sol avec un petit choc.
  hail: `
  for (int i = 0; i < 3; i++) {
    float depth = float(i);
    if (depth >= layers) break;
    float cellSize = size * (0.55 + 0.2 * depth);
    float fall = size * (7.0 + 3.0 * depth) * speed;
    vec2 g = vec2(dot(p, side), dot(p, down) - travel(fall)) / cellSize + depth * vec2(3.3, 9.1);
    vec2 cell = floor(g);
    float seed = rnd(cell + depth * 41.0);
    if (seed > dens) continue;
    vec2 d = g - cell - vec2(0.25 + 0.5 * fract(seed * 7.3), 0.5);
    float r = (0.07 + 0.04 * fract(seed * 3.1)) * sizeOf(seed) * (1.0 - 0.15 * depth);
    // Grêlon rond et glacé, avec un reflet, et une courte traînée derrière lui.
    float pellet = 1.0 - smoothstep(r * 0.7, r, length(d));
    float shine = 1.0 - smoothstep(0.0, r * 0.55, length(d + vec2(r * 0.3, r * 0.3)));
    float trail = (1.0 - smoothstep(r * 0.15, r * 0.6, abs(d.x))) * step(d.y, 0.0) * (1.0 - smoothstep(0.0, r * 6.0, -d.y)) * 0.35;
    float a = max(pellet, trail) * (0.95 - 0.2 * depth);
    if (a > alpha) {
      alpha = a;
      color = mix(tint * vec3(0.82, 0.9, 1.0), vec3(1.0), shine * pellet);
    }
  }
  {
    vec2 bg = coord / (size * 1.1);
    vec2 bc = floor(bg);
    float bs = rnd(bc + 57.0);
    if (bs < dens * 0.8) {
      float life = fract(clock() * (1.5 + bs) + bs * 7.0);
      vec2 start = 0.3 + 0.4 * vec2(fract(bs * 3.1), fract(bs * 5.7));
      vec2 hop = normalize(vec2(fract(bs * 11.3) - 0.5, fract(bs * 17.9) - 0.5) + 0.001);
      vec2 at = bg - bc;
      float height = 4.0 * life * (1.0 - life);
      float r = 0.05 * (1.0 + height * 0.6) * sizeOf(bs);
      float bounce = (1.0 - smoothstep(r * 0.5, r, length(at - start - hop * life * 0.22))) * (1.0 - life * 0.7);
      float ring = (1.0 - smoothstep(0.0, 0.03, abs(length(at - start) - life * 0.5))) * (1.0 - smoothstep(0.0, 0.35, life));
      alpha = max(alpha, max(bounce * 0.85, ring * 0.5));
    }
  }
${LIGHTNING}`,
  // Feuilles, pétales ou objets qui tombent en tournoyant et se retournent (voir leavesBody).
  leaves: leavesBody("leaf"),
  // Lucioles : des points qui errent et s'allument doucement.
  fireflies: `
  vec3 hot = vec3(1.0, 1.0, 0.8);
  float glowSum = 0.0;
  for (int i = 0; i < 3; i++) {
    float depth = float(i);
    if (depth >= layers) break;
    float cellSize = size * (1.6 + 0.6 * depth);
    vec2 g = vec2(dot(p, side), dot(p, down) - travel(size * 0.25 * speed)) / cellSize + depth * vec2(4.1, 7.7);
    vec2 cell = floor(g);
    float seed = rnd(cell + depth * 29.0);
    if (seed > dens * 0.7) continue;
    float c = clock() * (0.25 + 0.2 * seed) * (0.5 + turbulence);
    vec2 wander = vec2(sin(c + seed * 6.28) + 0.3 * sin(c * 2.3 + seed * 3.0), cos(c * 0.8 + seed * 9.0) + 0.3 * sin(c * 1.7)) / 1.3;
    float d = length(g - cell - 0.5 - 0.3 * wander);
    float r = 0.035 * sizeOf(seed);
    float light = exp(-d * d / (r * r)) + o_glow * 0.45 * exp(-d * d / (r * r * 16.0));
    float pulse = smoothstep(0.3, 1.0, 0.5 + 0.5 * sin(clock() * (0.6 + seed * 0.8) + seed * 30.0));
    glowSum = max(glowSum, light * pulse);
  }
  alpha = glowSum;
  color = mix(color, hot, smoothstep(0.6, 1.0, glowSum) * 0.5);`,
  // Ombres de grands nuages qui glissent sur la carte, et se déforment lentement.
  clouds: `
  vec2 q = (p - down * travel(size * 0.8 * speed)) / (size * mix(14.0, 22.0, variety));
  float morph = clock() * 0.02 * (0.5 + turbulence * 2.0);
  float v = fbm(q + vec2(morph, -morph * 0.7), layers + 1.0) * 0.75 + vnoise(q * 0.35 + 5.1 - morph * 0.5) * 0.4;
  // Plus d'intensité : plus de ciel couvert. Bords doux, cœurs plus sombres.
  float edge = 0.78 - min(dens, 1.0) * 0.45;
  float cover = smoothstep(edge - 0.04, edge + 0.08, v);
  float core = smoothstep(edge + 0.08, edge + 0.3, v);
  alpha = cover * (0.4 + 0.15 * core);`,
  // Rayons de soleil qui traversent un feuillage : des bandes de lumière parallèles qui
  // frémissent avec les feuilles, et de la poussière qui y danse.
  sunrays: `
  float across = dot(p, side) / (size * 0.8);
  float along = dot(p, down) / (size * 30.0);
  float c = clock() * 0.05 * speed;
  float bands = vnoise(vec2(across + c, along * 0.3 + c * 0.2)) * 0.7 + vnoise(vec2(across * 2.3 - c * 1.3, along * 0.5 + 4.0)) * 0.45;
  float edge = 0.9 - min(dens, 1.0) * 0.4;
  float beam = smoothstep(edge, edge + 0.16, bands);
  float fade = 0.4 + 0.6 * vnoise(vec2(across * 0.3, along * 2.0 + c));
  float shimmer = 0.85 + 0.15 * sin(clock() * (1.5 + gusts * 3.0) + across * 3.0);
  alpha = beam * fade * shimmer * 0.7;
  if (o_motes > 0.0) {
    vec2 g = (p - down * travel(size * 0.08 * speed)) / (size * 0.6);
    vec2 cell = floor(g);
    float seed = rnd(cell + 61.0);
    if (seed < o_motes * 0.35) {
      float t2 = clock() * (0.2 + seed * 0.3);
      vec2 d = g - cell - 0.5 - 0.3 * vec2(sin(t2 + seed * 6.28), cos(t2 * 0.8 + seed * 3.0));
      float r = 0.06 * sizeOf(seed);
      float twinkle = 0.5 + 0.5 * sin(clock() * (2.0 + seed * 3.0) + seed * 17.0);
      alpha = max(alpha, exp(-dot(d, d) / (r * r)) * twinkle * (0.2 + 1.2 * beam));
    }
  }`,
  // Vent : un souffle d'air à peine visible, et de longs filets très fins, effilés aux deux
  // bouts, qui glissent en se courbant doucement. Pas de tête marquée : ils doivent rester légers.
  wind: `
  float along = dot(p, down);
  float across = dot(p, side);
  // Souffle : un voile très léger, strié dans le sens du vent, qui passe par vagues.
  float run = along - travel(size * 7.0 * speed);
  float air = fbm(vec2(run / (size * 14.0), across / (size * 1.8)), layers);
  float grain = vnoise(vec2(run / (size * 6.0), across / (size * 0.12)));
  alpha = smoothstep(0.45, 0.85, air) * (0.08 + 0.14 * grain) * min(dens * 1.5, 1.0);
  for (int i = 0; i < 3; i++) {
    float depth = float(i);
    if (depth >= layers) break;
    float cellLen = size * (10.0 + 4.0 * depth);
    float cellW = size * (0.9 + 0.5 * depth);
    float moved = along - travel(size * (6.0 + 2.0 * depth) * speed);
    vec2 g = vec2(across / cellW, moved / cellLen) + depth * vec2(3.1, 5.3);
    vec2 cell = floor(g);
    float seed = rnd(cell + depth * 13.0);
    if (seed > dens * 0.7) continue;
    vec2 f = g - cell;
    // Le filet s'allonge, puis sa fin le rattrape.
    float life = fract(clock() * (0.18 + 0.15 * seed) * speed + seed * 7.0);
    float head = 0.1 + 0.8 * smoothstep(0.0, 0.65, life);
    float tail = 0.1 + 0.8 * smoothstep(0.35, 1.0, life);
    float span = head - tail;
    if (span < 0.01) continue;
    float t = (f.y - tail) / span;
    if (t <= 0.0 || t >= 1.0) continue;
    // Courbe lente, la même pour tout le filet.
    float bend = 0.18 * sin(f.y * 3.5 + seed * 6.28) * (0.3 + turbulence);
    float x = abs(f.x - 0.5 - bend) * cellW;
    // Effilé aux deux bouts : plus fin et plus pâle aux extrémités.
    float taper = sin(t * 3.1416);
    float thin = size * 0.04 * sizeOf(seed) * taper + 0.5;
    float line = (1.0 - smoothstep(thin * 0.4, thin, x)) * taper;
    alpha = max(alpha, line * (0.6 - 0.15 * depth));
  }
  // Débris emportés : petits éclats qui filent vite en tournant.
  if (o_debris > 0.0) {
    vec2 g = vec2(dot(p, side), dot(p, down) - travel(size * 10.0 * speed)) / (size * 1.1);
    vec2 cell = floor(g);
    float seed = rnd(cell + 83.0);
    if (seed < o_debris * dens * 0.6) {
      vec2 d = g - cell - vec2(0.5 + 0.25 * sin(clock() * 2.0 + seed * 9.0), 0.5);
      float rot = clock() * (3.0 + seed * 4.0) + seed * 6.28;
      d = vec2(cos(rot) * d.x - sin(rot) * d.y, sin(rot) * d.x + cos(rot) * d.y);
      // Brins d'herbe, bouts de feuilles et brindilles : formes et couleurs variées, qui se
      // retournent en tournant.
      float kind = fract(seed * 13.7);
      float flip = 0.25 + 0.75 * abs(sin(clock() * (2.5 + seed * 3.0) + seed * 5.0));
      float r = (0.11 + 0.08 * fract(seed * 5.9)) * sizeOf(seed);
      float stretch = kind < 0.4 ? 0.18 : 0.5;
      float chip = 1.0 - smoothstep(0.7, 1.0, length(vec2(d.x / r, d.y / (r * stretch * flip))));
      if (chip * 0.9 > alpha) {
        alpha = chip * 0.9;
        // Feuilles sèches, paille et brins clairs : ils se détachent sur l'herbe comme sur la pierre.
        vec3 dry = mix(vec3(0.78, 0.6, 0.32), vec3(0.85, 0.78, 0.5), fract(seed * 3.3));
        color = mix(dry, vec3(0.62, 0.42, 0.22), step(0.75, kind)) * (0.75 + 0.25 * flip);
      }
    }
  }`,
  // La brume de chaleur déforme l'image : elle est faite dans l'après-rendu, voir postSksl.
  heat: "",
  // Étoiles, sur trois profondeurs : beaucoup de petites, quelques brillantes avec une croix de
  // lumière. Elles dérivent à peine ; l'air agité (turbulence) les fait scintiller. Le vide et la
  // nébuleuse passent dessous (voir BACKDROP).
  stars: `
  for (int i = 0; i < 3; i++) {
    float depth = float(i);
    if (depth >= layers) break;
    float cellSize = size * (0.45 + 0.3 * depth);
    vec2 g = vec2(dot(p, side), dot(p, down) - travel(size * (0.04 + 0.03 * depth) * speed)) / cellSize + depth * vec2(7.1, 3.9);
    vec2 cell = floor(g);
    float seed = rnd(cell + depth * 37.0);
    // Une étoile apparaît en douceur quand la densité change (nappes, rafales) : pas de clignement.
    float present = clamp((dens - seed) * 12.0, 0.0, 1.0);
    if (present <= 0.0) continue;
    vec2 d = g - cell - (0.3 + 0.4 * vec2(fract(seed * 7.3), fract(seed * 3.9)));
    float shine = pow(fract(seed * 11.7), 4.0);
    float r = (0.04 + 0.06 * shine) * sizeOf(seed);
    vec2 ad = abs(d);
    float star = exp(-dot(d, d) / (r * r)) + shine * 0.6 * (exp(-ad.x / (r * 0.12) - ad.y / (r * 1.2)) + exp(-ad.y / (r * 0.12) - ad.x / (r * 1.2)));
    float twinkle = 1.0 - turbulence * 0.6 * (0.5 + 0.5 * sin(clock() * (1.5 + 3.0 * fract(seed * 5.3)) + seed * 40.0));
    float a = star * twinkle * present * (0.55 + 0.45 * shine) * (1.0 - 0.2 * depth);
    if (a > alpha) {
      alpha = a;
      // Bleutées, blanches ou dorées.
      color = tint * mix(vec3(0.85, 0.92, 1.1), vec3(1.1, 0.95, 0.8), fract(seed * 17.3));
    }
  }
  // Étoiles filantes : par fenêtres de 4 s, une chance qu'une traînée traverse sa grande case.
  if (o_shootingStars > 0.0) {
    float span = size * 12.0;
    vec2 mc = floor(coord / span);
    float window = clock() * 0.25 + rnd(mc + 5.3) * 7.0;
    float ms = rnd(mc * 1.7 + floor(window) * vec2(3.1, 7.9) + 11.0);
    float t = (fract(window) * 4.0 - fract(ms * 3.7) * 2.5) / 0.9;
    if (ms < o_shootingStars * 0.5 && t > 0.0 && t < 1.0) {
      float turn = radians(angle) + (fract(ms * 13.1) - 0.5) * 1.4;
      vec2 dir = vec2(sin(turn), -cos(turn));
      vec2 across = vec2(-dir.y, dir.x);
      vec2 head = (mc + 0.5) * span + across * (fract(ms * 7.7) - 0.5) * span * 0.3 + dir * (t - 0.5) * span * 0.5;
      vec2 rel = head - coord;
      float behind = dot(rel, dir);
      float tail = max(size * 3.0 * min(t * 3.0, 1.0), size * 0.1);
      float width = size * 0.06 * (1.0 - 0.7 * clamp(behind / tail, 0.0, 1.0));
      float line = step(0.0, behind) * (1.0 - smoothstep(0.0, tail, behind)) * (1.0 - smoothstep(width * 0.3, width, abs(dot(rel, across))));
      float meteor = max(line, exp(-dot(rel, rel) / (size * size * 0.008))) * sin(t * 3.1416);
      if (meteor > alpha) {
        alpha = meteor;
        color = mix(tint, vec3(1.0), 0.6);
      }
    }
  }
  // Vide : la carte s'enfonce dans la nuit de l'espace.
  float backAlpha = o_deepSpace * 0.85;
  vec3 backPre = vec3(0.01, 0.015, 0.045) * backAlpha;
  // Nébuleuse : de grands nuages violets et bleus, mêlés à la couleur choisie, qui changent lentement.
  if (o_nebula > 0.0) {
    vec2 q = (p - down * travel(size * 0.03 * speed)) / (size * mix(10.0, 18.0, variety));
    float n = fbm(q + clock() * 0.004, layers + 1.0);
    float tone = fbm(q * 2.1 + 4.7, layers);
    float cloud = smoothstep(0.3, 0.8, n) * (0.6 + 0.6 * tone) * o_nebula;
    vec3 gas = mix(vec3(0.62, 0.3, 0.95), vec3(0.2, 0.55, 1.0), smoothstep(0.3, 0.7, tone)) * mix(vec3(1.0), tint, 0.5);
    backPre = gas * cloud + backPre * (1.0 - cloud);
    backAlpha = cloud + backAlpha * (1.0 - cloud);
  }`,
  // Bulles qui montent en se dandinant, et en option la lumière de la surface qui danse sur le fond.
  bubbles: `
  for (int i = 0; i < 3; i++) {
    float depth = float(i);
    if (depth >= layers) break;
    float cellSize = size * (0.8 - 0.2 * depth);
    vec2 g = vec2(dot(p, side), dot(p, down) - travel(size * (1.6 - 0.4 * depth) * speed)) / cellSize + depth * vec2(6.3, 2.9);
    vec2 cell = floor(g);
    float seed = rnd(cell + depth * 53.0);
    if (seed > dens * 0.6) continue;
    float wobble = (0.06 + 0.14 * turbulence) * sin(clock() * (2.5 + 2.0 * seed) * speed + seed * 6.28);
    vec2 d = g - cell - vec2(0.5 + wobble, 0.5);
    float r = (0.08 + 0.1 * fract(seed * 7.1)) * sizeOf(seed);
    float dist = length(d);
    // Une bulle se voit à son bord, et à un reflet du côté de la lumière ; les lointaines pâlissent.
    float rim = 1.0 - smoothstep(0.0, r * 0.18 + 0.008, abs(dist - r * 0.9));
    float inner = (1.0 - smoothstep(r * 0.7, r, dist)) * 0.12;
    vec2 toGlint = d - vec2(-0.35, 0.35) * r;
    float glint = exp(-dot(toGlint, toGlint) / (r * r * 0.04));
    float a = max(max(rim * 0.85, inner), glint) * (1.0 - 0.25 * depth);
    if (a > alpha) {
      alpha = a;
      color = mix(tint, vec3(1.0), glint);
    }
  }
  // Reflets ondulants : un réseau de lumière qui ondule (caustiques), sous les bulles.
  float backAlpha = 0.0;
  vec3 backPre = vec3(0.0);
  if (o_caustics > 0.0) {
    vec2 cq = p / (size * 2.5);
    float ct = clock() * (0.5 + 0.5 * speed);
    float web = pow(1.0 - abs(vnoise(cq + vec2(ct * 0.3, 0.0)) - vnoise(cq * 1.3 + vec2(0.0, ct * 0.25) + 5.0)), 10.0);
    if (layers > 1.5) web = max(web, 0.6 * pow(1.0 - abs(vnoise(cq * 2.1 + vec2(-ct * 0.4, ct * 0.2) + 9.0) - vnoise(cq * 2.6 + vec2(ct * 0.2, -ct * 0.35) + 13.0)), 10.0));
    backAlpha = web * o_caustics * 0.55;
    backPre = mix(tint, vec3(1.0), 0.5) * backAlpha;
  }`,
};

/**
 * Fond posé sous les particules après le style cartoon (backAlpha, et backPre en couleur
 * prémultipliée) : le vide et la nébuleuse sous les étoiles, les reflets sous les bulles. En aplats
 * cernés d'encre, le vide boucherait la carte et les reflets deviendraient des traînées sombres.
 */
const BACKDROP_KINDS = new Set<WeatherKind>(["stars", "bubbles"]);
const BACKDROP = `
  float front = clamp(alpha, 0.0, 1.0);
  float under = front + backAlpha * (1.0 - front);
  color = (color * front + backPre * (1.0 - front)) / max(under, 0.001);
  alpha = under;`;

/** Météos dont le champ ne se déforme jamais : la turbulence fait scintiller les étoiles, elle ne les déplace pas. */
const STILL_KINDS = new Set<WeatherKind>(["stars"]);

/** Shader d'un effet météo, avec la fonction `mask` de sa zone (voir maskFunction). */
/**
 * Style cartoon (essai) : les formes deviennent des aplats aux bords nets, cernés d'un trait
 * d'encre. Le contour est la bande de faible opacité au bord de chaque forme : pas besoin de lire
 * les pixels voisins. `inner` règle où commence l'aplat, `rim` l'épaisseur du trait.
 */
export const TOON = `
vec4 toon(vec3 color, float alpha, vec3 base, float inner, float rim, float fill, float ownColor) {
  float body = smoothstep(inner - 0.02, inner + 0.02, alpha);
  float line = rim > 0.0 ? smoothstep(inner - rim - 0.02, inner - rim + 0.02, alpha) * (1.0 - body) : 0.0;
  // Deux teintes : ombre et lumière, selon la clarté d'origine. Feuilles et débris gardent leur
  // propre couleur.
  vec3 ref = mix(base, color, ownColor);
  float lum = dot(color, vec3(0.3, 0.55, 0.15)) / max(dot(base, vec3(0.3, 0.55, 0.15)), 0.05);
  vec3 toned = ref * mix(0.82, 1.12, step(0.95, lum) * (1.0 - ownColor) + ownColor * 0.6);
  vec3 ink = ref * 0.22;
  return vec4(mix(ink, toned, body), max(body * fill, line * 0.9));
}
`;

/**
 * Style cartoon de chaque météo : début de l'aplat, épaisseur du trait d'encre (0 : aucun),
 * opacité de l'aplat, et couleur propre de chaque particule gardée (1) ou non (0).
 * Formes pleines : un trait d'encre ; effets vaporeux : des aplats translucides, sans trait.
 */
const TOON_LEVELS: Record<WeatherKind, [number, number, number, number]> = {
  rain: [0.55, 0.14, 0.95, 0],
  snow: [0.42, 0.22, 0.95, 0],
  hail: [0.4, 0.2, 0.95, 0],
  fog: [0.14, 0, 0.5, 0],
  sand: [0.2, 0, 0.6, 1],
  wind: [0.3, 0.12, 0.85, 1],
  embers: [0.4, 0.14, 0.95, 1],
  leaves: [0.45, 0.22, 0.95, 1],
  fireflies: [0.35, 0.12, 0.95, 1],
  clouds: [0.22, 0, 0.45, 0],
  sunrays: [0.25, 0, 0.5, 0],
  heat: [0.35, 0, 1, 0],
  stars: [0.3, 0, 0.95, 1],
  bubbles: [0.35, 0.15, 0.9, 0],
};

export interface WeatherLook {
  cartoon?: boolean;
  shape?: LeafShape;
  /** Code allégé de la basse qualité. */
  low?: boolean;
  /** Sans turbulence ou sans nappes, leur code est retiré : le shader change quand elles passent par zéro. */
  turbulent?: boolean;
  patchy?: boolean;
}

export function weatherSksl(kind: WeatherKind, mask: string, { cartoon = false, shape = "leaf", low = false, turbulent = true, patchy = true }: WeatherLook = {}) {
  const thickCartoonRain = () =>
    BODIES.rain.replace("float thin = size * 0.022 * sizeOf(seed);", "float thin = size * 0.06 * sizeOf(seed);").replace("float len = min(", "float len = 0.55 * min(");
  const body = kind === "leaves" ? leavesBody(shape) : kind === "sand" ? sandBody(low) : cartoon && kind === "rain" ? thickCartoonRain() : BODIES[kind];
  return `${HEADER}${WEATHER_UNIFORMS}${optionUniforms(kind)}${kind === "leaves" && shape === "confetti" ? "uniform float multi;\n" : ""}${NATURAL}${MASK_HELPERS}${cartoon ? TOON : ""}
${mask}
half4 main(float2 coord) {
  float m = mask(coord);
  if (m <= 0.001) return half4(0.0);
  vec2 p = coord;
  ${setup({ low, turbulent: turbulent && !STILL_KINDS.has(kind), patchy })}
  float alpha = 0.0;
  vec3 color = tint;
  ${body}${
    cartoon
      ? `
  vec4 styled = toon(color, clamp(alpha, 0.0, 1.0), tint, ${TOON_LEVELS[kind].map((v) => v.toFixed(2)).join(", ")});
  color = styled.rgb;
  alpha = styled.a;`
      : ""
  }${BACKDROP_KINDS.has(kind) ? BACKDROP : ""}
  float value = clamp(alpha, 0.0, 1.0) * opacity * m;
  return half4(half3(color) * value, value);
}`;
}

/** Couleur naturelle de chaque météo, quand le MJ n'en choisit pas. */
export const NATURAL_TINTS: Record<WeatherKind, { x: number; y: number; z: number }> = {
  rain: { x: 0.78, y: 0.85, z: 0.98 },
  snow: { x: 1, y: 1, z: 1 },
  fog: { x: 0.86, y: 0.88, z: 0.92 },
  sand: { x: 0.85, y: 0.7, z: 0.45 },
  embers: { x: 1, y: 0.45, z: 0.12 },
  hail: { x: 0.92, y: 0.96, z: 1 },
  leaves: { x: 0.85, y: 0.42, z: 0.12 },
  fireflies: { x: 0.8, y: 1, z: 0.35 },
  clouds: { x: 0.04, y: 0.06, z: 0.1 },
  sunrays: { x: 1, y: 0.9, z: 0.65 },
  wind: { x: 0.95, y: 0.97, z: 1 },
  heat: { x: 1, y: 1, z: 1 },
  stars: { x: 0.92, y: 0.95, z: 1 },
  bubbles: { x: 0.82, y: 0.95, z: 1 },
};

/** Couleur naturelle de chaque forme des feuilles. */
export const SHAPE_TINTS: Record<LeafShape, { x: number; y: number; z: number }> = {
  leaf: NATURAL_TINTS.leaves,
  maple: { x: 0.88, y: 0.36, z: 0.1 },
  petal: { x: 1, y: 0.78, z: 0.86 },
  feather: { x: 0.92, y: 0.9, z: 0.86 },
  // Teinte des confettis quand une couleur est choisie ; sans elle, ils sont multicolores.
  confetti: { x: 1, y: 0.4, z: 0.6 },
  coin: { x: 1, y: 0.78, z: 0.25 },
};

// --- Après-rendu : heure du jour et filtres -------------------------------------------------

/** Flou : rayon maximal à l'écran et nombre de points relus autour de chaque pixel. */
const BLUR_MAX_PX = 16;
const BLUR_TAPS = 16;

/** Code de chaque filtre, appliqué à `rgb` dans l'ordre affiché au MJ. Réglage : f_<filtre>. */
const FILTER_CODE: Record<FilterKind, string> = {
  // Le flou relit la scène autour du point : il est fait à la lecture, voir `postSksl`.
  blur: "",
  // 0 à 1 : intensité.
  grayscale: "rgb = mix(rgb, vec3(dot(rgb, vec3(0.299, 0.587, 0.114))), f_grayscale);",
  sepia: `rgb = mix(rgb, clamp(vec3(dot(rgb, vec3(0.393, 0.769, 0.189)), dot(rgb, vec3(0.349, 0.686, 0.168)), dot(rgb, vec3(0.272, 0.534, 0.131))), 0.0, 1.0), f_sepia);`,
  // 0,5 = neutre ; 0 à 1 donne × 0 à × 2.
  brightness: "rgb = rgb * (f_brightness * 2.0);",
  contrast: "rgb = (rgb - 0.5) * (f_contrast * 2.0) + 0.5;",
  saturation: "rgb = mix(vec3(dot(rgb, vec3(0.299, 0.587, 0.114))), rgb, f_saturation * 2.0);",
  // 0,5 = neutre ; tourne la teinte de -180° à +180°.
  hue: `{
    float turn = (f_hue - 0.5) * 6.2832;
    vec3 k = vec3(0.57735);
    rgb = rgb * cos(turn) + cross(k, rgb) * sin(turn) + k * dot(k, rgb) * (1.0 - cos(turn));
  }`,
  vignette: `{
    vec2 uv = screen / viewSize - 0.5;
    rgb *= 1.0 - smoothstep(0.3, 0.85, length(uv) * 1.4) * f_vignette;
  }`,
  grain: `{
    rgb += (rnd(floor(screen) + floor(clock() * 24.0)) - 0.5) * 0.25 * f_grain;
  }`,
  // Le décalage des bandes et des couleurs relit la scène : il est fait à la lecture, voir
  // `postSksl`. Ici, les lignes de balayage.
  glitch: "rgb *= 1.0 - 0.12 * f_glitch * step(0.5, fract(screen.y / 3.0));",
};

/** Avec le glitch, chaque point du flou est lu trois fois : moins de points, pour tenir la cadence. */
const BLUR_TAPS_GLITCH = 10;

/**
 * Glitch : par saccades, des bandes horizontales de l'écran glissent de côté et le rouge et le
 * bleu se séparent. Plus le réglage est fort, plus c'est fréquent, large et décalé. En pixels
 * d'écran : l'effet garde la même taille quel que soit le zoom. Déclare gShift et gSplit.
 */
const glitchOffsets = (amount: string) => `
      // Glitch : douze tirages par seconde ; de 12 % à 62 % d'entre eux se dérèglent selon le réglage.
      float gTick = floor(clock() * 12.0);
      float gOn = step(rnd(vec2(gTick, 3.1)), 0.12 + 0.5 * ${amount});
      float gBand = floor(screen.y / mix(8.0, 48.0, rnd(vec2(gTick, 7.7))));
      float gMoved = step(0.65 - 0.35 * ${amount}, rnd(vec2(gBand, gTick)));
      float gShift = (rnd(vec2(gBand + 0.5, gTick)) - 0.5) * 80.0 * ${amount} * gOn * gMoved;
      float gSplit = (1.5 + 6.0 * ${amount}) * (0.35 + 0.65 * gOn);`;

/** Lecture glitchée en `at` (position à l'écran) : rouge à droite, bleu à gauche, la bande décalée. */
const glitchSample = (at: string) =>
  `glitchAt(${at} + vec2(gShift, 0.0), gSplit)`;

const GLITCH_AT = `
half4 glitchAt(vec2 at, float split) {
  half4 r = scene.eval(at + vec2(split, 0.0));
  half4 g = scene.eval(at);
  half4 b = scene.eval(at - vec2(split, 0.0));
  return half4(r.r, g.g, b.b, max(g.a, max(r.a, b.a)));
}`;

/**
 * Lecture de la scène pour une ambiance, dans `src` : le flou (un disque de points en spirale,
 * angle d'or) et le glitch (chaque point lu décalé, voir glitchOffsets). Avec les deux, les trois
 * couleurs sont floues et décalées ensemble.
 */
function readCode(filters: FilterKind[], u: (name: string) => string) {
  const blur = filters.includes("blur");
  const glitch = filters.includes("glitch");
  if (!blur && !glitch) return "";
  const read = (at: string) => (glitch ? glitchSample(at) : `scene.eval(${at})`);
  const offsets = glitch ? glitchOffsets(u("f_glitch")) : "";
  if (!blur) return `${offsets}
      src = ${read("screen")};`;
  const taps = glitch ? BLUR_TAPS_GLITCH : BLUR_TAPS;
  return `${offsets}
      // Flou : rayon jusqu'à ${BLUR_MAX_PX} px à l'écran.
      float radius = ${u("f_blur")} * ${BLUR_MAX_PX.toFixed(1)};
      half4 sum = ${glitch ? read("screen") : "base"};
      for (int i = 0; i < ${taps}; i++) {
        float a = float(i) * 2.39996;
        float d = sqrt((float(i) + 0.5) / ${taps.toFixed(1)}) * radius;
        sum += ${read("screen + vec2(cos(a), sin(a)) * d")};
      }
      src = sum / ${(taps + 1).toFixed(1)};`;
}

/** Masque d'une zone dans l'après-rendu : sa fonction `float <name>(vec2 p)` et son code. */
export interface ZoneMask {
  name: string;
  code: string;
}

/**
 * Variable qui garde la valeur du masque `name` au pixel. Un masque peut compter des centaines de
 * formes, et les compilateurs recopient une fonction à chaque appel : ambiances, brumes et lumières
 * lisent donc toutes cette valeur, calculée une seule fois au début de main.
 */
export const maskValue = (name: string) => `${name}Here`;

/** Brume de chaleur dans l'après-rendu : ses réglages, sous le préfixe `h<n>_`. */
export interface PostHeat {
  prefix: string;
  /** Expression SkSL de son masque, 0 à 1 (voir maskValue) */
  mask: string;
}

/** Ambiance dans l'après-rendu : ses réglages, sous le préfixe `l<n>_`. */
export interface PostLook {
  prefix: string;
  /** Expression SkSL de sa présence, 0 à 1, poids compris ; elle lit les masques déjà calculés (voir maskValue) */
  mask: string;
  time: boolean;
  filters: FilterKind[];
}

export const HEAT_UNIFORMS = ["angle", "speed", "density", "drops", "opacity", "turbulence", "gusts", "patches"] as const;

/**
 * Décalage de la brume de chaleur : l'image est relue un peu à côté, avec une ondulation qui
 * monte. En unités de carte : il garde la même taille quel que soit le zoom.
 */
const HEAT_OFFSET = `
float gustWave() {
  float c = clock();
  return (0.37 * cos(c * 0.37) + 0.498 * cos(c * 0.83 + 1.3)) / 0.868;
}
vec2 heatOffset(vec2 coord, float angle, float speed, float density, float drops, float opacity, float turbulence, float gusts, float patches) {
  float a = radians(angle);
  vec2 down = vec2(sin(a), -cos(a));
  vec2 side = vec2(-down.y, down.x);
  float size = unit * drops;
  float c = clock();
  // Chemin parcouru, rafales comprises (voir travel).
  float road = c + gusts * (sin(c * 0.37) + 0.6 * sin(c * 0.83 + 1.3));
  vec2 p = coord;
  vec2 warp = vec2(vnoise(p / (size * 3.0) + c * 0.15), vnoise(p / (size * 3.0) + 7.3 - c * 0.12)) - 0.5;
  p += side * warp.x * turbulence * size * 1.4 + down * warp.y * turbulence * size * 0.6;
  float dens = density * (1.0 + gusts * 0.35 * gustWave());
  float clump = smoothstep(0.2, 0.8, vnoise((coord - down * size * 1.5 * road) / (size * 10.0)));
  dens *= mix(1.0, clump * 1.7, patches);
  vec2 q = p / (size * 1.5) - down * 0.6 * speed * road;
  vec2 wave = vec2(vnoise(q), vnoise(q + 7.7)) - 0.5;
  wave += 0.5 * (vec2(vnoise(q * 2.7 + 3.0), vnoise(q * 2.7 + 11.0)) - 0.5);
  return wave * size * 0.25 * min(dens, 1.0) * opacity;
}
`;

/**
 * Tout l'après-rendu de la scène en un seul effet : brumes de chaleur, puis heure du jour et
 * filtres de chaque ambiance (la scène d'abord, puis les zones). Owlbear n'enchaîne pas bien
 * plusieurs effets d'après-rendu : quand l'un est recréé, les autres peuvent disparaître.
 * `zoneMasks` : masques des zones, calculés une fois et partagés par les brumes, les ambiances et les lumières.
 * Réglages d'une ambiance : tint (teinte), bright, sat, contr (heure) et f_<filtre>.
 */
/**
 * Ce qui change le code d'une lumière : son animation, sa forme, le contour de la forme dessinée
 * d'où part une lumière ronde, si elle éclaire aussi de jour, la fonction de masque de la zone
 * qu'elle ne quitte pas (voir zoneMasks), et la fonction d'ombre des murs qui l'arrêtent (voir
 * wallCode dans post.ts).
 */
export type PostLamp = { animation: LampAnimation; day: boolean; shape: LampShape; outline?: CarrierOutline; mask?: string; walls?: string };

/**
 * Distance au contour d'un porteur, nulle dedans, dans `dist` : `across` est le point dans le cadre
 * du porteur (depuis son centre, avant rotation), `extent` ses demi-côtés.
 */
function outlineDistance(outline: CarrierOutline) {
  if (outline === "box") return "dist = length(max(abs(across) - extent, 0.0));";
  if (outline === "ellipse")
    // Approchée : la distance au cercle unité, ramenée par la pente de l'ellipse en ce point.
    return `vec2 radii = max(extent, vec2(0.001));
      float stretched = length(across / radii);
      dist = stretched > 1.0 ? stretched * (stretched - 1.0) / length(across / (radii * radii)) : 0.0;`;
  // Polygone convexe replié, sens horaire : dehors dès qu'un côté laisse le point à sa gauche, et
  // la distance est alors celle au côté le plus proche.
  const { mirror, corners } = FOLDED_OUTLINES[outline];
  const sides = corners.slice(1).map((to, k) => {
    const from = corners[k];
    return `
      {
        vec2 start = vec2(${f(from.x)}, ${f(from.y)}) * extent;
        vec2 side = vec2(${f(to.x)}, ${f(to.y)}) * extent - start;
        vec2 w = folded - start;
        vec2 off = w - side * clamp(dot(w, side) / max(dot(side, side), 0.000001), 0.0, 1.0);
        nearest = min(nearest, dot(off, off));
        outside = outside || side.x * w.y - side.y * w.x < 0.0;
      }`;
  });
  return `vec2 folded = ${mirror === "x" ? "vec2(abs(across.x), across.y)" : "abs(across)"};
      float nearest = 1.0e9;
      bool outside = false;${sides.join("")}
      dist = outside ? sqrt(nearest) : 0.0;`;
}

/**
 * Mouvement d'une lumière : `sway` multiplie ses rayons, `glow` sa force. `amount` est son réglage
 * de force (0 à 1), `phase` la décale des autres lumières.
 */
function lampMotion(animation: LampAnimation, amount: string, phase: number) {
  const wave = (speed: number) => `(0.5 + 0.5 * sin(c * ${f(speed)} + ${f(phase)}))`;
  switch (animation) {
    case "flicker":
      // Flamme : vacille vite, un peu au hasard.
      return {
        sway: "1.0",
        glow: `(1.0 - ${amount} * (0.18 + 0.12 * sin(c * 11.0 + ${f(phase)})) * (0.6 + 0.4 * vnoise(vec2(c * 7.0, ${f(phase * 2.2)}))))`,
      };
    case "pulse":
      // Pulsation : la force monte et descend lentement.
      return { sway: "1.0", glow: `(1.0 - ${amount} * 0.55 * ${wave(2.4)})` };
    case "breathe":
      // Respiration : la lumière grandit et rétrécit, en pâlissant un peu.
      return { sway: `(1.0 - ${amount} * 0.18 * ${wave(1.1)})`, glow: `(1.0 - ${amount} * 0.2 * ${wave(1.1)})` };
  }
}

/**
 * Code d'une lumière : ajoute à col et amount ce qu'elle donne en p. `anchored` : l'effet suit un
 * porteur (voir postSksl), et le réglage lampLive<i> dit si cette lumière est portée par lui. Sa
 * position et ce qui tourne avec lui passent alors par model. C'est un réglage plutôt que du code :
 * sélectionner un autre porteur ne recompile pas l'après-rendu.
 */
function lampTerm(i: number, lamp: PostLamp, anchored: boolean, live: boolean) {
  const motion = lampMotion(lamp.animation, `lampFlicker${i}`, i * 2.3);
  const cone = lamp.shape === "cone";
  const turned = (axis: string) => (anchored ? `mix(${axis}, (vec3(${axis}, 0.0) * model).xy, lampLive${i})` : axis);
  // Cône : lampAim = (axe, cosinus du bord net), lampAimEdge = cosinus du bord estompé, comparés
  // à la distance plutôt que divisés par elle. Un petit halo autour de la source l'éclaire
  // elle-même. Hors du cône, le pixel saute tout le calcul de la lumière.
  const inside = cone ? `dist < reach && (along > lampAimEdge${i} * dist || dist < unit * 0.5)` : "dist < reach";
  const distance =
    lamp.outline
      ? // Portée par une forme dessinée : distance à son contour. lampBoxU et lampBoxV : les axes de
        // son cadre et ses demi-côtés ; model tourne les axes avec le porteur suivi.
        // Plus loin que la portée et la demi-diagonale du cadre, le pixel saute le calcul du contour.
        `vec2 extent = vec2(lampBoxU${i}.z, lampBoxV${i}.z);
    float dist = reach;
    float bound = reach + length(extent);
    if (dot(d, d) < bound * bound) {
      vec2 across = vec2(dot(d, ${turned(`lampBoxU${i}.xy`)}), dot(d, ${turned(`lampBoxV${i}.xy`)}));
      ${outlineDistance(lamp.outline)}
    }`
      : `float dist = length(d);${cone ? `\n    float along = dot(d, ${anchored ? `normalize(${turned(`lampAim${i}.xy`)})` : `lampAim${i}.xy`});` : ""}`;
  return `  {
    float c = clock() * lampSpeed${i};
    float sway = ${motion.sway};
    float reach = lamp${i}.z * sway;
    vec2 d = p - ${anchored ? `mix(lamp${i}.xy, (vec3(lamp${i}.xy, 1.0) * model).xy, lampLive${i})` : `lamp${i}.xy`};
    ${distance}
    if (${inside}) {
      // Lumière vive jusqu'à son rayon, puis pénombre jusqu'à la portée.
      float inner = lampBright${i} * sway;
      float bright = 1.0 - smoothstep(inner * 0.84, inner * 1.12, dist);
      float dim = 0.5 * (1.0 - smoothstep(inner, reach, dist));
      float a = clamp(max(bright, dim) * lampPower${i} * ${motion.glow}, 0.0, 1.0);${
        cone
          ? `\n      a *= max(smoothstep(lampAimEdge${i} * dist, lampAim${i}.z * dist, along), 1.0 - smoothstep(0.0, unit * 0.5, dist));`
          : ""
      }${lamp.mask ? `\n      // Hors de sa zone (derrière les murs de la pièce), elle n'éclaire plus.\n      a *= ${maskValue(lamp.mask)};` : ""}${
        // Elle part de son centre, p - d, même portée par une forme.
        lamp.walls
            ? live
              ? `\n      if (lampLive${i} * liveOn > 0.5) a *= liveShade;\n      else if (a > 0.001) a *= ${lamp.walls}(p, p - d);`
              : `\n      if (a > 0.001) a *= ${lamp.walls}(p, p - d);`
            : ""
      }
      col += lampColor${i} * a;
      amount = 1.0 - (1.0 - amount) * (1.0 - a);
    }
  }`;
}

/**
 * Fonction `name(p)` : somme des couleurs (rgb) et force cumulée (a) des lumières `indices`. Deux
 * sommes se combinent avec lightMix ; lightFinish en tire la couleur dominante.
 */
function lightFunction(name: string, lamps: PostLamp[], indices: number[], glow: string, anchored: boolean, live: boolean) {
  return `vec4 ${name}(vec2 p${lampMasks(lamps).map((mask) => `, float ${maskValue(mask)}`).join("")}${live ? ", float liveOn, float liveShade" : ""}) {
  vec3 col = vec3(0.0);
  float amount = 0.0;
${indices.map((i) => lampTerm(i, lamps[i], anchored, live)).join("\n")}
${glow}
  return vec4(col, amount);
}`;
}

/** Masques lus par les lumières : leurs valeurs sont passées aux fonctions de lumière. */
const lampMasks = (lamps: PostLamp[]) => [...new Set(lamps.flatMap((lamp) => (lamp.mask ? [lamp.mask] : [])))];

const LIGHT_SUMS = `
vec4 lightMix(vec4 a, vec4 b) { return vec4(a.rgb + b.rgb, 1.0 - (1.0 - a.a) * (1.0 - b.a)); }
// Couleur dominante (rgb) et force (a), de 0 à 1.
vec4 lightFinish(vec4 sum) { return vec4(sum.rgb / max(sum.a, 0.0001) * min(sum.a * 3.0, 1.0), sum.a); }`;

/**
 * Lumières accrochées aux objets (réglages lamp<i> = (x, y, portée), lampBright<i> (rayon vif),
 * lampPower<i>, lampColor<i>, lampFlicker<i> (force de l'animation), lampSpeed<i> (sa vitesse), lampAim<i> et lampAimEdge<i> pour un cône ; Owlbear n'accepte pas de
 * vec4), plus la lueur des coulées de lave : `glowUniforms` (déclarations) et `glow` (code qui
 * ajoute à col et amount). Toutes retirent la nuit de l'heure du jour (les filtres restent) ;
 * celles qui éclairent aussi de jour (`dayLightAt`) éclaircissent en plus ce qu'elles touchent.
 * Chaque lumière n'est calculée qu'une fois : `nightLightAt` donne les autres, et la lave.
 */
function lightCode(lamps: PostLamp[], glowUniforms: string, glow: string, anchored = false, live = false) {
  if (!lamps.length && !glow) return "";
  const all = lamps.map((_, i) => i);
  const day = all.filter((i) => lamps[i].day);
  const night = all.filter((i) => !lamps[i].day);
  return `
${all.map((i) => `uniform vec3 lamp${i};\nuniform float lampBright${i};\nuniform float lampPower${i};\nuniform vec3 lampColor${i};\nuniform float lampFlicker${i};\nuniform float lampSpeed${i};${anchored ? `\nuniform float lampLive${i};` : ""}${
      lamps[i].shape === "cone"
        ? `\nuniform vec3 lampAim${i};\nuniform float lampAimEdge${i};`
        : lamps[i].outline
          ? `\nuniform vec3 lampBoxU${i};\nuniform vec3 lampBoxV${i};`
          : ""
    }`).join("\n")}
${glowUniforms}
${LIGHT_SUMS}
${night.length || glow ? lightFunction("nightLightAt", lamps, night, glow, anchored, live) : ""}
${day.length ? lightFunction("dayLightAt", lamps, day, "", anchored, live) : ""}
`;
}

const f = (value: number) => {
  const text = (Math.round(value * 100) / 100).toString();
  return text.includes(".") ? text : `${text}.0`;
};

/**
 * `bursts` : effets ponctuels envoyés par le MJ. Réglages flash (0 à 1, éclat blanc d'un éclair)
 * et shakeX, shakeY (décalage de la carte, en unités de carte, pour une secousse). Deux nombres
 * plutôt qu'un vec2 : tous nos réglages sont des nombres ou des vec3, les seuls types sûrs.
 */
/**
 * `anchored` : l'effet est attaché à un objet (STANDALONE, voir post.ts), et Owlbear le déplace
 * avec lui, même pendant un glisser ou une rotation. `coord` est alors local : model (fourni par
 * Owlbear) le ramène sur la carte, et la taille de l'écran vient du réglage screenSize. Les
 * lumières portées par cet objet (réglage lampLive<i> à 1) ont un réglage lamp<i> local : elles le
 * suivent, et leur cône tourne avec lui. `wallCode` : les fonctions d'ombre des lumières arrêtées par les murs
 * (voir wall-shadow.ts). `fogHides` : chez un joueur, aucune lumière ne paraît là où la scène montre
 * le brouillard, de la couleur du réglage fogColor. `live` : `wallCode` contient l'ombre en direct de
 * la lumière glissée (voir wall-live.ts).
 */
export function postSksl(
  zoneMasks: ZoneMask[],
  heats: PostHeat[],
  looks: PostLook[],
  lamps: PostLamp[] = [],
  glowUniforms = "",
  glow = "",
  bursts = false,
  anchored = false,
  wallCode = "",
  fogHides = false,
  live = false,
) {
  const lit = lamps.length > 0 || glow !== "";
  const nightLit = lit && looks.some((look) => look.time);
  const dayLit = lamps.some((lamp) => lamp.day);
  const nightOnly = lamps.some((lamp) => !lamp.day) || glow !== "";
  const fogged = fogHides;
  // Lumière qui perce la nuit : toutes les lumières, celles de jour comprises.
  const lightArgs = ["coord", ...lampMasks(lamps).map(maskValue), ...(live ? ["liveOn", "liveShade"] : [])].join(", ");
  const nightLight = dayLit ? (nightOnly ? `lightMix(nightLightAt(${lightArgs}), daySum)` : "daySum") : `nightLightAt(${lightArgs})`;
  const heatUniforms = heats.flatMap((heat) => HEAT_UNIFORMS.map((name) => `uniform float ${heat.prefix}${name};`));
  const lookUniforms = looks.flatMap((look) => [
    `uniform float ${look.prefix}weight;`,
    `uniform vec3 ${look.prefix}tint;`,
    `uniform float ${look.prefix}bright;`,
    `uniform float ${look.prefix}sat;`,
    `uniform float ${look.prefix}contr;`,
    ...look.filters.map((kind) => `uniform float ${look.prefix}f_${kind};`),
  ]);
  const heatCode = heats.map(
    (heat, index) => `
  {
    float hm${index} = ${heat.mask};
    if (hm${index} > 0.001) at += heatOffset(coord, ${HEAT_UNIFORMS.map((name) => heat.prefix + name).join(", ")}) * hm${index};
  }`,
  );
  const lookCode = looks.map((look, index) => {
    const u = (name: string) => look.prefix + name;
    const filterCode = look.filters.map((kind) => FILTER_CODE[kind].replace(new RegExp(`\\bf_${kind}\\b`, "g"), u(`f_${kind}`))).join("\n    ");
    return `
  {
    float m${index} = ${look.mask};
    if (m${index} > 0.001) {
      half4 src = c;${readCode(look.filters, u)}
      if (src.a > 0.0) {
        // Couleurs sans l'opacité, pour l'étalonnage.
        vec3 rgb = vec3(src.rgb) / float(src.a);${
          look.time
            ? `
        // Désaturer d'abord, puis teinter : la teinte de la nuit reste visible.${
          lit
            ? dayLit
              ? "\n        // Couleur d'avant la lueur des lumières de jour : la nuit ne les compte pas deux fois.\n        vec3 unlit = 1.0 - (1.0 - rgb) / max(1.0 - dayGlow, vec3(0.001));"
              : "\n        vec3 unlit = rgb;"
            : ""
        }
        rgb = mix(vec3(dot(rgb, vec3(0.299, 0.587, 0.114))), rgb, ${u("sat")});
        rgb = rgb * ${u("tint")} * ${u("bright")};
        rgb = (rgb - 0.5) * ${u("contr")} + 0.5;${
          lit
            ? `
        // Lumières : la nuit recule autour d'elles, et leur couleur réchauffe ce qu'elles éclairent.
        if (light.a > 0.001) {
          vec3 warm = unlit * mix(vec3(1.0), light.rgb * 1.25, 0.45);
          rgb = mix(rgb, warm, light.a);
        }`
            : ""
        }`
            : ""
        }
        ${filterCode}
        rgb = clamp(rgb, 0.0, 1.0);
        src = half4(half3(rgb) * src.a, src.a);
      }
      c = mix(c, src, half(m${index}));
    }
  }`;
  });
  return `${HEADER}
uniform shader scene;
uniform mat3 view;
uniform vec2 size;
${heatUniforms.join("\n")}
${lookUniforms.join("\n")}
${MASK_HELPERS}
${zoneMasks.map((mask) => mask.code).join("\n")}
${heats.length ? HEAT_OFFSET : ""}
${looks.some((look) => look.filters.includes("glitch")) ? GLITCH_AT : ""}
${anchored ? "uniform mat3 model;\nuniform vec2 screenSize;" : ""}
${fogHides ? "uniform vec3 fogColor;" : ""}
${wallCode}
${lightCode(lamps, glowUniforms, glow, anchored, live)}
${bursts ? "uniform float flash;\nuniform float shakeX;\nuniform float shakeY;" : ""}
${
  anchored
    ? `half4 main(float2 local) {
  // L'effet tourne avec son porteur : model le ramène sur la carte, rotation comprise.
  vec2 coord = (vec3(local, 1.0) * model).xy;
  vec2 viewSize = screenSize;`
    : `half4 main(float2 coord) {
  vec2 viewSize = size;`
}
${zoneMasks.map(({ name }) => `  float ${maskValue(name)} = ${name}(coord);\n`).join("")}  vec2 at = coord${bursts ? " + vec2(shakeX, shakeY)" : ""};${heatCode.join("")}
  vec2 screen = (vec3(at, 1.0) * view).xy;${live ? LIVE_MAIN : ""}${dayLit ? "\n  vec4 daySum = dayLightAt(${lightArgs});" : ""}${nightLit ? `\n  vec4 light = lightFinish(${nightLight});` : ""}
  half4 base = scene.eval(screen);
  half4 c = base;${
    fogged
      ? `
  // Le brouillard cache aux joueurs ce qu'il couvre : aucune lumière n'y paraît, sinon la pièce
  // cachée se dessinerait dessous. Il est opaque chez eux, de la couleur du réglage. À la fin, il
  // ressort tel qu'Owlbear l'a peint (voir plus bas).
  float clear = base.a > 0.0 ? smoothstep(0.02, 0.06, distance(vec3(base.rgb) / float(base.a), fogColor)) : 1.0;${nightLit ? "\n  light.a *= clear;" : ""}`
      : ""
  }${
    dayLit
      ? `
  // Lumières visibles de jour : elles éclaircissent ce qu'elles touchent (en « superposition »),
  // avant l'heure du jour. La nuit éclaire ensuite à partir de la couleur d'avant (voir unlit).
  vec4 dayLight = lightFinish(daySum);${fogged ? "\n  dayLight.a *= clear;" : ""}
  vec3 dayGlow = dayLight.rgb * dayLight.a * 0.55;
  if (dayLight.a > 0.001 && c.a > 0.0) {
    vec3 rgb = vec3(c.rgb) / float(c.a);
    rgb = 1.0 - (1.0 - rgb) * (1.0 - dayGlow);
    c = half4(half3(rgb) * c.a, c.a);
  }`
      : ""
  }${lookCode.join("")}${
    bursts
      ? `
  // Éclair : la scène blanchit d'un coup, la nuit comprise.
  if (flash > 0.0) c = half4(mix(c.rgb, half3(0.93, 0.96, 1.0) * c.a, half(flash)), c.a);`
      : ""
  }${
    fogged
      ? `
  // Ni ambiance ni lumière sur le brouillard : chaque zone le teintait à sa façon, et sa forme se
  // voyait au travers.
  c = mix(base, c, half(clear));`
      : ""
  }
  return c;
}`;
}

/**
 * Masque vu par le MJ pendant qu'il peint : la zone teintée, le reste intact.
 * `strength` : plus fort pour la zone en cours d'édition.
 */
export const maskOverlaySksl = (mask: string) => `
uniform vec3 tint;
uniform float strength;
${MASK_HELPERS}
${mask}
half4 main(float2 coord) {
  float m = mask(coord) * strength;
  return half4(half3(tint) * m, m);
}`;
