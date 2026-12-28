import { describe, expect, it } from "vitest";
import { EMPTY_FRAME, NEUTRAL_LIGHT, blendFrames, frameOf } from "../src/render/frame";
import { ANCHOR_HALF, boxOf, coneOf, planWalls, wantedPost } from "../src/render/post";
import { SCENE_ZONE, defaultEffect, defaultState, newLamp, parseState } from "../src/state";

const stateWith = (setup: (state: ReturnType<typeof defaultState>) => void) => {
  const state = defaultState();
  setup(state);
  return state;
};

describe("images de rendu", () => {
  it("ne garde que ce qui se voit, et rien en pause", () => {
    const state = stateWith((s) => {
      s.weather.push(defaultEffect("rain", SCENE_ZONE, "a"), { ...defaultEffect("snow", SCENE_ZONE, "b"), enabled: false }, defaultEffect("fog", "gone", "c"));
      s.looks[0].time.enabled = true;
    });
    const frame = frameOf(state, new Set());
    expect(frame.weather.map((effect) => effect.id)).toEqual(["a"]);
    expect(frame.looks).toHaveLength(1);
    expect(frameOf({ ...state, paused: true }, new Set())).toEqual(EMPTY_FRAME);
  });

  it("fait apparaître et disparaître les effets en fondu", () => {
    const from = frameOf(stateWith((s) => s.weather.push({ ...defaultEffect("rain", SCENE_ZONE, "old"), opacity: 0.8 })), new Set());
    const to = frameOf(stateWith((s) => s.weather.push(defaultEffect("snow", SCENE_ZONE, "new"))), new Set());
    const half = blendFrames(from, to, 0.5);
    expect(half.weather.find((effect) => effect.id === "old")!.opacity).toBeCloseTo(0.4);
    expect(half.weather.find((effect) => effect.id === "new")!.opacity).toBeCloseTo(0.5);
    expect(blendFrames(from, to, 1)).toBe(to);
  });

  it("mélange les réglages, sauf ceux qui feraient filer les particules", () => {
    const from = frameOf(stateWith((s) => s.weather.push({ ...defaultEffect("rain", SCENE_ZONE, "a"), intensity: 0.2, speed: 1 })), new Set());
    const to = frameOf(stateWith((s) => s.weather.push({ ...defaultEffect("rain", SCENE_ZONE, "a"), intensity: 0.6, speed: 2 })), new Set());
    const half = blendFrames(from, to, 0.5).weather[0];
    expect(half.intensity).toBeCloseTo(0.4);
    expect(half.speed).toBe(2);
  });

  it("passe d'une heure à l'absence d'heure par la lumière neutre, et les filtres par leur neutre", () => {
    const from = frameOf(stateWith((s) => (s.looks[0].time = { ...s.looks[0].time, enabled: true, hour: 23 })), new Set());
    const to = frameOf(
      stateWith((s) => (s.looks[0].filters = s.looks[0].filters.map((f) => (f.kind === "brightness" ? { ...f, enabled: true, amount: 1 } : f)))),
      new Set(),
    );
    const near = blendFrames(from, to, 0.999).looks[0];
    expect(near.light!.bright).toBeCloseTo(NEUTRAL_LIGHT.bright, 2);
    expect(blendFrames(from, to, 0).looks[0].filters.brightness).toBeCloseTo(0.5);
    expect(blendFrames(from, to, 1).looks[0].light).toBeNull();
  });

  it("retire la scène d'une zone au rythme où la zone prend son ambiance, en un seul effet", () => {
    const zone = { id: "z", name: "", color: "#ff0000", feather: 0, shapes: [{ t: "r", x: 0, y: 0, w: 10, h: 10 }] } as never;
    const looks = [
      { zone: SCENE_ZONE, weight: 1, light: null, filters: { sepia: 0.5 } },
      { zone: "z", weight: 0.25, light: null, filters: { grayscale: 1 } },
    ];
    const heat = frameOf(stateWith((s) => s.weather.push(defaultEffect("heat", "z", "h"))), new Set(["z"])).weather;
    const wanted = wantedPost({ weather: heat, looks }, [zone], "high", 150);
    expect(wanted).toHaveLength(1);
    const [post] = wanted;
    expect(post.sksl).toContain("l0_weight * (1.0 - max(0.0, zm0Here * l1_weight))");
    expect(post.uniforms.find((u) => u.name === "l1_weight")!.value).toBe(0.25);
    expect(post.uniforms.find((u) => u.name === "h0_density")!.value).toBe(0.5);
    expect(wantedPost(EMPTY_FRAME, [zone], "high", 150)).toEqual([]);
  });
});

