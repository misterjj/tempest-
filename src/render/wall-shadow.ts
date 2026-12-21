// Ombre des murs pour les lumières : `float <nom>(vec2 p, vec2 s)` vaut 1 où la lumière partie de
// s arrive en p, 0 derrière un mur. Une lumière portée qui se déplace n'y change rien : sa position
// reste un réglage.
//
// Owlbear n'accepte pas de tableaux en uniform. Les segments sont donc des réglages nommés, deux
// par trois vec3 (voir wallSlotCode) : ouvrir une porte ne change que leurs valeurs, sans
// recompiler le shader. Celui-ci prévoit un nombre de places qui ne bouge que quand les murs
// débordent nettement (voir slotsFor). Une scène trop chargée pour ses réglages repasse aux murs
// écrits dans le code (voir wallFunction), recompilés à chaque changement.
//
// Skia refuse un programme trop gros (« program is too large ») : il compte le corps d'une
// fonction à chaque appel, donc chaque paire lumière × mur. D'où un test court par paire, et un
// nombre de paires borné (voir WALL_PAIRS et wallsPerSource).

import type { Uniform } from "@owlbear-rodeo/sdk";
import type { WallSegment } from "../walls";

/** Nombre décimal pour SkSL, à `digits` chiffres après la virgule. */
const num = (value: number, digits = 1) => {
  const scale = 10 ** digits;
  const text = (Math.round(value * scale) / scale).toString();
  return text.includes(".") ? text : `${text}.0`;
};

/** Une lumière à moins de ce rayon d'un mur l'ignore (en cases) : posée dessus, elle éclaire des deux côtés. */
export const WALL_NEAR = 0.25;
/** Pénombre derrière un mur : sa largeur grandit de cette part de la distance au mur. */
const PENUMBRA = 0.06;
/**
 * Paires lumière × mur au plus dans le shader. Une paire coûte environ 115 unités du compte de
 * Skia (100 000 au plus pour tout le programme) : celles-ci en laissent plus de la moitié au reste
 * de l'après-rendu (ambiances, zones, lumières).
 */
export const WALL_PAIRS = 400;

/**
 * `wallLight` : lumière qui arrive en p depuis s malgré un mur, 1 devant, 0 dans son ombre. `line`
 * : sa normale unitaire (à gauche de a → b) et sa position sur elle ; `run` : sa direction
 * unitaire, la position de a sur elle et sa longueur. `one` : mur à sens unique, qui n'arrête que
 * la lumière venue de sa droite. Le trajet s → p coupe la droite du mur à la fraction t ; hors du
 * segment, le point de coupe le dépasse de `over`, ramené à la profondeur de p. Le bord de l'ombre
 * s'adoucit vers l'extérieur, d'autant plus loin derrière le mur : l'ombre reste pleine jusqu'à son
 * bord exact, sinon la lumière filerait par le coin où deux murs se rejoignent. `hard` : bord net.
 */
export function wallHelpers(hard: boolean, unit: number) {
  const soft = num(Math.max(1, unit * 0.01));
  const near = num(WALL_NEAR * unit);
  return `
float wallLight(vec2 p, vec2 s, vec3 line, vec4 run, float one) {
  float ds = dot(s, line.xy) - line.z;
  float dp = dot(p, line.xy) - line.z;
  // Du côté de la lumière, ou à sens unique vu de son côté ouvert : le mur ne cache rien.
  if (ds * dp >= 0.0 || ds * one < 0.0) return 1.0;
  float from = dot(s, run.xy) - run.z;
  if (abs(ds) < ${near} && from > -${near} && from < run.w + ${near}) return 1.0;
  float t = ds / (ds - dp);
  float along = from + dot(p - s, run.xy) * t;
  float over = max(-along, along - run.w) / t;${
    hard
      ? `
  return over > 0.0 ? 1.0 : 0.0;`
      : `
  float behind = abs(dp);
  return 1.0 - smoothstep(0.0, ${soft}, behind) * (1.0 - smoothstep(0.0, ${soft} + behind * ${PENUMBRA}, over));`
  }
}`;
}

/**
 * Portée des lumières pour leurs murs, arrondie au palier supérieur (une fois et demie le
 * précédent, à partir d'une case) : tirer le curseur de portée ne recompile qu'en passant un palier.
 */
