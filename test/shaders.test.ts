import { describe, expect, it } from "vitest";
import { maskFunction, maskSksl, maskTree, type MaskNode, type Stroke } from "../src/render/mask";
import { maskOverlaySksl, postSksl, weatherSksl } from "../src/render/shaders";
import { FILTER_KINDS, LEAF_SHAPES, WEATHER_KINDS } from "../src/state";
import { arrowsSksl, fluidSksl } from "../src/render/fluid";
import { FLUID_KINDS, newFluid, type AreaShape, type FluidKind } from "../src/fluids";

const flow = (kind: FluidKind) => ({
  ...newFluid(kind, "", kind),
  strokes: [{ r: 60, p: [0, 0, 300, 50, 600, 0] }, { r: 30, p: [300, 50, 400, 200] }],
  rocks: [{ x: 300, y: 40, r: 25 }, { x: 420, y: 60, r: 50, p: [380, 30, 460, 40, 440, 100, 390, 90] }],
  masks: [{ x: 250, y: 30, r: 120, p: [200, -80, 300, -80, 300, 140, 200, 140] }],
  hideStrokes: [{ r: 20, p: [100, 0, 200, 40] }, { r: 8, p: [150, 20], e: 1 as const }],
});

/** Uniforms fournis par Owlbear, avec leur type : les redéclarer autrement casse le shader. */
const SHAPES: AreaShape[] = [
  { t: "r", x: 0, y: 0, w: 300, h: 200 },
  { t: "c", x: 100, y: 100, r: 30, e: 1 },
  { t: "g", p: [300, 0, 500, 0, 400, 200] },
];

const BUILT_IN: Record<string, string> = {
  size: "vec2",
  position: "vec2",
  scale: "vec2",
  rotation: "float",
  model: "mat3",
  view: "mat3",
  modelView: "mat3",
  time: "float",
};

const zone: Stroke[] = [
  { k: "circle", x: 0, y: 0, r: 50 },
  { k: "rect", x: 100, y: 0, w: 80, h: 40 },
  { k: "line", x1: 0, y1: 0, x2: 200, y2: 100, r: 20 },
  { k: "circle", x: 0, y: 0, r: 10, erase: true },
];