describe("après-rendu attaché à un porteur", () => {
  it("emporte la taille et la rotation du porteur, pour être recréé quand elles changent", () => {
    const frame = frameOf(stateWith((s) => (s.looks[0].time.enabled = true)), new Set());
    const lamp = { ...newLamp("icone", "torch", "l"), x: 10, y: 20 };
    const anchor = { item: "icone", x: 10, y: 20, pose: "2x2@0", screen: { x: 800, y: 600 } };
    const [post] = wantedPost(frame, [], "high", 150, [lamp], [], null, anchor);
    expect(post.attach).toMatchObject({ to: "icone", pose: "2x2@0" });
  });

  it("place la lumière du porteur suivi par rapport à sa position, que l'effet suit", () => {
    const frame = frameOf(stateWith((s) => (s.looks[0].time.enabled = true)), new Set());
    // Forme : sa position est son coin haut gauche, sa lumière brille en son centre.
    const corner = { item: "forme", x: 100, y: 200, pose: "1x1@0", screen: { x: 800, y: 600 } };
    const [post] = wantedPost(frame, [], "high", 150, [{ ...newLamp("forme", "torch", "l"), x: 160, y: 230 }], [], null, corner);
    expect(post.attach).toMatchObject({ x: 100 - ANCHOR_HALF, y: 200 - ANCHOR_HALF });
    expect(post.uniforms.find((uniform) => uniform.name === "lamp0")!.value).toMatchObject({ x: ANCHOR_HALF + 60, y: ANCHOR_HALF + 30 });
  });

  it("garde le même code quand un autre porteur est suivi : seul lampLive change", () => {
    const frame = frameOf(stateWith((s) => (s.looks[0].time.enabled = true)), new Set());
    const lamps = [
      { ...newLamp("a", "torch", "l"), id: "la", x: 0, y: 0 },
      { ...newLamp("b", "torch", "l"), id: "lb", x: 900, y: 0 },
    ];
    const follow = (item: string, x: number) => wantedPost(frame, [], "high", 150, lamps, [], null, { item, x, y: 0, pose: "1x1@0", screen: { x: 800, y: 600 } })[0];
    const onA = follow("a", 0);
    const onB = follow("b", 900);
    expect(onB.sksl).toBe(onA.sksl);
    const live = (post: typeof onA) => post.uniforms.filter((uniform) => uniform.name.startsWith("lampLive")).map((uniform) => uniform.value);
    expect(live(onA)).toEqual([1, 0]);
    expect(live(onB)).toEqual([0, 1]);
  });

  it("décale la lumière du porteur suivi pendant que l'outil le glisse", () => {
    const frame = frameOf(stateWith((s) => (s.looks[0].time.enabled = true)), new Set());
    const anchor = { item: "icone", x: 10, y: 20, pose: "1x1@0", screen: { x: 800, y: 600 } };
    const lampUniform = (x: number, y: number) => {
      const [post] = wantedPost(frame, [], "high", 150, [{ ...newLamp("icone", "torch", "l"), x, y }], [], null, anchor);
      return post.uniforms.find((uniform) => uniform.name === "lamp0")!.value as { x: number; y: number };
    };
    const still = lampUniform(10, 20);
    const dragged = lampUniform(40, -10);
    expect({ x: dragged.x - still.x, y: dragged.y - still.y }).toEqual({ x: 30, y: -30 });
  });
});

describe("transition dans l'état", () => {
  it("garde la durée et l'identifiant, bornés", () => {
    const state = parseState({ ...defaultState(), transition: 99, smooth: "abc" });
    expect(state.transition).toBe(30);
    expect(state.smooth).toBe("abc");
    expect(parseState({ v: 1 }).transition).toBe(3);
  });
});