export function wallReach(reach: number, unit: number) {
  const cells = Math.max(reach / unit, 1);
  return unit * 1.5 ** Math.ceil(Math.log(cells) / Math.log(1.5) - 1e-9);
}

/**
 * Fonction `name` pour ces segments. `reach` : la plus grande portée des lumières qui l'appellent,
 * mesurée depuis leur centre. Un mur ne peut cacher p que s'il croise le trajet de la lumière, donc
 * s'il est à moins de `reach` de p : plus loin de tous, le pixel passe sans rien tester.
 */
export function wallFunction(name: string, segments: WallSegment[], reach: number) {
  const box = (segment: WallSegment) => [Math.min(segment.ax, segment.bx), Math.min(segment.ay, segment.by), Math.max(segment.ax, segment.bx), Math.max(segment.ay, segment.by)];
  const [x0, y0, x1, y1] = segments.map(box).reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);
  const call = ({ ax, ay, bx, by, oneSided }: WallSegment) => {
    const length = Math.hypot(bx - ax, by - ay);
    const ux = Number(num((bx - ax) / length, 5));
    const uy = Number(num((by - ay) / length, 5));
    // La normale et la position sont tirées de la direction arrondie : la droite passe bien par a.
    const line = `vec3(${num(-uy, 5)}, ${num(ux, 5)}, ${num(-ax * uy + ay * ux, 2)})`;
    const run = `vec4(${num(ux, 5)}, ${num(uy, 5)}, ${num(ax * ux + ay * uy, 2)}, ${num(length, 2)})`;
    return `  v = min(v, wallLight(p, s, ${line}, ${run}, ${oneSided ? "1.0" : "0.0"}));`;
  };
  return `
float ${name}(vec2 p, vec2 s) {
  if (p.x < ${num(x0 - reach)} || p.y < ${num(y0 - reach)} || p.x > ${num(x1 + reach)} || p.y > ${num(y1 + reach)}) return 1.0;
  float v = 1.0;
${segments.map(call).join("\n")}
  return v;
}`;
}

/**
 * La même fonction que `build` tant que ses arguments ne changent pas (comparés un à un, par
 * identité, après `keyOf`) : un calcul refait à chaque image ne l'est qu'au changement.
 */
export function rememberLast<A extends unknown[], R>(build: (...args: A) => R, keyOf: (...args: A) => unknown[] = (...args) => args) {
  let last: { key: unknown[]; result: R } | undefined;
  return (...args: A): R => {
    const key = keyOf(...args);
    if (last && last.key.length === key.length && last.key.every((part, i) => part === key[i])) return last.result;
    last = { key, result: build(...args) };
    return last.result;
  };
}

/**
 * Places de murs en réglages, toutes listes comprises. Deux segments prennent trois vec3, soit trois
 * des 224 vecteurs d'uniforms qu'un téléphone garantit au moins : celles-ci en laissent pour les
 * lumières, l'ambiance et la chaleur.
 */
export const UNIFORM_WALLS = 128;

/** Vecteurs d'uniforms gardés pour le reste de l'après-rendu : lumières, ambiances, chaleur. */
const UNIFORM_RESERVE = 96;
/** Au plus, même sur un GPU qui en offre beaucoup : le shader grossit avec les places. */
const UNIFORM_WALLS_MAX = 600;

/**
 * Places de murs en réglages sur ce GPU, d'après les vecteurs d'uniforms qu'il offre à un shader
 * de pixels (MAX_FRAGMENT_UNIFORM_VECTORS) : 224 au moins sur téléphone, souvent 1024 sur ordinateur.
 * Sans réponse, la valeur sûre UNIFORM_WALLS.
 */
export function uniformWallsFor(vectors: number | null | undefined) {
  if (!vectors || !Number.isFinite(vectors)) return UNIFORM_WALLS;
  const walls = Math.floor(((vectors - UNIFORM_RESERVE) / 3) * 2);
  return Math.min(UNIFORM_WALLS_MAX, Math.max(UNIFORM_WALLS, walls - (walls % 2)));
}

/** Lit la limite du GPU dans ce navigateur (WebGL2, comme le rendu d'Owlbear). */
export function detectUniformWalls() {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    const vectors = gl?.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS) as number | undefined;
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return uniformWallsFor(vectors);
  } catch {
    return UNIFORM_WALLS;
  }
}

