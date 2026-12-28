// Écritures possibles de l'ombre des murs, pour comparer leur temps de compilation (voir run.mjs).
// Chacune donne `float wallsAt0(vec2 p, vec2 s)` et ses réglages.
import type { Uniform } from "@owlbear-rodeo/sdk";
import type { WallSegment } from "../src/walls";
import { wallHelpers, wallLine, WALL_NEAR, wallSlotCode, wallSlotUniforms } from "../src/render/wall-shadow";

export interface Variant {
  code: string;
  uniforms: Uniform[];
}
type Build = (walls: WallSegment[], slots: number, hard: boolean, unit: number) => Variant;

const REACH = 1e6;
const list = (count: number, one: (i: number) => string) => Array.from({ length: count }, (_, i) => one(i)).join("\n");

/** Trois murs à la fois : chaque composante d'un vec3 est un mur. Mêmes formules que wallLight, ramenées à la lumière. */
export const trioHelper = (hard: boolean, unit: number) => {
  const soft = Math.max(1, unit * 0.01).toFixed(1);
  const near = (WALL_NEAR * unit).toFixed(1);
  return `
vec3 wallTrio(vec2 d, vec2 s, vec3 ax, vec3 ay, vec3 bx, vec3 by, vec3 len, vec3 one) {
  ax -= s.x; ay -= s.y; bx -= s.x; by -= s.y;
  vec3 c1 = d.x * ay - d.y * ax;
  vec3 c2 = d.x * by - d.y * bx;
  vec3 area = ax * by - ay * bx;
  vec3 past = area + c1 - c2;
  vec3 k = len / (area + step(abs(area), vec3(0.0001)));
  vec3 over = max(c1 * k, -c2 * k);
  vec3 along = abs(ax * (bx - ax) + ay * (by - ay) + 0.5 * len * len);
  vec3 near = step(abs(area), ${near} * len) * step(along, (0.5 * len + ${near}) * len);
  vec3 shut = (1.0 - step(0.0, area * past)) * step(0.0, area * one) * (1.0 - near);${
    hard
      ? `
  return shut * step(over, vec3(0.0));`
      : `
  vec3 behind = abs(past) / max(len, 0.01);
  return shut * smoothstep(0.0, ${soft}, behind) * (1.0 - smoothstep(vec3(0.0), ${soft} + behind * 0.06, over));`
  }
}`;
};

const trioUniforms = (walls: WallSegment[], slots: number): Uniform[] =>
  Array.from({ length: Math.ceil(slots / 3) }, (_, j) => {
    const three = [0, 1, 2].map((k) => walls[j * 3 + k]);
    const pack = (read: (wall: WallSegment) => number) => ({ x: three[0] ? read(three[0]) : 0, y: three[1] ? read(three[1]) : 0, z: three[2] ? read(three[2]) : 0 });
    return [
      { name: `t${j}a`, value: pack((w) => w.ax) },
      { name: `t${j}b`, value: pack((w) => w.ay) },
      { name: `t${j}c`, value: pack((w) => w.bx) },
      { name: `t${j}d`, value: pack((w) => w.by) },
      { name: `t${j}e`, value: pack((w) => Math.hypot(w.bx - w.ax, w.by - w.ay)) },
      { name: `t${j}f`, value: pack((w) => (w.oneSided ? 1 : 0)) },
    ];
  }).flat();
const TRIO = ["a", "b", "c", "d", "e", "f"];
const trioDeclare = (groups: number) => list(groups, (j) => TRIO.map((k) => `uniform vec3 t${j}${k};`).join(" "));

