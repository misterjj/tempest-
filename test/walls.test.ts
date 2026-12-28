import { describe, expect, it, vi } from "vitest";
import { sameSegments, toMap, wallSegments, wallsInSight, wallsPerSource, type WallLike, type WallSegment } from "../src/walls";
import { rememberLast, slotsFor, UNIFORM_WALLS, uniformWallsFor, wallFunction, wallHelpers, wallReach, wallSlotCode, wallSlotUniforms } from "../src/render/wall-shadow";

const wall = (points: { x: number; y: number }[], change: Partial<WallLike> = {}): WallLike => ({
  points,
  position: { x: 0, y: 0 },
  rotation: 0,
  scale: { x: 1, y: 1 },
  visible: true,
  doubleSided: true,
  ...change,
});

describe("murs natifs ramenés sur la carte", () => {
  // Relevé sur un mur de Dynamic Fog, attaché à une forme de brouillard tournée puis agrandie.
  it("applique la position, la rotation puis l'échelle du mur", () => {
    const at = { position: { x: 900, y: 600 }, scale: { x: 1, y: 1 } };
    expect(toMap({ x: 75, y: -372 }, { ...at, rotation: 0 })).toEqual({ x: 975, y: 228 });
    const turned = toMap({ x: 75, y: -372 }, { ...at, rotation: 90 });
    expect(turned.x).toBeCloseTo(1272);
    expect(turned.y).toBeCloseTo(675);
    const stretched = toMap({ x: 10, y: 20 }, { position: { x: 0, y: 0 }, rotation: 0, scale: { x: 2, y: 3 } });
    expect(stretched).toEqual({ x: 20, y: 60 });
  });

  it("fait un segment de chaque paire de points qui se suivent, au dixième", () => {
    const segments = wallSegments([wall([{ x: 0, y: 0 }, { x: 100.04, y: 0 }, { x: 100.04, y: 50.26 }], { position: { x: 10, y: 0 } })]);
    expect(segments).toEqual([
      { ax: 10, ay: 0, bx: 110, by: 0, oneSided: false },
      { ax: 110, ay: 0, bx: 110, by: 50.3, oneSided: false },
    ]);
  });

  it("laisse passer la lumière par une fenêtre, et garde le sens d'un mur à sens unique", () => {
    const window = wall([{ x: 0, y: 0 }, { x: 100, y: 0 }], { visible: false });
    const oneWay = wall([{ x: 0, y: 0 }, { x: 0, y: 100 }], { doubleSided: false });
    expect(wallSegments([window, oneWay])).toEqual([{ ax: 0, ay: 0, bx: 0, by: 100, oneSided: true }]);
  });

  it("retire les points qui s'écartent de moins d'une unité de la ligne droite", () => {
    // Coin arrondi d'un contour de Dynamic Fog : un quart de cercle de 3 unités de rayon.
    const corner = Array.from({ length: 9 }, (_, i) => ({ x: 97 + 3 * Math.sin((i * Math.PI) / 16), y: 3 - 3 * Math.cos((i * Math.PI) / 16) }));
    const segments = wallSegments([wall([{ x: 0, y: 0 }, { x: 50, y: 0.4 }, ...corner, { x: 100, y: 100 }])]);
    expect(segments.length).toBeLessThanOrEqual(4);
    expect(segments[0]).toMatchObject({ ax: 0, ay: 0 });
    expect(segments.at(-1)).toMatchObject({ bx: 100, by: 100 });
  });

  it("ignore un point répété, qui ne cache rien", () => {
    expect(wallSegments([wall([{ x: 5, y: 5 }, { x: 5, y: 5 }])])).toEqual([]);
  });

  it("reconnaît des murs inchangés, à la position près", () => {
    const a = wallSegments([wall([{ x: 0, y: 0 }, { x: 100, y: 0 }])]);
    expect(sameSegments(a, wallSegments([wall([{ x: 0, y: 0 }, { x: 100, y: 0 }])]))).toBe(true);
    expect(sameSegments(a, wallSegments([wall([{ x: 0, y: 0 }, { x: 100, y: 1 }])]))).toBe(false);
  });
});

