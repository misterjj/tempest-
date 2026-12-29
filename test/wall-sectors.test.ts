import { describe, expect, it } from "vitest";
import { directionOf, fewerSectors, sectorCode, sectorLimit, sectorsAround, sectorSlots, sectorUniforms, turnOf } from "../src/render/wall-sectors";
import { wantedPost } from "../src/render/post";
import { shaderCost } from "../src/render/shader-cost";
import { newLamp } from "../src/state";
import type { WallSegment } from "../src/walls";

const wall = (ax: number, ay: number, bx: number, by: number, oneSided = false): WallSegment => ({ ax, ay, bx, by, oneSided });
/** Le point (x, y), vu d'une lumière en (0, 0), est-il dans l'ombre ? Comme le shader. */
const dark = (sectors: ReturnType<typeof sectorsAround>, x: number, y: number) => {
  const here = sectors.filter((sector) => sector.edge <= turnOf(x, y)).at(-1)!;
  return x * here.x + y * here.y > 1;
};

describe("ombre des murs par secteurs", () => {
  it("mesure les angles tout autour, et les relit", () => {
    let last = -2;
    for (let i = 1; i < 72; i++) {
      const angle = (i * Math.PI) / 36 - Math.PI * 2;
      const turn = turnOf(-Math.cos(-angle + Math.PI), -Math.sin(-angle + Math.PI));
      const { x, y } = directionOf(turn);
      expect(turnOf(x, y)).toBeCloseTo(turn, 9);
      last = Math.max(last, turn);
    }
    expect(turnOf(1, 0)).toBe(2);
    expect(turnOf(0, 1)).toBe(1);
    expect(turnOf(0, -1)).toBe(-1);
  });

  it("donne la même ombre que le trajet de la lumière, murs croisés compris", () => {
    let seed = 5;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const walls = Array.from({ length: 120 }, () => {
      const [x, y, turn, long] = [(random() - 0.5) * 2000, (random() - 0.5) * 2000, random() * 7, 50 + random() * 400];
      return wall(x, y, x + Math.cos(turn) * long, y + Math.sin(turn) * long);
    });
    const sectors = sectorsAround(walls, 0, 0, 2000, 0);
    const cut = (px: number, py: number, w: WallSegment) => {
      const side = (ax: number, ay: number, bx: number, by: number, x: number, y: number) => Math.sign((bx - ax) * (y - ay) - (by - ay) * (x - ax));
      return side(0, 0, px, py, w.ax, w.ay) !== side(0, 0, px, py, w.bx, w.by) && side(w.ax, w.ay, w.bx, w.by, 0, 0) !== side(w.ax, w.ay, w.bx, w.by, px, py);
    };
    for (let i = 0; i < 3000; i++) {
      const [px, py] = [(random() - 0.5) * 2000, (random() - 0.5) * 2000];
      expect(dark(sectors, px, py)).toBe(walls.some((w) => cut(px, py, w)));
    }
  });

  it("laisse passer un mur tout près de la lumière, et un sens unique de son côté ouvert", () => {
    expect(dark(sectorsAround([wall(-100, 20, 100, 20)], 0, 0, 1000, 37), 0, 200)).toBe(false);
    expect(dark(sectorsAround([wall(-100, 50, 100, 50)], 0, 0, 1000, 37), 0, 200)).toBe(true);
    const sides = [wall(-100, 50, 100, 50, true), wall(100, 50, -100, 50, true)].map((one) => dark(sectorsAround([one], 0, 0, 1000, 0), 0, 200));
    expect(sides).toEqual([false, true]);
  });

  it("garde le même code quand une porte s'ouvre, et borne ses places", () => {
    expect(sectorSlots(20, 128)).toBe(32);
    expect(sectorSlots(30, 128, 32)).toBe(32);
    expect(sectorSlots(12, 128, 32)).toBe(32);
    expect(sectorSlots(33, 128, 32)).toBe(64);
    expect(sectorSlots(500, 64)).toBe(64);
    expect([1, 4, 8, 50].map((lamps) => sectorLimit(lamps, 512))).toEqual([128, 128, 64, 8]);
  });

  it("réunit les secteurs les plus étroits quand il y en a trop", () => {
    const sectors = [-2, -1, -0.99, 0, 1].map((edge, i) => ({ edge, x: i / 100, y: 0 }));
    const fewer = fewerSectors(sectors, 4);
    expect(fewer.map((sector) => sector.edge)).toEqual([-2, -1, 0, 1]);
    expect(fewerSectors(sectors, 1)).toHaveLength(1);
    expect(fewerSectors(sectors, 1)[0].edge).toBe(-2);
  });

  it("déclare un réglage par place, plus les deux voisins du tour pour la pénombre", () => {
    const sectors = sectorsAround([wall(-100, 50, 100, 50)], 0, 0, 1000, 0);
    for (const hard of [true, false]) {
      const declared = [...sectorCode("wallsAt0", 0, 8, hard, 150).matchAll(/uniform vec[23] (\w+);/g)].map((match) => match[1]);
      expect(sectorUniforms(0, { x: 0, y: 0 }, sectors, 8, hard).map((uniform) => uniform.name)).toEqual(declared);
      expect(declared).toHaveLength(hard ? 9 : 11);
    }
  });

  // Scène d'un joueur figé une minute par Direct3D : 687 murs, une lumière. L'après-rendu faisait 8 500 opérations.
  it("reste petit et rapide à préparer avec des centaines de murs", () => {
    const walls = Array.from({ length: 687 }, (_, i) => wall((i % 30) * 100 - 1500, Math.floor(i / 30) * 120 - 1300, (i % 30) * 100 - 1430, Math.floor(i / 30) * 120 - 1270));
    const lamp = { ...newLamp("", "torch", "l"), x: 0, y: 0, radius: 8 };
    const looks = [{ zone: "scene", weight: 1, light: { tint: { x: 1, y: 1, z: 1 }, bright: 0.5, sat: 1, contr: 1 }, filters: {} }];
    const post = (dx = 0) => wantedPost({ weather: [], looks }, [], "low", 150, [{ ...lamp, x: dx }], [], null, null, { walls, sectors: true })[0];
    const start = performance.now();
    const before = post();
    expect(performance.now() - start).toBeLessThan(500);
    expect(before.sksl).not.toContain("wallLight");
    expect(shaderCost(before.sksl).total).toBeLessThan(600);
    expect(post(40).sksl).toBe(before.sksl);
  });

  it("suit la lumière que l'outil tient, sans changer le code, et garde sinon le dernier point connu", () => {
    const walls = Array.from({ length: 200 }, (_, i) => wall((i % 20) * 60 + 1000, Math.floor(i / 20) * 90 - 400, (i % 20) * 60 + 1040, Math.floor(i / 20) * 90 - 370));
    walls.push(wall(-100, 50, 100, 50));
    const lamp = { ...newLamp("", "torch", "l"), x: 0, y: 0, radius: 4 };
    const looks = [{ zone: "scene", weight: 1, light: { tint: { x: 1, y: 1, z: 1 }, bright: 0.5, sat: 1, contr: 1 }, filters: {} }];
    const post = (heldAt?: { x: number; y: number }) => wantedPost({ weather: [], looks }, [], "low", 150, [{ ...lamp, ...(heldAt ? { heldAt } : {}) }], [], null, null, { walls, sectors: true })[0];
    const setting = (effect: ReturnType<typeof post>, name: string) => effect.uniforms.find((uniform) => uniform.name === name)?.value;
    const still = post();
    expect(setting(still, "sc0from")).toEqual({ x: 0, y: 0 });
    expect(still.sksl).toContain("vec2 d = p - sc0from;");
    // Parmi 200 murs : bien plus de secteurs qu'au départ.
    const held = post({ x: 1500, y: 0 });
    expect(setting(held, "sc0from")).toEqual({ x: 1500, y: 0 });
    expect(setting(held, "sc0_1")).not.toEqual(setting(still, "sc0_1"));
    expect(held.sksl).toBe(still.sksl);
  });
});
