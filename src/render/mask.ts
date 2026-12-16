// Masque peint d'une zone, écrit directement dans le code du shader.
// Owlbear n'accepte pas de tableaux en uniform : chaque forme devient une ligne de SkSL,
// et le shader est recompilé quand le masque change (seulement quand le MJ peint).

/**
 * Formes d'un masque, en coordonnées de la carte. `erase` : coup de gomme. `feather` : fondu au
 * bord, en unités de la carte ; absent, celui du masque.
 */
export type Stroke = { erase?: boolean; feather?: number } & (
  | { k: "circle"; x: number; y: number; r: number }
  | { k: "rect"; x: number; y: number; w: number; h: number }
  /** Segment de pinceau : un trait est une suite de segments. */
  | { k: "line"; x1: number; y1: number; x2: number; y2: number; r: number }
  /** Polygone fermé : points à plat [x0, y0, x1, y1, …] */
  | { k: "poly"; p: number[] }
);

const f = (value: number) => {
  const text = (Math.round(value * 10) / 10).toString();
  return text.includes(".") ? text : `${text}.0`;
};

/** Distance signée à la forme : négative dedans. Un polygone a sa propre fonction, nommée d'après le masque. */
function distance(stroke: Stroke, index: number, name: string) {
  switch (stroke.k) {
    case "poly":
      return `${name}_poly${index}(p)`;
    case "circle":
      return `length(p - vec2(${f(stroke.x)}, ${f(stroke.y)})) - ${f(stroke.r)}`;
    case "rect":
      return `box(p, vec2(${f(stroke.x + stroke.w / 2)}, ${f(stroke.y + stroke.h / 2)}), vec2(${f(Math.abs(stroke.w) / 2)}, ${f(Math.abs(stroke.h) / 2)}))`;
    case "line":
      return `capsule(p, vec2(${f(stroke.x1)}, ${f(stroke.y1)}), vec2(${f(stroke.x2)}, ${f(stroke.y2)}), ${f(stroke.r)})`;
  }
}

function bounds(stroke: Stroke) {
  switch (stroke.k) {
    case "circle":
      return [stroke.x - stroke.r, stroke.y - stroke.r, stroke.x + stroke.r, stroke.y + stroke.r];
    case "rect":
      return [Math.min(stroke.x, stroke.x + stroke.w), Math.min(stroke.y, stroke.y + stroke.h), Math.max(stroke.x, stroke.x + stroke.w), Math.max(stroke.y, stroke.y + stroke.h)];
    case "line":
      return [Math.min(stroke.x1, stroke.x2) - stroke.r, Math.min(stroke.y1, stroke.y2) - stroke.r, Math.max(stroke.x1, stroke.x2) + stroke.r, Math.max(stroke.y1, stroke.y2) + stroke.r];
    case "poly": {
      const xs = stroke.p.filter((_, i) => i % 2 === 0);
      const ys = stroke.p.filter((_, i) => i % 2 === 1);
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    }
  }
}

/**
 * Distance signée à un polygone (méthode d'Inigo Quilez), déroulée arête par arête : SkSL
 * n'accepte pas de tableau de points, chaque polygone a donc sa propre fonction.
 */
export function polygonFunction(points: number[], index: number, name: string) {
  const vertices: [number, number][] = [];
  for (let i = 0; i < points.length; i += 2) vertices.push([points[i], points[i + 1]]);
  const v = (i: number) => `vec2(${f(vertices[i][0])}, ${f(vertices[i][1])})`;
  const edges = vertices
    .map((_, i) => {
      const j = (i + vertices.length - 1) % vertices.length;
      return `  e = ${v(j)} - ${v(i)};
  w = p - ${v(i)};
  b = w - e * clamp(dot(w, e) / max(dot(e, e), 0.0001), 0.0, 1.0);
  d = min(d, dot(b, b));
  c1 = p.y >= ${f(vertices[i][1])};
  c2 = p.y < ${f(vertices[j][1])};
  c3 = e.x * w.y > e.y * w.x;
  if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;`;
    })
    .join("\n");
  return `float ${name}_poly${index}(vec2 p) {
  vec2 e; vec2 w; vec2 b; bool c1; bool c2; bool c3;
  float d = dot(p - ${v(0)}, p - ${v(0)});
  float s = 1.0;
${edges}
  return s * sqrt(d);
}`;
}

