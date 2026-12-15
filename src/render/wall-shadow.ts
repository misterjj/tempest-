// Ombre des murs pour les lumières : `float <nom>(vec2 p, vec2 s)` vaut 1 où la lumière partie de
// s arrive en p, 0 derrière un mur. Owlbear n'accepte pas de tableaux en uniform : chaque segment
// est écrit dans le code, et le shader n'est recompilé que quand les murs changent. Une lumière
// portée qui se déplace n'y change rien : sa position reste un réglage.
//
// Skia refuse un programme trop gros (« program is too large ») : il compte le corps d'une
// fonction à chaque appel, donc chaque paire lumière × mur. D'où un test court par paire, et un
// nombre de paires borné (voir WALL_PAIRS et wallsPerSource).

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
