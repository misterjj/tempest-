import { describe, expect, it } from "vitest";
import { EMPTY_FRAME, NEUTRAL_LIGHT, blendFrames, frameOf } from "../src/render/frame";
import { ANCHOR_HALF, boxOf, coneOf, wantedPost } from "../src/render/post";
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
    expect(post.sksl).toContain("l0_weight * (1.0 - max(0.0, zm0(p) * l1_weight))");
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
    expect(post.sksl).toContain("a *= zm0(p);");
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
    expect(post.sksl).toContain("a *= zm0(p);");
    expect(post.sksl).not.toContain("zm1");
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
