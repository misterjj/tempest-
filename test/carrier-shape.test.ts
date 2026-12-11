import { describe, expect, it } from "vitest";
import { FOLDED_OUTLINES, OUTLINE_CORNERS, carrierShapeOf, outlinePoints } from "../src/carrier-shape";

type Point = { x: number; y: number };

describe("forme d'un porteur", () => {
  const drawn = (shapeType: string) => ({ type: "SHAPE", shapeType, width: 300, height: 150, scale: { x: 2, y: 1 } });

  it("suit la forme dessinée, à son échelle", () => {
    expect(carrierShapeOf(drawn("RECTANGLE"))).toEqual({ outline: "box", halfWidth: 300, halfHeight: 75 });
    expect(carrierShapeOf(drawn("CIRCLE"))?.outline).toBe("ellipse");
    expect(carrierShapeOf(drawn("TRIANGLE"))?.outline).toBe("triangle");
    expect(carrierShapeOf(drawn("HEXAGON"))?.outline).toBe("hexagon");
  });

  it("rend l'hexagone régulier quand l'objet est carré, comme Owlbear le dessine", () => {
    const square = { type: "SHAPE", shapeType: "HEXAGON", width: 200, height: 200, scale: { x: 1, y: 1 } };
    const shape = carrierShapeOf(square)!;
    const corners = OUTLINE_CORNERS.hexagon.map((corner) => ({ x: corner.x * shape.halfWidth, y: corner.y * shape.halfHeight }));
    for (const corner of corners) expect(Math.hypot(corner.x, corner.y)).toBeCloseTo(100, 6);
    corners.forEach((corner, i) => {
      const next = corners[(i + 1) % corners.length];
      expect(Math.hypot(next.x - corner.x, next.y - corner.y)).toBeCloseTo(100, 6);
    });
  });

  it("laisse les pions, les icônes et les tracés sans forme : leur lumière part du centre", () => {
    expect(carrierShapeOf({ type: "IMAGE" })).toBeUndefined();
    expect(carrierShapeOf({ type: "CURVE" })).toBeUndefined();
  });

  it("donne des polygones convexes, dans le sens horaire à l'écran (le shader en dépend)", () => {
    for (const corners of Object.values(OUTLINE_CORNERS))
      corners.forEach((corner, i) => {
        const next = corners[(i + 1) % corners.length];
        const after = corners[(i + 2) % corners.length];
        const turn = (next.x - corner.x) * (after.y - next.y) - (next.y - corner.y) * (after.x - next.x);
        expect(turn).toBeGreaterThan(0);
      });
  });

  const distanceToSides = (point: Point, corners: Point[]) =>
    Math.min(
      ...corners.map((from, i) => {
        const to = corners[(i + 1) % corners.length];
        const side = { x: to.x - from.x, y: to.y - from.y };
        const along = Math.max(0, Math.min(1, ((point.x - from.x) * side.x + (point.y - from.y) * side.y) / (side.x ** 2 + side.y ** 2)));
        return Math.hypot(point.x - from.x - side.x * along, point.y - from.y - side.y * along);
      }),
    );

  it("élargit un polygone de la marge, coins arrondis compris", () => {
    const size = { halfWidth: 120, halfHeight: 80 };
    for (const outline of ["box", "triangle", "hexagon"] as const) {
      const corners = OUTLINE_CORNERS[outline].map((corner) => ({ x: corner.x * size.halfWidth, y: corner.y * size.halfHeight }));
      for (const point of outlinePoints({ outline, ...size }, 30)) expect(distanceToSides(point, corners)).toBeCloseTo(30, 6);
    }
  });

  it("replie les polygones symétriques sans changer la distance au contour (le shader s'en sert)", () => {
    const extent = { x: 130, y: 90 };
    const scaled = (corners: readonly Point[]) => corners.map((corner) => ({ x: corner.x * extent.x, y: corner.y * extent.y }));
    // Comme le shader : dehors dès qu'un côté laisse le point à sa gauche.
    const outside = (point: Point, corners: Point[], closed: boolean) =>
      corners.slice(0, closed ? corners.length : -1).some((from, i) => {
        const to = corners[(i + 1) % corners.length];
        return (to.x - from.x) * (point.y - from.y) - (to.y - from.y) * (point.x - from.x) < 0;
      });
    const sidesOf = (corners: Point[]) => (point: Point) => distanceToSides(point, corners);
    for (const outline of ["triangle", "hexagon"] as const) {
      const whole = scaled(OUTLINE_CORNERS[outline]);
      const { mirror, corners } = FOLDED_OUTLINES[outline];
      const half = scaled(corners);
      const openSides = (point: Point) => Math.min(...half.slice(1).map((to, i) => sidesOf([half[i], to])(point)));
      for (let x = -200; x <= 200; x += 17)
        for (let y = -160; y <= 160; y += 13) {
          const point = { x, y };
          const folded = { x: Math.abs(x), y: mirror === "xy" ? Math.abs(y) : y };
          const expected = outside(point, whole, true) ? distanceToSides(point, whole) : 0;
          const actual = outside(folded, half, false) ? openSides(folded) : 0;
          expect(actual).toBeCloseTo(expected, 6);
        }
    }
  });

  it("élargit un cercle de la marge", () => {
    for (const point of outlinePoints({ outline: "ellipse", halfWidth: 50, halfHeight: 50 }, 20)) expect(Math.hypot(point.x, point.y)).toBeCloseTo(70, 6);
  });
});