export const VARIANTS: Record<string, Build> = {
  actuel: (walls, slots, hard, unit) => ({ code: wallHelpers(hard, unit) + wallSlotCode("wallsAt0", 0, slots), uniforms: wallSlotUniforms(0, walls, slots, REACH) }),

  trio: (walls, slots, hard, unit) => {
    const groups = Math.ceil(slots / 3);
    return {
      code: `${trioDeclare(groups)}
${trioHelper(hard, unit)}
float wallsAt0(vec2 p, vec2 s) {
  vec2 d = p - s;
  vec3 h = vec3(0.0);
${list(groups, (j) => `  h = max(h, wallTrio(d, s, ${TRIO.map((k) => `t${j}${k}`).join(", ")}));`)}
  return 1.0 - max(h.x, max(h.y, h.z));
}`,
      uniforms: trioUniforms(walls, slots),
    };
  },

  "trio-boucle": (walls, slots, hard, unit) => {
    const groups = Math.ceil(slots / 3);
    return {
      code: `${trioDeclare(groups)}
${trioHelper(hard, unit)}
float wallsAt0(vec2 p, vec2 s) {
  vec2 d = p - s;
  vec3 h = vec3(0.0);
${TRIO.map((k) => `  vec3 ${k}[${groups}];`).join("\n")}
${list(groups, (j) => TRIO.map((k) => `  ${k}[${j}] = t${j}${k};`).join(""))}
  for (int i = 0; i < ${groups}; i++) h = max(h, wallTrio(d, s, a[i], b[i], c[i], d_(d)[i], e[i], f[i]));
  return 1.0 - max(h.x, max(h.y, h.z));
}`
        .replace("vec3 d[", "vec3 dd[")
        .replace(/ d\[(\d+)\] =/g, " dd[$1] =")
        .replace("d_(d)[i]", "dd[i]"),
      uniforms: trioUniforms(walls, slots),
    };
  },

  boucle: (walls, slots, hard, unit) => ({
    code: `${list(slots, (j) => `uniform vec3 wl${j}a; uniform vec3 wl${j}b;`)}
${wallHelpers(hard, unit)}
float wallsAt0(vec2 p, vec2 s) {
  vec3 line[${slots}];
  vec3 run[${slots}];
${list(slots, (j) => `  line[${j}] = wl${j}a; run[${j}] = wl${j}b;`)}
  float v = 1.0;
  for (int i = 0; i < ${slots}; i++) v = min(v, wallLight(p, s, line[i], run[i]));
  return v;
}`,
    uniforms: Array.from({ length: slots }, (_, j) => {
      const { line, run } = walls[j] ? wallLine(walls[j]) : { line: { x: 0, y: 0, z: 0 }, run: { x: 0, y: 0, z: 0 } };
      return [{ name: `wl${j}a`, value: line }, { name: `wl${j}b`, value: run }];
    }).flat(),
  }),

  // Temps de compilation seulement : les seuils ne sont pas calculés, l'ombre est donc fausse.
  arbre: (walls, slots, hard, unit) => {
    const pick = (from: number, to: number, indent: string): string => {
      if (to - from === 1) return `${indent}line = wl${from}a; run = wl${from}b;`;
      const half = (from + to) >> 1;
      return `${indent}if (turn < edge${half}) {\n${pick(from, half, `${indent} `)}\n${indent}} else {\n${pick(half, to, `${indent} `)}\n${indent}}`;
    };
    return {
      code: `${list(slots, (j) => `uniform vec3 wl${j}a; uniform vec3 wl${j}b; uniform float edge${j};`)}
${wallHelpers(hard, unit)}
float wallsAt0(vec2 p, vec2 s) {
  vec2 d = p - s;
  float turn = d.x / (abs(d.x) + abs(d.y) + 0.0001);
  turn = d.y < 0.0 ? -1.0 - turn : 1.0 + turn;
  vec3 line; vec3 run;
${pick(0, slots, "  ")}
  return wallLight(p, s, line, run);
}`,
      uniforms: [...VARIANTS.boucle(walls, slots, hard, unit).uniforms, ...Array.from({ length: slots }, (_, j) => ({ name: `edge${j}`, value: (j / slots) * 4 - 2 }))],
    };
  },
};