describe("murs de chaque lumière", () => {
  const along = (y: number, x = 0): WallSegment => ({ ax: x, ay: y, bx: x + 100, by: y, oneSided: false });

  it("donne à toutes la même liste tant que les paires tiennent : une lumière qui bouge ne change rien", () => {
    const segments = [along(10), along(5000)];
    const { lists, cut } = wallsPerSource(segments, [{ x: 0, y: 0, reach: 500 }, { x: 900, y: 0, reach: 500 }], 4);
    expect(lists).toEqual([segments, segments]);
    expect(lists[0]).toBe(segments);
    expect(cut).toBe(false);
  });

  it("au-delà, ne garde pour chacune que les murs à sa portée, les plus proches d'abord", () => {
    const { lists, cut } = wallsPerSource([along(400), along(5000), along(10), along(5100, 3000)], [{ x: 50, y: 0, reach: 500 }, { x: 3050, y: 5000, reach: 500 }], 4);
    expect(lists).toEqual([[along(10), along(400)], [along(5100, 3000)]]);
    expect(cut).toBe(false);
  });

  it("partage les paires : une lumière qui a peu de murs laisse sa part aux autres", () => {
    // En gradins : aucun ne cache tout à fait le suivant, la lumière les voit tous.
    const crowded = [10, 20, 30, 40, 50].map((y, i) => ({ ax: 50 - i * 60, ay: y, bx: 150 + i * 60, by: y, oneSided: false }));
    const alone = along(5010, 3000);
    const { lists, cut } = wallsPerSource([...crowded, alone], [{ x: 50, y: 0, reach: 500 }, { x: 3050, y: 5000, reach: 500 }], 4);
    expect(lists).toEqual([crowded.slice(0, 3), [alone]]);
    expect(cut).toBe(true);
  });
});

describe("murs vus par une lumière", () => {
  const segment = (ax: number, ay: number, bx: number, by: number, oneSided = false): WallSegment => ({ ax, ay, bx, by, oneSided });
  const room = [segment(-100, -100, 100, -100), segment(100, -100, 100, 100), segment(100, 100, -100, 100), segment(-100, 100, -100, -100)];
  const behind = segment(-50, 300, 50, 300);

  it("oublie les murs entièrement cachés par d'autres", () => {
    const seen = wallsInSight([...room, behind], { x: 0, y: 0, reach: 1000 });
    expect(room.every((wall) => seen.has(wall))).toBe(true);
    expect(seen.has(behind)).toBe(false);
  });

  it("garde ce qu'on voit par une porte ouverte", () => {
    const open = [room[0], room[1], room[3], segment(100, 100, 20, 100), segment(-20, 100, -100, 100)];
    expect(wallsInSight([...open, behind], { x: 0, y: 0, reach: 1000 }).has(behind)).toBe(true);
  });

  it("voit au travers d'un mur à sens unique, de son côté ouvert seulement", () => {
    const oneWay = [room[0], room[1], room[3]];
    const seenWith = (wall: WallSegment) => wallsInSight([...oneWay, wall, behind], { x: 0, y: 0, reach: 1000 }).has(behind);
    // La lumière est à la gauche de l'un, à la droite de l'autre (y vers le bas).
    expect([seenWith(segment(-100, 100, 100, 100, true)), seenWith(segment(100, 100, -100, 100, true))].sort()).toEqual([false, true]);
    expect(seenWith(segment(100, 100, -100, 100, true))).toBe(false);
  });

  it("tient compte de toute la case, et d'un mur trop proche pour arrêter la lumière", () => {
    expect(wallsInSight([...room, behind], { x: 0, y: 95, reach: 1000, cell: 20 }).has(behind)).toBe(true);
    expect(wallsInSight([...room, behind], { x: 0, y: 95, reach: 1000, near: 10 }).has(behind)).toBe(true);
  });
});

describe("portée des murs", () => {
  it("arrondit au palier supérieur, une fois et demie le précédent à partir d'une case", () => {
    expect(wallReach(10, 150)).toBe(150);
    expect(wallReach(150, 150)).toBe(150);
    expect(wallReach(151, 150)).toBe(225);
    expect(wallReach(225, 150)).toBe(225);
    expect(wallReach(6 * 150, 150)).toBeCloseTo(150 * 1.5 ** 5);
  });

  it("garde le même palier pour des portées proches : le curseur ne recompile pas à chaque cran", () => {
    expect(wallReach(5.5 * 150, 150)).toBe(wallReach(6 * 150, 150));
  });
});