/** Suite pseudo-aléatoire reproductible. */
function seeded(seed: number) {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

/** Zone de 300 formes éparpillées sur 4 000 × 3 000, dont quelques coups de gomme. */
function scatteredZone(): Stroke[] {
  const random = seeded(7);
  return Array.from({ length: 300 }, (_, i): Stroke => {
    const x = random() * 4000;
    const y = random() * 3000;
    const erase = i % 10 === 9;
    if (i % 3 === 0) return { k: "circle", x, y, r: 20 + random() * 60, erase };
    if (i % 3 === 1) return { k: "line", x1: x, y1: y, x2: x + random() * 200 - 100, y2: y + random() * 200 - 100, r: 30, erase };
    return { k: "rect", x, y, w: 40 + random() * 120, h: 40 + random() * 120, erase };
  });
}

describe("shaders", () => {
  const shaders: Record<string, string> = {
    ...Object.fromEntries(WEATHER_KINDS.filter((kind) => kind !== "heat").map((kind) => [kind, weatherSksl(kind, maskFunction("mask", zone, 70))])),
    ...Object.fromEntries(WEATHER_KINDS.filter((kind) => kind !== "heat").map((kind) => [`${kind} basse qualité`, weatherSksl(kind, maskFunction("mask", zone, 70), { low: true })])),
    grade: postSksl(
      [{ name: "zm0", code: maskFunction("zm0", zone, 70) }],
      [{ prefix: "h0_", mask: "zm0Here" }],
      [
        { prefix: "l0_", mask: "l0_weight", time: true, filters: [...FILTER_KINDS] },
        { prefix: "l1_", mask: "l1_weight * zm0Here", time: false, filters: ["blur", "sepia"] },
      ],
    ),
    "lumières animées et de jour": postSksl(
      [],
      [],
      [{ prefix: "l0_", mask: "l0_weight", time: true, filters: [] }],
      [
        { animation: "flicker", day: false, shape: "circle" },
        { animation: "pulse", day: true, shape: "cone" },
        { animation: "breathe", day: false, shape: "cone" },
        { animation: "flicker", day: false, shape: "circle", outline: "box" },
        { animation: "flicker", day: false, shape: "circle", outline: "ellipse" },
        { animation: "pulse", day: true, shape: "circle", outline: "triangle" },
        { animation: "flicker", day: false, shape: "circle", outline: "hexagon" },
      ],
    ),
    overlay: maskOverlaySksl(maskFunction("mask", zone, 70)),
    "pluie, zone de 300 formes": weatherSksl("rain", maskFunction("mask", scatteredZone(), 70)),
    ...Object.fromEntries(FLUID_KINDS.map((kind) => [`fluide ${kind}`, fluidSksl(flow(kind), 150)!])),
    arrows: arrowsSksl(FLUID_KINDS.map(flow), "lava")!,
    ...Object.fromEntries(WEATHER_KINDS.filter((kind) => kind !== "heat").map((kind) => [`${kind} cartoon`, weatherSksl(kind, maskFunction("mask", zone, 70), { cartoon: true })])),
    ...Object.fromEntries(LEAF_SHAPES.flatMap((shape) => [
      [`feuilles ${shape}`, weatherSksl("leaves", maskFunction("mask", zone, 70), { shape })],
      [`feuilles ${shape} cartoon`, weatherSksl("leaves", maskFunction("mask", zone, 70), { cartoon: true, shape })],
    ])),
    ...Object.fromEntries(FLUID_KINDS.map((kind) => [`fluide ${kind} cartoon`, fluidSksl(flow(kind), 150, [], true)!])),
    ...Object.fromEntries(
      (["pool", "smoke"] as const).map((kind) => [`${kind} à formes`, fluidSksl({ ...flow(kind), shapes: SHAPES }, 150)!]),
    ),
    "cascade sur un bassin à formes": fluidSksl(flow("waterfall"), 150, [{ ...flow("pool"), shapes: SHAPES }])!,
    "contours des formes": arrowsSksl([{ ...flow("pool"), shapes: SHAPES }], "pool")!,
  };

  it.each(Object.entries(shaders))("%s ne redéclare aucun uniform d'Owlbear sous un autre type", (_, sksl) => {
    for (const [, type, name] of sksl.matchAll(/uniform\s+(\w+)\s+(\w+)\s*;/g)) {
      if (name in BUILT_IN) expect(`${name}: ${type}`).toBe(`${name}: ${BUILT_IN[name]}`);
    }
  });

  /**
   * Mots réservés de GLSL ES. La version de Skia d'Owlbear les transmet tels quels à la carte
   * graphique, qui refuse alors le shader (« patch » a cassé toute la météo une fois).
   */
  const RESERVED = new Set(
    ("attribute varying coherent volatile restrict readonly writeonly resource atomic_uint noperspective patch sample " +
      "subroutine common partition active asm class union enum typedef template this goto inline noinline public static " +
      "extern external interface long short double fixed unsigned superp input output filter image sizeof cast namespace " +
      "using centroid flat smooth layout precise buffer shared invariant lowp mediump highp precision texture sampler in out inout uniform const").split(" "),
  );

  it.each(Object.entries(shaders))("%s n'utilise aucun mot réservé de GLSL comme nom", (_, sksl) => {
    const names = [...sksl.matchAll(/\b(?:float|int|bool|vec[234]|half[234]?|mat[234])\s+([A-Za-z_]\w*)/g)].map((match) => match[1]);
    expect(names.filter((name) => RESERVED.has(name))).toEqual([]);
  });

  // Une chaîne à guillemets simples ou doubles garde « ${…} » tel quel : l'effet est refusé, et
  // un après-rendu refusé rend toute la carte noire (lumières de jour de la 1.3.3).
  it.each(Object.entries(shaders))("%s n'a aucun morceau de modèle non remplacé", (_, sksl) => {
    expect(sksl).not.toMatch(/\$|\bundefined\b|\bNaN\b|\[object/);
  });

  it("appelle les fonctions de lumière avec le point et les masques de leurs zones", () => {
    const zoneMasks = [{ name: "zm0", code: maskFunction("zm0", zone, 70) }];
    const look = [{ prefix: "l0_", mask: "l0_weight", time: true, filters: [] }];
    const lamp = { animation: "flicker" as const, shape: "circle" as const, mask: "zm0" };
    for (const days of [[true], [true, false], [false]])
      for (const looks of [look, []])
        for (const anchored of [false, true]) {
          const sksl = postSksl(zoneMasks, [], looks, days.map((day) => ({ ...lamp, day })), "", "", false, anchored, "", true);
          expect(sksl).not.toContain("$");
          if (days.includes(true)) expect(sksl).toContain("vec4 daySum = dayLightAt(coord, zm0Here);");
          if (days.includes(false) && looks.length) expect(sksl).toContain("nightLightAt(coord, zm0Here)");
        }
  });

  it("lit la scène en coordonnées écran", () => {
    expect(shaders.grade).toContain("vec2 screen = (vec3(at, 1.0) * view).xy;");
    expect(shaders.grade).toContain("scene.eval(screen)");
  });

  it("écrit les formes du masque dans le shader, gomme comprise", () => {
    const mask = maskSksl(zone, 70);
    expect(mask).toContain("d = min(d, length(p - vec2(0.0, 0.0)) - 50.0);");
    expect(mask).toContain("m = max(m, mask_cover(d, 70.0));");
    expect(mask).toContain("d = min(d, length(p - vec2(0.0, 0.0)) - 10.0);\n    m = min(m, 1.0 - mask_cover(d, 70.0));");
    expect(maskSksl(null, 70)).toContain("float mask(vec2 p) { return 1.0; }");
  });
});

describe("code allégé des météos", () => {
  const sksl = (look: Parameters<typeof weatherSksl>[2]) => weatherSksl("snow", maskFunction("mask", null, 0), look);
  const noiseCount = (code: string) => code.split("main(")[1]!.match(/vnoise\(/g)?.length ?? 0;

  it("retire la turbulence et les nappes réglées à zéro", () => {
    expect(sksl({ turbulent: false })).not.toContain("vec2 warp");
    expect(sksl({ patchy: false })).not.toContain("clump");
    expect(sksl({})).toContain("vec2 warp");
    expect(sksl({})).toContain("clump");
  });

  it("remplace les bruits de la turbulence par des ondes en basse qualité", () => {
    expect(noiseCount(sksl({ low: true }))).toBe(noiseCount(sksl({})) - 2);
  });

  it("ne déforme jamais le champ des étoiles : leur turbulence les fait scintiller", () => {
    expect(weatherSksl("stars", maskFunction("mask", null, 0))).not.toContain("vec2 warp");
    expect(weatherSksl("bubbles", maskFunction("mask", null, 0))).toContain("vec2 warp");
  });

  it("superpose moins de bruits dans le sable en basse qualité", () => {
    const sand = (low: boolean) => weatherSksl("sand", maskFunction("mask", null, 0), { low, turbulent: false });
    expect(noiseCount(sand(true))).toBeLessThan(noiseCount(sand(false)));
  });
});

describe("fond des étoiles et des bulles", () => {
  const cartoon = (kind: "stars" | "bubbles" | "rain") => weatherSksl(kind, maskFunction("mask", null, 0), { cartoon: true });

  it("passe sous elles après le style cartoon : le vide et les reflets ne deviennent ni aplat ni encre", () => {
    for (const kind of ["stars", "bubbles"] as const) {
      const sksl = cartoon(kind);
      expect(sksl.indexOf("float under = "), kind).toBeGreaterThan(sksl.indexOf("vec4 styled = toon("));
    }
    expect(cartoon("rain")).not.toContain("float under = ");
  });
});

describe("simplification d'un coup de pinceau", () => {
  it("garde les virages et retire les points presque alignés", async () => {
    const { simplifyStroke } = await import("../src/render/mask");
    const wobbly = Array.from({ length: 100 }, (_, index) => ({ x: index * 5, y: Math.sin(index / 3) * 0.5 }));
    expect(simplifyStroke(wobbly, 2)).toEqual([wobbly[0], wobbly[99]]);
    const corner = [...Array.from({ length: 50 }, (_, i) => ({ x: i * 4, y: 0 })), ...Array.from({ length: 50 }, (_, i) => ({ x: 196, y: (i + 1) * 4 }))];
    expect(simplifyStroke(corner, 2)).toEqual([corner[0], corner[49], corner[99]]);
  });
});

describe("filtre flou", () => {
  it("ne relit la scène autour du point que s'il est activé", () => {
    const look = (filters: ("blur" | "sepia")[]) => [{ prefix: "l0_", mask: "1.0", time: false, filters }];
    expect(postSksl([], [], look(["sepia"]))).not.toContain("f_blur");
    expect(postSksl([], [], look(["blur", "sepia"]))).toContain("sum += scene.eval");
    expect(postSksl([], [], look(["sepia"]))).toContain("0.0, 1.0), l0_f_sepia);");
  });
});

const torch = { animation: "flicker" as const, day: false, shape: "circle" as const };

describe("après-rendu attaché à un porteur de lumière", () => {
  const look = [{ prefix: "l0_", mask: "1.0", time: true, filters: ["vignette" as const] }];
  it("reste un effet d'écran sans porteur", () => {
    const sksl = postSksl([], [], look, [torch, torch]);
    expect(sksl).toContain("half4 main(float2 coord)");
    expect(sksl).not.toContain("uniform vec2 position;");
    expect(sksl).toContain("vec2 d = p - lamp1.xy;");
  });
  it("place la carte et les lumières portées par rapport à la position de l'effet", () => {
    const sksl = postSksl([], [], look, [torch, torch], "", "", false, true);
    expect(sksl).toContain("half4 main(float2 local)");
    expect(sksl).toContain("vec2 coord = (vec3(local, 1.0) * model).xy;");
    expect(sksl).toContain("vec2 viewSize = screenSize;");
    // Portée ou non par l'objet suivi : un réglage, le même code pour toutes.
    expect(sksl).toContain("uniform float lampLive1;");
    expect(sksl).toContain("vec2 d = p - mix(lamp0.xy, (vec3(lamp0.xy, 1.0) * model).xy, lampLive0);");
    expect(sksl).toContain("vec2 d = p - mix(lamp1.xy, (vec3(lamp1.xy, 1.0) * model).xy, lampLive1);");
  });
});

describe("arbre du masque", () => {
  type Box = [number, number, number, number];
  const leafAt = (node: MaskNode, x: number, y: number): number[] => ("shapes" in node ? node.shapes : leafAt((node.axis ? y : x) < node.at ? node.low : node.high, x, y));
  const random = seeded(11);
  const boxes = Array.from({ length: 300 }, (): Box => {
    const x = random() * 4000;
    const y = random() * 3000;
    return [x, y, x + 20 + random() * 200, y + 20 + random() * 200];
  });
  const region: Box = [-100, -100, 4300, 3300];
  const tree = maskTree(boxes, region);

  it("garde, dans l'ordre du dessin, toutes les formes qui touchent le pixel", () => {
    for (let i = 0; i < 2000; i++) {
      const x = region[0] + random() * (region[2] - region[0]);
      const y = region[1] + random() * (region[3] - region[1]);
      const leaf = leafAt(tree, x, y);
      const touching = boxes.flatMap((box, index) => (x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3] ? [index] : []));
      expect(leaf.filter((index) => touching.includes(index))).toEqual(touching);
      expect([...leaf].sort((a, b) => a - b)).toEqual(leaf);
    }
  });

  it("ne laisse que quelques formes à évaluer par pixel", () => {
    const sizes = Array.from({ length: 2000 }, () => leafAt(tree, random() * 4000, random() * 3000).length);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(20);
  });

  it("borne le code quand une grande forme couvre toute la zone", () => {
    const zoneWithBackground: Stroke[] = [{ k: "rect", x: 0, y: 0, w: 4000, h: 3000 }, ...scatteredZone()];
    const sksl = maskFunction("mask", zoneWithBackground, 70);
    const written = sksl.match(/length\(p - |box\(p, |seg2\(p, |capsule\(p, /g)!.length;
    expect(written).toBeLessThanOrEqual(zoneWithBackground.length * 2 + 16);
  });

  it("écrit une petite zone sans coupe, et une grande avec", () => {
    const split = /if \(p\.[xy] < -?[\d.]+\) \{/;
    expect(maskFunction("mask", zone, 70)).not.toMatch(split);
    expect(maskFunction("mask", scatteredZone(), 70)).toMatch(split);
  });

  it("donne à chaque forme son propre fondu, et celui du masque aux autres", () => {
    const mask = maskFunction("mask", [{ k: "circle", x: 0, y: 0, r: 50, feather: 0 }, { k: "circle", x: 200, y: 0, r: 50, feather: 140 }, { k: "circle", x: 400, y: 0, r: 50 }], 70);
    // Un bord net garde une demi-unité de fondu, contre le crénelage.
    expect(mask).toContain("d = min(d, length(p - vec2(0.0, 0.0)) - 50.0);\n    m = max(m, mask_cover(d, 0.5));");
    expect(mask).toContain("d = min(d, length(p - vec2(200.0, 0.0)) - 50.0);\n    m = max(m, mask_cover(d, 140.0));");
    expect(mask).toContain("d = min(d, length(p - vec2(400.0, 0.0)) - 50.0);\n    m = max(m, mask_cover(d, 70.0));");
    // La zone s'étend jusqu'au fondu le plus large.
    expect(mask).toContain("if (p.x < -50.5 || p.y < -190.0 || p.x > 520.0 || p.y > 190.0) return 0.0;");
  });

  it("réunit les formes de même fondu qui se suivent, sans enjamber une gomme", () => {
    const line = (x: number, erase = false): Stroke => ({ k: "line", x1: x, y1: 0, x2: x + 100, y2: 0, r: 20, ...(erase ? { erase } : {}) });
    const mask = maskFunction("mask", [line(0), line(100), line(50, true), line(200)], 10);
    expect(mask.match(/m = max/g)).toHaveLength(2);
    expect(mask.match(/m = min/g)).toHaveLength(1);
    expect(mask).toContain("q = seg2(p, vec2(0.0, 0.0), vec2(100.0, 0.0), vec2(0.010000000, 0.000000000));\n    q = min(q, seg2(p, vec2(100.0, 0.0),");
  });

  it("n'imbrique pas les formes : Skia refuse une expression trop profonde, et la scène devient noire", () => {
    const pile = Array.from({ length: 300 }, (_, i): Stroke => ({ k: "line", x1: i, y1: 0, x2: i + 500, y2: 400, r: 20 }));
    const deepest = Math.max(...maskFunction("mask", pile, 10).split("\n").map((text) => {
      let depth = 0;
      return Math.max(...[...text].map((char) => (depth += char === "(" ? 1 : char === ")" ? -1 : 0)));
    }));
    expect(deepest).toBeLessThan(10);
  });

  it("omet une gomme qui précède toute peinture", () => {
    expect(maskFunction("mask", [{ k: "circle", x: 0, y: 0, r: 5, erase: true }, { k: "circle", x: 0, y: 0, r: 50 }], 70)).not.toContain("m = min");
  });
});
