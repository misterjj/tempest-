import { compact, jsonBytes } from "../src/compact";
import { describe, expect, it } from "vitest";
import { DEFAULT_LIMITS, HARD_LIMITS, LIMIT_RANGES, limitsIn, parseLimit, raisedLimits, settingsWith } from "../src/limits";
import {
  TooManyZonesError,
  ZoneFullError,
  addShape,
  addZone,
  emptyZones,
  brushShape,
  coarsenessFor,
  maskBudget,
  newZone,
  parseZones,
  restoreShapes,
  withStrokeFeather,
  zoneCost,
  zoneStrokes,
  type Zone,
  zoneBounds,
} from "../src/zones";

describe("zones peintes", () => {
  it("simplifie et arrondit un coup de pinceau", () => {
    const points = Array.from({ length: 80 }, (_, i) => ({ x: i * 3.3, y: 100 + Math.sin(i / 4) * 0.4 }));
    const shape = brushShape(points, 35.4);
    expect(shape).toEqual({ t: "b", r: 35, p: [0, 100, 261, 100] });
    expect(brushShape(points, 20, true)).toMatchObject({ e: 1 });
  });

  it("transforme les formes en segments pour le shader, gomme comprise", () => {
    const zone: Zone = {
      ...newZone("Grotte", [], "z1"),
      featherMode: "shape",
      shapes: [
        { t: "b", r: 10, p: [0, 0, 50, 0, 50, 50] },
        { t: "b", r: 10, p: [200, 200] },
        { t: "r", x: 0, y: 0, w: 20, h: 30, f: 0 },
        { t: "c", x: 5, y: 5, r: 8, e: 1, f: 1.5 },
      ],
    };
    expect(zoneCost(zone)).toBe(5);
    expect(zoneStrokes(zone, 70)).toEqual([
      { k: "line", x1: 0, y1: 0, x2: 50, y2: 0, r: 10 },
      { k: "line", x1: 50, y1: 0, x2: 50, y2: 50, r: 10 },
      { k: "circle", x: 200, y: 200, r: 10 },
      { k: "rect", x: 0, y: 0, w: 20, h: 30, feather: 0 },
      { k: "circle", x: 5, y: 5, r: 8, erase: true, feather: 105 },
    ]);
  });

  it("refuse une forme ou une zone au-delà des limites de la salle", () => {
    const limits = { ...DEFAULT_LIMITS, shapes: 20, zones: 1 };
    const zone = newZone("Pleine", [], "z1");
    zone.shapes.push({ t: "b", r: 5, p: Array.from({ length: 21 * 2 }, (_, i) => i) });
    expect(zoneCost(zone)).toBe(20);
    expect(() => addShape(zone, { t: "c", x: 0, y: 0, r: 5 }, limits)).toThrow(ZoneFullError);
    const data = emptyZones();
    addZone(data, zone, limits);
    expect(() => addZone(data, newZone("Autre", data.zones, "z2"), limits)).toThrow(TooManyZonesError);
  });

  it("donne une couleur différente à chaque nouvelle zone", () => {
    const first = newZone("A", [], "a");
    const second = newZone("B", [first], "b");
    expect(second.color).not.toBe(first.color);
  });

  it("lit prudemment ce qui est stocké", () => {
    const data = parseZones({
      v: 1,
      zones: [
        {
          id: "z1",
          name: "Grotte",
          feather: 12,
          color: "#ABCDEF",
          shapes: [{ t: "c", x: 1, y: 2, r: 3 }, { t: "?" }, { t: "b", r: 4, p: [1, 2, 3] }, { t: "c", x: 1, y: 2, r: 3, f: 12 }, { t: "c", x: 1, y: 2, r: 3, f: "net" }],
        },
        { id: "z1", name: "doublon" },
        { id: "scene", name: "réservé" },
        ...Array.from({ length: HARD_LIMITS.zones + 2 }, (_, i) => ({ id: `x${i}`, name: "x", shapes: [] })),
      ],
    });
    expect(data.zones[0]).toEqual({
      id: "z1",
      name: "Grotte",
      featherMode: "zone",
      feather: 5,
      color: "#abcdef",
      shapes: [{ t: "c", x: 1, y: 2, r: 3 }, { t: "c", x: 1, y: 2, r: 3, f: 5 }, { t: "c", x: 1, y: 2, r: 3 }],
    });
    // Seule la plus haute limite réglable coupe : rien n'est perdu si le MJ baisse la sienne.
    expect(data.zones).toHaveLength(HARD_LIMITS.zones);
    expect(parseZones({ v: 2, zones: [] }).zones).toEqual([]);
  });

  it("se relit à l'identique une fois compacté, avec les limites par défaut au maximum", () => {
    const zones = Array.from({ length: DEFAULT_LIMITS.zones }, (_, z) => {
      const zone = newZone(`Zone ${z}`, [], crypto.randomUUID());
      // Pinceaux de 11 points (10 segments), coordonnées de grande carte.
      for (let s = 0; s < DEFAULT_LIMITS.shapes / 10; s++) {
        zone.shapes.push({ t: "b", r: 70, p: Array.from({ length: 22 }, (_, i) => 12000 + s * 100 + i * 37), f: 1.25 });
      }
      return zone;
    });
    const data = { v: 1 as const, zones };
    const small = compact(data, parseZones);
    console.info(`zones par défaut, pleines : ${jsonBytes(data)} → ${jsonBytes(small)} octets`);
    expect(parseZones(small)).toEqual(parseZones(data));
  });
});