/**
 * Places d'une liste de `length` murs, qui en avait `previous` : gardées tant qu'elles suffisent
 * sans dépasser une fois et demie le besoin (une porte qui s'ouvre ou se ferme ne recompile pas),
 * sinon refaites avec un quart de marge. Toujours un nombre pair : deux segments par groupe.
 */
export function slotsFor(length: number, previous?: number) {
  if (previous !== undefined && length <= previous && length * 1.5 >= previous) return previous;
  return Math.max(2, Math.ceil((length * SLOT_MARGIN) / 2) * 2);
}

/** Marge des places d'une liste de murs : un quart de plus que ses murs. */
export const SLOT_MARGIN = 1.25;

/** Calcul commun d'un segment passé en réglages : sa droite et sa direction, comme wallFunction les écrit. */
export const WALL_SLOT_HELPERS = `
float wallSegment(vec2 p, vec2 s, vec2 a, vec2 b, float one) {
  vec2 d = b - a;
  float len = length(d);
  // Place libre : un segment nul, qui ne cache rien.
  if (len < 0.01) return 1.0;
  vec2 u = d / len;
  return wallLight(p, s, vec3(-u.y, u.x, a.y * u.x - a.x * u.y), vec4(u, dot(a, u), len), one);
}
float wallPair(vec2 p, vec2 s, vec3 g0, vec3 g1, vec3 g2) {
  float second = step(1.5, g2.z);
  float first = g2.z - 2.0 * second;
  return min(wallSegment(p, s, g0.xy, vec2(g0.z, g1.x), first), wallSegment(p, s, g1.yz, g2.xy, second));
}`;

/** Préfixe des réglages de la liste `index`. */
const slotPrefix = (index: number) => `wl${index}`;

/**
 * Fonction `name` pour la liste `index`, à `slots` places : son cadre (portée comprise) et ses
 * segments sont des réglages (voir wallSlotUniforms). Le code ne dépend que du nombre de places.
 */
export function wallSlotCode(name: string, index: number, slots: number) {
  const prefix = slotPrefix(index);
  const groups = Array.from({ length: slots / 2 }, (_, j) => [`${prefix}_${j}a`, `${prefix}_${j}b`, `${prefix}_${j}c`]);
  return `
uniform vec2 ${prefix}lo;
uniform vec2 ${prefix}hi;
${groups.flat().map((uniform) => `uniform vec3 ${uniform};`).join("\n")}
float ${name}(vec2 p, vec2 s) {
  if (p.x < ${prefix}lo.x || p.y < ${prefix}lo.y || p.x > ${prefix}hi.x || p.y > ${prefix}hi.y) return 1.0;
  float v = 1.0;
${groups.map((group) => `  v = min(v, wallPair(p, s, ${group.join(", ")}));`).join("\n")}
  return v;
}`;
}

/**
 * Réglages de la liste `index` : son cadre élargi de `reach`, puis ses segments deux par deux
 * (a.x, a.y, b.x | b.y, a'.x, a'.y | b'.x, b'.y, sens), les places en trop restant nulles. Le sens
 * vaut 1 pour le premier segment à sens unique, 2 pour le second.
 */
export function wallSlotUniforms(index: number, segments: WallSegment[], slots: number, reach: number): Uniform[] {
  const prefix = slotPrefix(index);
  const xs = segments.flatMap((segment) => [segment.ax, segment.bx]);
  const ys = segments.flatMap((segment) => [segment.ay, segment.by]);
  const uniforms: Uniform[] = [
    { name: `${prefix}lo`, value: { x: Math.min(...xs) - reach, y: Math.min(...ys) - reach } },
    { name: `${prefix}hi`, value: { x: Math.max(...xs) + reach, y: Math.max(...ys) + reach } },
  ];
  const none: WallSegment = { ax: 0, ay: 0, bx: 0, by: 0, oneSided: false };
  for (let j = 0; j < slots / 2; j++) {
    const a = segments[j * 2] ?? none;
    const b = segments[j * 2 + 1] ?? none;
    uniforms.push(
      { name: `${prefix}_${j}a`, value: { x: a.ax, y: a.ay, z: a.bx } },
      { name: `${prefix}_${j}b`, value: { x: a.by, y: b.ax, z: b.ay } },
      { name: `${prefix}_${j}c`, value: { x: b.bx, y: b.by, z: (a.oneSided ? 1 : 0) + (b.oneSided ? 2 : 0) } },
    );
  }
  return uniforms;
}
