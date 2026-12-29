import { describe, expect, it } from "vitest";
import { ANCHOR_HALF, wantedPost } from "../src/render/post";
import { shaderCost } from "../src/render/shader-cost";
import { liveCode, liveSlots, liveUniforms, liveWalls } from "../src/render/wall-live";
import { newLamp } from "../src/state";
import type { WallSegment } from "../src/walls";

const wall = (x: number, y: number): WallSegment => ({ ax: x, ay: y, bx: x + 40, by: y, oneSided: false });
const looks = [{ zone: "scene", weight: 1, light: { tint: { x: 1, y: 1, z: 1 }, bright: 0.5, sat: 1, contr: 1 }, filters: {} }];
const lamp = (item: string, x: number) => ({ ...newLamp(item, "torch", item), x, y: 0, radius: 8 });
const post = (item: string, count = 30, sectors = true) =>
  wantedPost({ weather: [], looks }, [], "high", 150, [lamp("a", 0), lamp("b", 500)], [], null, { item, x: 0, y: 0, pose: "", screen: { x: 100, y: 100 } }, { walls: Array.from({ length: count }, (_, i) => wall(i * 60, 200)), sectors })[0];
const setting = (effect: ReturnType<typeof post>, name: string) => effect.uniforms.find((uniform) => uniform.name === name)?.value;

describe("ombre en direct de la lumière glissée", () => {
  it("retient les murs les plus proches, et dit jusqu'où il n'en manque aucun", () => {
    const { near, cover } = liveWalls([wall(900, 0), wall(100, 0), wall(400, 0)], { x: 0, y: 0 }, 2);
    expect(near.map((one) => one.ax)).toEqual([100, 400]);
    expect(cover).toBe(900);
    expect(liveWalls([wall(100, 0)], { x: 0, y: 0 }, 2).cover).toBeGreaterThan(1e5);
  });

  it("garde ses places quand une porte s'ouvre", () => {
    expect([1, 24, 25, 60, 500].map((count) => liveSlots(count))).toEqual([24, 24, 48, 96, 96]);
    expect(liveSlots(30, 96)).toBe(96);
    expect(liveSlots(10, 96)).toBe(24);
  });

  it("déclare exactement ses réglages", () => {
    const declared = [...liveCode(24, false, 150).matchAll(/uniform \w+ (\w+);/g)].map((match) => match[1]);
    expect(liveUniforms([wall(0, 0)], 24, { x: 0, y: 0 }, { x: 0, y: 0 }, 1, 1).map((uniform) => uniform.name)).toEqual(declared);
  });

  it("n'a que des places vides de longueur nulle, que le shader écarte", () => {
    const lengths = liveUniforms([wall(0, 0)], 24, { x: 0, y: 0 }, { x: 0, y: 0 }, 1, 1).filter((uniform) => uniform.name.endsWith("len")).map((uniform) => uniform.value);
    expect(lengths[0]).toEqual({ x: 40, y: 0, z: 0 });
    expect(lengths.slice(1).every((value) => JSON.stringify(value) === JSON.stringify({ x: 0, y: 0, z: 0 }))).toBe(true);
    for (const hard of [true, false]) expect(liveCode(24, hard, 150)).toContain("shut = cut * step(vec3(0.5), len) *");
  });

  it("suit la lumière de l'objet suivi, sans recompiler quand il change", () => {
    const [a, b] = [post("a"), post("b")];
    expect(a.sksl).toBe(b.sksl);
    expect(setting(a, "liveFrom")).toEqual({ x: 0, y: 0 });
    expect(setting(b, "liveFrom")).toEqual({ x: 500, y: 0 });
    expect(setting(b, "liveLamp")).toEqual({ x: ANCHOR_HALF + 500, y: ANCHOR_HALF });
    // Écrit une seule fois, même pour plusieurs lumières.
    expect(a.sksl.match(/wallsLive\(coord/g)).toHaveLength(1);
    expect(shaderCost(post("a", 1000).sksl).total).toBeLessThan(3500);
  });

  it("n'existe pas hors de Direct3D", () => {
    expect(post("a", 30, false).sksl).not.toContain("liveOn");
  });
});