describe("fondu de toute la zone ou par trait", () => {
  const circle = (f?: number) => ({ t: "c" as const, x: 0, y: 0, r: 10, ...(f === undefined ? {} : { f }) });
  const zone = (featherMode: "zone" | "shape"): Zone => ({ ...newZone("Bords", [], "z1"), featherMode, feather: 2, shapes: [circle(0), circle(3), circle()] });

  it("donne le fondu de la zone à toutes les formes, en gardant celui des traits pour plus tard", () => {
    expect(zoneStrokes(zone("zone"), 70).map((stroke) => stroke.feather)).toEqual([undefined, undefined, undefined]);
  });

  it("par trait : chaque forme a le sien, celles tracées avant prennent celui de la zone", () => {
    expect(zoneStrokes(zone("shape"), 70).map((stroke) => stroke.feather)).toEqual([0, 210, undefined]);
  });

  it("garde le fondu de l'outil sur un trait tracé par trait, et seulement là", () => {
    expect(withStrokeFeather(zone("shape"), circle(), 1.5)).toEqual(circle(1.5));
    expect(withStrokeFeather(zone("zone"), circle(), 1.5)).toEqual(circle());
  });

  it("commence en mode toute la zone, et relit le mode stocké", () => {
    expect(newZone("Neuve", []).featherMode).toBe("zone");
    expect(parseZones({ v: 1, zones: [{ id: "a", featherMode: "shape" }, { id: "b", featherMode: "?" }, { id: "c" }] }).zones.map((candidate) => candidate.featherMode)).toEqual(["shape", "zone", "zone"]);
  });
});

describe("limites de la salle", () => {
  it("prend les valeurs par défaut si rien n'est réglé ou si la valeur est hors bornes", () => {
    expect(limitsIn({})).toEqual(DEFAULT_LIMITS);
    expect(limitsIn({ "com.tempest/settings": { limits: { zones: 3, shapes: 99999, effects: 2.5 } } })).toEqual({ ...DEFAULT_LIMITS, zones: 3 });
  });

  it("ramène une saisie dans les bornes, et ignore une saisie illisible", () => {
    expect(parseLimit("shapes", "5", 300)).toBe(LIMIT_RANGES.shapes[0]);
    expect(parseLimit("shapes", "1e9", 300)).toBe(LIMIT_RANGES.shapes[1]);
    expect(parseLimit("shapes", "abc", 300)).toBe(300);
    expect(parseLimit("zones", " ", 4)).toBe(4);
  });

  it("signale les limites montées au-dessus du défaut, et garde les autres réglages", () => {
    expect(raisedLimits({ ...DEFAULT_LIMITS, shapes: 800 })).toEqual(["shapes"]);
    expect(settingsWith({ "com.tempest/settings": { autre: 1 } }, { limits: DEFAULT_LIMITS })).toEqual({
      "com.tempest/settings": { autre: 1, limits: DEFAULT_LIMITS },
    });
  });
});