/** Fonctions communes à tous les masques d'un même shader. */
export const MASK_HELPERS = `
float box(vec2 p, vec2 c, vec2 h) {
  vec2 d = abs(p - c) - h;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}
float capsule(vec2 p, vec2 a, vec2 b, float r) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 0.0001), 0.0, 1.0);
  return length(pa - ba * h) - r;
}`;

type Box = [number, number, number, number];

/** Arbre de découpage du masque : une feuille liste ses formes, dans l'ordre du dessin. */
export type MaskNode = { shapes: number[] } | { axis: 0 | 1; at: number; low: MaskNode; high: MaskNode };

const LEAF_SHAPES = 6;
const MAX_DEPTH = 10;
const overlaps = (a: Box, b: Box) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

/**
 * Coupe `region` en deux, le long de son côté le plus long, jusqu'à ce que chaque morceau ne
 * touche plus que quelques formes. Une forme à cheval sur la coupe va des deux côtés ; une forme
 * qui ne touche pas un morceau n'y change rien (peinture nulle, gomme nulle), on l'y omet.
 */
export function maskTree(boxes: Box[], region: Box, leafShapes = LEAF_SHAPES, shapes = boxes.map((_, i) => i), depth = 0): MaskNode {
  if (shapes.length <= leafShapes || depth >= MAX_DEPTH) return { shapes };
  const axis = region[2] - region[0] >= region[3] - region[1] ? 0 : 1;
  // Arrondie comme dans le shader : la coupe testée par le pixel est exactement celle-ci.
  const at = Math.round((region[axis] + region[axis + 2]) * 5) / 10;
  const lowRegion: Box = [...region];
  lowRegion[axis + 2] = at;
  const highRegion: Box = [...region];
  highRegion[axis] = at;
  const low = shapes.filter((i) => overlaps(boxes[i], lowRegion));
  const high = shapes.filter((i) => overlaps(boxes[i], highRegion));
  // Toutes les formes couvrent les deux moitiés : couper n'évite rien.
  if (low.length === shapes.length && high.length === shapes.length) return { shapes };
  return { axis, at, low: maskTree(boxes, lowRegion, leafShapes, low, depth + 1), high: maskTree(boxes, highRegion, leafShapes, high, depth + 1) };
}

/** Formes écrites dans le shader, toutes feuilles confondues : une forme à cheval compte plusieurs fois. */
export const treeSize = (node: MaskNode): number => ("shapes" in node ? node.shapes.length : treeSize(node.low) + treeSize(node.high));

/**
 * Arbre dont le code reste proche de celui du masque sans arbre : les grandes formes, copiées
 * dans chaque feuille qu'elles touchent, peuvent le faire grossir. Les feuilles s'élargissent alors.
 */
function boundedTree(boxes: Box[], region: Box) {
  const budget = boxes.length * 3 + 32;
  for (let leafShapes = LEAF_SHAPES; ; leafShapes *= 2) {
    const tree = maskTree(boxes, region, leafShapes);
    if (treeSize(tree) <= budget || leafShapes >= boxes.length) return tree;
  }
}

