import { describe, expect, it } from "vitest";
import { shaderCost } from "../src/render/shader-cost";
import { wantedPost } from "../src/render/post";
import { newLamp } from "../src/state";
import type { Zone } from "../src/zones";

describe("taille d'un shader déplié", () => {
  it("compte une fonction à chaque appel, et une boucle à chaque tour", () => {
    const code = (main: string) => `float twice(float x) { return x * 2.0; }\nhalf4 main(float2 p) { ${main} }`;
    const once = shaderCost(code("twice(p.x);")).total;
    expect(shaderCost(code("twice(p.x); twice(p.y);")).total).toBe(once * 2);
    expect(shaderCost(code("for (int i = 0; i < 5; i++) { twice(p.x); }")).total).toBe(once * 5);
  });

  // Scène d'un joueur dont le navigateur se figeait (Intel, Windows) : une zone de 300 formes, son
  // ambiance et celle de la scène, des lumières limitées à la zone, et 200 murs. En 1.3.2 : 74 000.
  it("reste petite pour une grande zone, des lumières et des murs", () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const shapes = Array.from({ length: 25 }, () => {
      const p = [random() * 14000, random() * 9000];
      for (let i = 0; i < 12; i++) p.push(p[p.length - 2] + (random() - 0.5) * 400, p[p.length - 2] + (random() - 0.5) * 400);
      return { t: "b" as const, r: 75, p: p.map(Math.round) };
    });
    const zone: Zone = { id: "z", name: "", featherMode: "zone", feather: 0, color: "#ff0000", shapes };
    const light = { tint: { x: 0.5, y: 0.6, z: 1 }, bright: 0.5, sat: 0.6, contr: 1 };
    const looks = ["scene", "z"].map((id) => ({ zone: id, weight: 1, light, filters: {} }));
    const lamps = [0, 1, 2, 3].map((i) => ({ ...newLamp("", "torch", `l${i}`), x: 600 + i * 3000, y: 600, zone: "z" }));
    const walls = Array.from({ length: 200 }, (_, i) => ({ ax: (i % 20) * 700, ay: Math.floor(i / 20) * 900, bx: (i % 20) * 700 + 500, by: Math.floor(i / 20) * 900, oneSided: false }));
    const [post] = wantedPost({ weather: [], looks }, [zone], "high", 150, lamps, [], null, null, { walls });
    expect(shaderCost(post.sksl).total).toBeLessThan(12000);
  });
});