describe("annuler et rétablir un geste de zone", () => {
  const shape = { t: "c", x: 0, y: 0, r: 10 } as const;
  const created = newZone("Neuve", [], "z1");
  const withZone = () => ({ ...emptyZones(), zones: [{ ...structuredClone(created), shapes: [shape] }] });

  it("retire la zone créée par le geste annulé", () => {
    const data = withZone();
    expect(restoreShapes(data, created, [], { created: true, removable: true })).toBe(true);
    expect(data.zones).toEqual([]);
  });

  it("garde vide une zone créée que des effets visent déjà", () => {
    const data = withZone();
    restoreShapes(data, created, [], { created: true, removable: false });
    expect(data.zones).toEqual([{ ...created, shapes: [] }]);
  });

  it("recrée au rétablissement la zone retirée par l'annulation", () => {
    const data = emptyZones();
    expect(restoreShapes(data, created, [shape], { created: true })).toBe(true);
    expect(data.zones).toEqual([{ ...created, shapes: [shape] }]);
  });

  it("ignore une zone existante supprimée entre-temps", () => {
    const data = emptyZones();
    expect(restoreShapes(data, created, [shape])).toBe(false);
    expect(data.zones).toEqual([]);
  });
});

describe("cadre d'une zone", () => {
  const zone = (shapes: Zone["shapes"]): Zone => ({ id: "z", name: "z", featherMode: "zone", feather: 0, color: "#fff", shapes });

  it("couvre ce qui est peint, rayon des traits compris, sans les coups de gomme", () => {
    const bounds = zoneBounds(
      zone([
        { t: "r", x: 0, y: 0, w: 100, h: 50 },
        { t: "c", x: 200, y: 0, r: 20 },
        { t: "b", r: 5, p: [0, 300, 10, 310] },
        { t: "c", x: 5000, y: 5000, r: 10, e: 1 },
      ]),
    );
    expect(bounds).toEqual({ min: { x: -5, y: -20 }, max: { x: 220, y: 315 } });
  });

  it("ne donne rien pour une zone vide ou seulement gommée", () => {
    expect(zoneBounds(zone([]))).toBeUndefined();
    expect(zoneBounds(zone([{ t: "c", x: 0, y: 0, r: 10, e: 1 }]))).toBeUndefined();
  });
});

describe("zones trop lourdes pour un shader", () => {
  const wavy = (count: number): Zone => ({
    ...newZone("z", [], "z"),
    shapes: Array.from({ length: count / 100 }, (_, k) => ({ t: "b" as const, r: 50, p: Array.from({ length: 101 }, (_, i) => [i * 40, k * 300 + (i % 2) * 25]).flat() })),
  });

  it("ne simplifie rien tant qu'elles tiennent dans le budget", () => {
    expect(coarsenessFor([wavy(300)], maskBudget(false))).toBe(0);
    expect(zoneStrokes(wavy(300), 150)).toHaveLength(300);
  });

  it("simplifie les traits au-delà, toutes zones comprises : une scène trop lourde deviendrait noire", () => {
    const zones = Array.from({ length: 5 }, () => wavy(300));
    const coarse = coarsenessFor(zones, maskBudget(false));
    expect(coarse).toBeGreaterThan(0);
    expect(zones.flatMap((zone) => zoneStrokes(zone, 150, coarse)).length).toBeLessThanOrEqual(maskBudget(false));
  });
});