describe("cône de lumière", () => {
  it("part du haut du porteur, tourne avec lui puis de son décalage", () => {
    const up = coneOf({ rotation: 0, aim: 0, spread: 60 });
    expect(up.axis.x).toBeCloseTo(0);
    expect(up.axis.y).toBeCloseTo(-1);
    const right = coneOf({ rotation: 45, aim: 45, spread: 60 });
    expect(right.axis.x).toBeCloseTo(1);
    expect(right.axis.y).toBeCloseTo(0);
  });

  it("estompe son bord autour de la demi-ouverture", () => {
    const { sharp, faded } = coneOf({ rotation: 0, aim: 0, spread: 60 });
    expect(sharp).toBeGreaterThan(Math.cos(Math.PI / 6));
    expect(faded).toBeLessThan(Math.cos(Math.PI / 6));
    expect(coneOf({ rotation: 0, aim: 0, spread: 180 }).faded).toBeGreaterThanOrEqual(-1);
  });
});

describe("lumière qui reste dans une zone", () => {
  const room = { id: "piece", name: "", color: "#ff0000", featherMode: "zone", feather: 0, shapes: [{ t: "r", x: 0, y: 0, w: 300, h: 300 }] } as never;
  const night = frameOf(stateWith((s) => (s.looks[0].time.enabled = true)), new Set());
  const torch = (zone: string) => ({ ...newLamp("porteur", "torch", "l"), zone, x: 100, y: 100 });

  it("s'éteint hors de sa zone", () => {
    const [post] = wantedPost(night, [room], "high", 150, [torch("piece")]);
    expect(post.sksl).toContain("float zm0(vec2 p)");
    expect(post.sksl).toContain("a *= zm0Here;");
  });

  it("éclaire partout si sa zone n'existe plus, ou sans zone", () => {
    for (const lamp of [torch("disparue"), torch(SCENE_ZONE)]) {
      const [post] = wantedPost(night, [room], "high", 150, [lamp]);
      expect(post.sksl).not.toContain("zm0");
    }
  });

  it("partage le masque de la zone avec son ambiance", () => {
    const frame = frameOf(
      stateWith((s) => {
        s.looks[0].time.enabled = true;
        s.looks.push({ ...structuredClone(s.looks[0]), zone: "piece" });
      }),
      new Set(["piece"]),
    );
    expect(frame.looks.map((look) => look.zone)).toEqual([SCENE_ZONE, "piece"]);
    const [post] = wantedPost(frame, [room], "high", 150, [torch("piece")]);
    expect(post.sksl).toContain("a *= zm0Here;");
    expect(post.sksl).not.toContain("zm1");
    // Une définition, un seul appel : le masque n'est pas recopié pour chaque lecteur.
    expect(post.sksl.match(/zm0\(/g)).toHaveLength(2);
  });
});

describe("lumière arrêtée par les murs", () => {
  const night = frameOf(stateWith((s) => (s.looks[0].time.enabled = true)), new Set());
  const torch = (walls = true) => ({ ...newLamp("porteur", "torch", "l"), walls, x: 0, y: 0 });
  const wall = (y: number) => ({ ax: -100, ay: y, bx: 100, by: y, oneSided: false });

  it("passe par l'ombre des murs de la scène", () => {
    const [post] = wantedPost(night, [], "high", 150, [torch()], [], null, null, { walls: [wall(100)] });
    expect(post.sksl).toContain("float wallsAt0(vec2 p, vec2 s)");
    expect(post.sksl).toContain("if (a > 0.001) a *= wallsAt0(p, p - d);");
  });

  it("n'écrit rien sans mur, ni pour une lumière qu'ils n'arrêtent pas", () => {
    expect(wantedPost(night, [], "high", 150, [torch()])[0].sksl).not.toContain("wallLight");
    expect(wantedPost(night, [], "high", 150, [torch(false)], [], null, null, { walls: [wall(100)] })[0].sksl).not.toContain("wallLight");
  });

  it("n'arrête que les lumières qui le demandent", () => {
    const lamps = [{ ...torch(), id: "arretee" }, { ...torch(false), id: "libre" }];
    const [post] = wantedPost(night, [], "high", 150, lamps, [], null, null, { walls: [wall(100)] });
    expect(post.sksl.match(/a \*= wallsAt/g)).toHaveLength(1);
  });

  it("a un bord net en qualité basse", () => {
    const [post] = wantedPost(night, [], "low", 150, [torch()], [], null, null, { walls: [wall(100)] });
    expect(post.sksl).toContain("return open || over > 0.0 ? 1.0 : 0.0;");
  });

  it("partage une fonction tant que les paires tiennent, puis donne à chaque lumière ses murs", () => {
    const here = { ...torch(), id: "ici" };
    const there = { ...torch(), id: "la-bas", x: 9000 };
    const walls = [wall(100), { ...wall(100), ax: 8900, bx: 9100 }, wall(5000)];
    const shared = wantedPost(night, [], "high", 150, [here, there], [], null, null, { walls })[0].sksl;
    expect(shared.match(/a \*= wallsAt0/g)).toHaveLength(2);
    expect(shared).not.toContain("wallsAt1");
    const apart = wantedPost(night, [], "high", 150, [here, there], [], null, null, { walls, wallPairs: 3 })[0].sksl;
    expect(apart).toContain("a *= wallsAt0(p, p - d);");
    expect(apart).toContain("a *= wallsAt1(p, p - d);");
    // Listes coupées à la mesure des paires : des places à leur juste taille, en réglages.
    expect(apart).toContain("uniform vec3 wl1_0a;");
    expect(apart).not.toContain("wl0_2a");
    expect(planWalls(walls, [here, there], 150, 3).cut).toBe(false);
    expect(planWalls(walls, [here, there], 150, 1).cut).toBe(true);
  });

  it("écrit les murs dans le code quand ils ne tiennent plus dans les réglages", () => {
    const walls = Array.from({ length: 200 }, (_, i) => wall(100 + i * 10));
    const [post] = wantedPost(night, [], "high", 150, [torch()], [], null, null, { walls });
    expect(post.sksl).not.toContain("wl0_0a");
    expect(post.sksl.match(/v = min\(v, wallLight/g)?.length).toBeGreaterThan(100);
  });

  it("ne recompile ni pour une porte ni pour une lumière déplacée quand les listes sont coupées", () => {
    const walls = Array.from({ length: 60 }, (_, i) => ({ ax: -1500 + i * 50, ay: 300, bx: -1450 + i * 50, by: 300, oneSided: false }));
    const lamps = (dx: number) => [
      { ...torch(), id: "a", x: -900 + dx },
      { ...torch(), id: "b", x: 0 },
      { ...torch(), id: "c", x: 900 },
    ];
    const post = (segments: typeof walls, dx = 0) => wantedPost(night, [], "high", 150, lamps(dx), [], null, null, { walls: segments, wallPairs: 90 })[0].sksl;
    const before = post(walls);
    expect(before).toContain("uniform vec3 wl0_0a;");
    expect(planWalls(walls, lamps(0), 150, 90).cut).toBe(true);
    expect(post(walls.filter((_, i) => i !== 18))).toBe(before);
    expect(post(walls, 300)).toBe(before);
  });

  it("ne recompile pas pour une lumière qui bouge dans sa case", () => {
    const walls = [wall(100), wall(200), wall(300)];
    const at = (x: number) => wantedPost(night, [], "high", 150, [{ ...torch(), x }], [], null, null, { walls, wallPairs: 2 })[0].sksl;
    expect(at(10)).toBe(at(60));
  });

  it("ne recompile pas quand une porte s'ouvre : les murs sont des réglages", () => {
    const closed = [wall(100), wall(200), wall(300)];
    const [before] = wantedPost(night, [], "high", 150, [torch()], [], null, null, { walls: closed });
    const [after] = wantedPost(night, [], "high", 150, [torch()], [], null, null, { walls: closed.slice(0, 2) });
    expect(after.sksl).toBe(before.sksl);
    expect(after.sksl).toContain("uniform vec3 wl0_0a;");
    expect(after.uniforms).not.toEqual(before.uniforms);
    expect(before.parts?.murs).toBe(after.parts?.murs);
  });

  it("écrit les murs dans le code quand ils ne tiennent plus dans les réglages", () => {
    const many = Array.from({ length: 200 }, (_, i) => ({ ax: i * 10, ay: 0, bx: i * 10 + 5, by: 5, oneSided: false }));
    const [post] = wantedPost(night, [], "high", 150, [torch()], [], null, null, { walls: many });
    expect(post.sksl).not.toContain("uniform vec3 wl0_");
    expect(post.sksl.match(/v = min\(v, wallLight/g)).toHaveLength(200);
  });

  it("couvre toute la portée d'une lumière qui part du contour d'une forme", () => {
    const shaped = { ...torch(), radius: 1, carrierShape: { outline: "box" as const, halfWidth: 300, halfHeight: 400 } };
    const [post] = wantedPost(night, [], "high", 150, [shaped], [], null, null, { walls: [wall(0)] });
    // Une case de portée plus la demi-diagonale (500), soit 650, arrondie au palier (150 × 1,5⁴ ≈ 759,4),
    // plus une case : la lumière compte à la case près.
    const lo = post.uniforms.find((uniform) => uniform.name === "wl0lo")!.value as { x: number; y: number };
    expect(lo.x).toBeCloseTo(-1009.4, 1);
    expect(lo.y).toBeCloseTo(-909.4, 1);
  });
});

describe("lumière sous le brouillard d'un joueur", () => {
  const night = frameOf(stateWith((s) => (s.looks[0].time.enabled = true)), new Set());
  const torch = (day = false) => ({ ...newLamp("porteur", "torch", "l"), day, x: 0, y: 0 });

  it("ne paraît pas là où la scène montre le brouillard", () => {
    const [post] = wantedPost(night, [], "high", 150, [torch()], [], null, null, { fogColor: "#222222" });
    expect(post.sksl).toContain("uniform vec3 fogColor;");
    expect(post.sksl).toContain("light.a *= clear;");
    expect(post.uniforms).toContainEqual({ name: "fogColor", value: { x: 0x22 / 255, y: 0x22 / 255, z: 0x22 / 255 } });
  });

  it("n'éclaircit pas non plus le brouillard de jour", () => {
    const [post] = wantedPost(EMPTY_FRAME, [], "high", 150, [torch(true)], [], null, null, { fogColor: "#222222" });
    expect(post.sksl).toContain("dayLight.a *= clear;");
  });

  it("ne change rien chez le MJ, ni sans brouillard", () => {
    const [post] = wantedPost(night, [], "high", 150, [torch()], [], null, null, { fogColor: null });
    expect(post.sksl).not.toContain("fogColor");
    expect(post.uniforms.map((uniform) => uniform.name)).not.toContain("fogColor");
  });

  it("garde le brouillard intact sous l'ambiance, même sans lumière", () => {
    const [post] = wantedPost(night, [], "high", 150, [], [], null, null, { fogColor: "#222222" });
    expect(post.sksl).toContain("c = mix(base, c, half(clear));");
    expect(post.sksl).not.toContain("light.a *= clear");
  });
});

describe("lumière portée par une forme dessinée", () => {
  it("part du contour de la forme, un pion garde son centre", () => {
    const frame = frameOf(stateWith((s) => (s.looks[0].time.enabled = true)), new Set());
    const torch = { ...newLamp("porteur", "torch", "l"), x: 0, y: 0 };
    const [onShape] = wantedPost(frame, [], "high", 150, [{ ...torch, carrierShape: { outline: "triangle", halfWidth: 40, halfHeight: 30 } }]);
    expect(onShape.uniforms.find((uniform) => uniform.name === "lampBoxU0")!.value).toMatchObject({ z: 40 });
    expect(onShape.sksl).toContain("vec2 folded");
    const [onToken] = wantedPost(frame, [], "high", 150, [torch]);
    expect(onToken.uniforms.some((uniform) => uniform.name === "lampBoxU0")).toBe(false);
  });

  it("tourne le cadre avec son porteur et garde ses demi-côtés", () => {
    const box = boxOf(90, { outline: "box", halfWidth: 30, halfHeight: 10 });
    expect(box.u.x).toBeCloseTo(0);
    expect(box.u.y).toBeCloseTo(1);
    expect(box.v.x).toBeCloseTo(-1);
    expect(box.v.y).toBeCloseTo(0);
    expect([box.u.z, box.v.z]).toEqual([30, 10]);
  });
});