/**
 * Fonction SkSL `float <name>(vec2 p)` : 1 dans la zone peinte, 0 dehors, avec au bord de chaque
 * forme son fondu, ou `feather` unités pour une forme qui n'a pas le sien. Le fondu est centré sur
 * le bord : il commence à l'intérieur de la forme et déborde d'autant. Sans formes (null) : toute la scène. Plusieurs masques peuvent
 * cohabiter dans un shader, chacun sous son nom (après MASK_HELPERS).
 *
 * Chaque pixel descend un arbre de découpage (une dizaine de comparaisons, le même chemin pour
 * ses voisins) et n'évalue que les formes de sa feuille, au lieu de toutes les formes de la zone.
 * Mesuré (Apple M4 Pro, 1920×1080 au ratio 4, 6 effets dans une zone de 300 formes) : 8 images
 * par seconde avec toutes les formes à la suite, 28 avec l'arbre, presque autant que les mêmes
 * effets sans zone. En échange, le shader est jusqu'à deux fois plus long et se compile plus
 * lentement : le rendu attend que le MJ cesse de peindre pour le recompiler (voir render/index.ts).
 */
export function maskFunction(name: string, strokes: Stroke[] | null, feather: number) {
  if (!strokes) return `float ${name}(vec2 p) { return 1.0; }`;
  const painted = strokes.filter((stroke) => !stroke.erase);
  if (!painted.length) return `float ${name}(vec2 p) { return 0.0; }`;
  /** Largeur du fondu d'une forme : une demi-unité au moins, pour un bord net sans crénelage. */
  const margin = (stroke: Stroke) => Math.max(stroke.feather ?? feather, 0.5);
  const region = painted
    .map((stroke): Box => {
      const [x0, y0, x1, y1] = bounds(stroke);
      return [x0 - margin(stroke), y0 - margin(stroke), x1 + margin(stroke), y1 + margin(stroke)];
    })
    .reduce((a, b): Box => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);
  const cover = `${name}_cover`;
  const line = (index: number) => {
    const stroke = strokes[index];
    const covered = `${cover}(${distance(stroke, index, name)}, ${f(margin(stroke))})`;
    return stroke.erase ? `m = min(m, 1.0 - ${covered});` : `m = max(m, ${covered});`;
  };
  /** Une gomme avant toute peinture ne retire rien d'un masque encore vide. */
  const leaf = (shapes: number[], indent: string) => {
    const first = shapes.findIndex((index) => !strokes[index].erase);
    return first < 0 ? [] : shapes.slice(first).map((index) => `${indent}${line(index)}`);
  };
  const branch = (node: MaskNode, indent: string): string[] => {
    if ("shapes" in node) return leaf(node.shapes, indent);
    return [
      `${indent}if (p.${node.axis ? "y" : "x"} < ${f(node.at)}) {`,
      ...branch(node.low, `${indent}  `),
      `${indent}} else {`,
      ...branch(node.high, `${indent}  `),
      `${indent}}`,
    ];
  };
  // Au-delà de sa portée (son fondu compris), une forme ne change pas le masque.
  const boxes = strokes.map((stroke): Box => {
    const reach = margin(stroke) / 2 + 1;
    const [x0, y0, x1, y1] = bounds(stroke);
    return [x0 - reach, y0 - reach, x1 + reach, y1 + reach];
  });
  const body = branch(boundedTree(boxes, region), "  ");
  return `
${strokes.map((stroke, index) => (stroke.k === "poly" ? polygonFunction(stroke.p, index, name) : "")).filter(Boolean).join("\n")}
float ${cover}(float d, float width) {
  return clamp(0.5 - d / width, 0.0, 1.0);
}
float ${name}(vec2 p) {
  if (p.x < ${f(region[0])} || p.y < ${f(region[1])} || p.x > ${f(region[2])} || p.y > ${f(region[3])}) return 0.0;
  float m = 0.0;
${body.join("\n")}
  return m;
}`;
}

/** Un seul masque, nommé `mask`, avec ses fonctions communes. */
export const maskSksl = (strokes: Stroke[] | null, feather: number) =>
  `${MASK_HELPERS}\n${maskFunction("mask", strokes, feather)}`;

/**
 * Simplifie un coup de pinceau (Ramer-Douglas-Peucker) : les points qui s'écartent de moins de
 * `tolerance` de la ligne droite sont retirés. Un trait de 100 points en garde une dizaine.
 */