describe("fonction d'ombre des murs", () => {
  const segments: WallSegment[] = [
    { ax: 0, ay: 0, bx: 100, by: 0, oneSided: false },
    { ax: 100, ay: 0, bx: 100, by: 80, oneSided: true },
  ];

  it("écrit chaque segment : sa droite, sa place dessus, sa longueur et son sens", () => {
    const code = wallFunction("wallsAt0", segments, 300);
    expect(code).toContain("float wallsAt0(vec2 p, vec2 s)");
    expect(code).toContain("wallLight(p, s, vec3(0.0, 1.0, 0.0), vec3(0.0, 100.0, 0.0))");
    expect(code).toContain("wallLight(p, s, vec3(-1.0, 0.0, -100.0), vec3(0.0, 80.0, 1.0))");
  });

  it("ne teste rien loin des murs : au-delà de la portée, la lumière passe", () => {
    expect(wallFunction("wallsAt0", segments, 300)).toContain("if (p.x < -300.0 || p.y < -300.0 || p.x > 400.0 || p.y > 380.0) return 1.0;");
  });

  it("ignore un mur tout près de la lumière, à un quart de case", () => {
    expect(wallHelpers(false, 150)).toContain("(abs(ds) < 37.5 && from > -37.5 && from < run.y + 37.5)");
  });

  it("adoucit le bord de l'ombre, sauf en qualité basse", () => {
    expect(wallHelpers(false, 150)).toContain("(1.0 - smoothstep(0.0, 1.5 + behind * 0.06, over))");
    expect(wallHelpers(true, 150)).not.toContain("smoothstep");
    expect(wallHelpers(true, 150)).toContain("return open || over > 0.0 ? 1.0 : 0.0;");
  });
});

describe("dernier calcul gardé", () => {
  it("ne refait le calcul que quand un argument change", () => {
    const build = vi.fn((segments: WallSegment[], reach: number) => `${segments.length}@${reach}`);
    const remembered = rememberLast(build);
    const segments: WallSegment[] = [];
    remembered(segments, 1);
    remembered(segments, 1);
    expect(build).toHaveBeenCalledTimes(1);
    remembered(segments, 2);
    remembered([], 2);
    expect(build).toHaveBeenCalledTimes(3);
  });

  it("compare ce que keyOf en retient", () => {
    const build = vi.fn((sources: { x: number }[]) => sources.length);
    const remembered = rememberLast(build, (sources) => [sources.map((source) => source.x).join()]);
    remembered([{ x: 1 }]);
    remembered([{ x: 1 }]);
    expect(build).toHaveBeenCalledTimes(1);
  });
});

describe("murs en réglages", () => {
  it("garde ses places tant qu'elles suffisent sans dépasser une fois et demie le besoin", () => {
    expect(slotsFor(10)).toBe(14);
    expect(slotsFor(11, 14)).toBe(14);
    expect(slotsFor(10, 14)).toBe(14);
    expect(slotsFor(15, 14)).toBe(20);
    expect(slotsFor(9, 14)).toBe(12);
    expect(slotsFor(1)).toBe(2);
  });

  it("déclare chaque segment en deux vec3, et un cadre", () => {
    const code = wallSlotCode("wallsAt0", 0, 2);
    expect(code).toContain("uniform vec2 wl0lo;");
    expect(code).toContain("uniform vec3 wl0_1b;");
    expect(code).not.toContain("wl0_2a");
    expect(code.match(/v = min\(v, wallLight/g)).toHaveLength(2);
  });

  it("range les segments et leur sens, et laisse nulles les places en trop", () => {
    const segments: WallSegment[] = [{ ax: 100, ay: 0, bx: 100, by: 80, oneSided: true }];
    const uniforms = Object.fromEntries(wallSlotUniforms(0, segments, 2, 50).map(({ name, value }) => [name, value]));
    expect(uniforms).toEqual({
      wl0lo: { x: 50, y: -50 },
      wl0hi: { x: 150, y: 130 },
      wl0_0a: { x: -1, y: 0, z: -100 },
      wl0_0b: { x: 0, y: 80, z: 1 },
      wl0_1a: { x: 0, y: 0, z: 0 },
      wl0_1b: { x: 0, y: 0, z: 0 },
    });
  });

  it("compte ses places d'après les réglages que le GPU accepte", () => {
    expect(uniformWallsFor(224)).toBe(UNIFORM_WALLS);
    expect(uniformWallsFor(null)).toBe(UNIFORM_WALLS);
    expect(uniformWallsFor(1024)).toBe(400);
    // Deux vecteurs par place : le tout tient toujours, réserve minimale comprise.
    expect(UNIFORM_WALLS * 2).toBeLessThan(224 - 32);
  });
});