export function simplifyStroke(points: { x: number; y: number }[], tolerance: number): { x: number; y: number }[] {
  if (points.length <= 2) return points;
  const [first, last] = [points[0], points[points.length - 1]];
  const dx = last.x - first.x;
  const dy = last.y - first.y;
  const length = Math.hypot(dx, dy);
  let farthest = 0;
  let index = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const point = points[i];
    const distance = length
      ? Math.abs(dy * point.x - dx * point.y + last.x * first.y - last.y * first.x) / length
      : Math.hypot(point.x - first.x, point.y - first.y);
    if (distance > farthest) {
      farthest = distance;
      index = i;
    }
  }
  if (farthest <= tolerance) return [first, last];
  return [...simplifyStroke(points.slice(0, index + 1), tolerance).slice(0, -1), ...simplifyStroke(points.slice(index), tolerance)];
}

// --- Le même masque, calculé en un point (pour le son) -----------------------------------------

const boxDistance = (px: number, py: number, cx: number, cy: number, hx: number, hy: number) => {
  const dx = Math.abs(px - cx) - hx, dy = Math.abs(py - cy) - hy;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0);
};

const capsuleDistance = (px: number, py: number, ax: number, ay: number, bx: number, by: number, r: number) => {
  const pax = px - ax, pay = py - ay, bax = bx - ax, bay = by - ay;
  const h = Math.min(1, Math.max(0, (pax * bax + pay * bay) / Math.max(bax * bax + bay * bay, 0.0001)));
  return Math.hypot(pax - bax * h, pay - bay * h) - r;
};

/** Distance signée à un polygone fermé (Inigo Quilez) : négative dedans. */
function polygonDistance(px: number, py: number, p: number[]) {
  const n = p.length / 2;
  let d = (px - p[0]) ** 2 + (py - p[1]) ** 2;
  let sign = 1;
  for (let i = 0, j = n - 1; i < n; j = i, i++) {
    const vix = p[2 * i], viy = p[2 * i + 1], vjx = p[2 * j], vjy = p[2 * j + 1];
    const ex = vjx - vix, ey = vjy - viy, wx = px - vix, wy = py - viy;
    const h = Math.min(1, Math.max(0, (wx * ex + wy * ey) / Math.max(ex * ex + ey * ey, 0.0001)));
    d = Math.min(d, (wx - ex * h) ** 2 + (wy - ey * h) ** 2);
    const a = py >= viy, b = py < vjy, c = ex * wy > ey * wx;
    if ((a && b && c) || (!a && !b && !c)) sign = -sign;
  }
  return sign * Math.sqrt(d);
}

function strokeDistance(stroke: Stroke, x: number, y: number) {
  switch (stroke.k) {
    case "circle":
      return Math.hypot(x - stroke.x, y - stroke.y) - stroke.r;
    case "rect":
      return boxDistance(x, y, stroke.x + stroke.w / 2, stroke.y + stroke.h / 2, Math.abs(stroke.w) / 2, Math.abs(stroke.h) / 2);
    case "line":
      return capsuleDistance(x, y, stroke.x1, stroke.y1, stroke.x2, stroke.y2, stroke.r);
    case "poly":
      return polygonDistance(x, y, stroke.p);
  }
}

/**
 * Valeur du masque en un point, comme maskFunction la calcule dans le shader : 1 dans la zone, 0
 * dehors, le fondu entre les deux. `minFeather` : fondu minimal, en unités de la carte (le son veut
 * un passage plus doux qu'un bord net à l'écran). Sans formes (null) : toute la scène.
 */
export function maskAt(strokes: Stroke[] | null, feather: number, point: { x: number; y: number }, minFeather = 0.5) {
  if (!strokes) return 1;
  let m = 0;
  for (const stroke of strokes) {
    const width = Math.max(stroke.feather ?? feather, 0.5, minFeather);
    const covered = Math.min(1, Math.max(0, 0.5 - strokeDistance(stroke, point.x, point.y) / width));
    m = stroke.erase ? Math.min(m, 1 - covered) : Math.max(m, covered);
  }
  return m;
}
