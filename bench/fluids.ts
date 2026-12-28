// Fluides du banc : des tracés sinueux, reproductibles, qui passent au milieu de l'image.
import { newFluid, type Fluid, type FluidKind } from "../src/fluids";

const wave = (i: number, count: number, y: number) => [Math.round(60 + (1080 * i) / count), Math.round(y + Math.sin(i * 0.9) * 60 + Math.sin(i * 0.23) * 40)];

/** Longue rivière qui serpente : une demi-case par segment, comme un tracé à la main sur une grande carte. */
function river(segments: number) {
  const points: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const [row, along] = [Math.floor(i / 16), (i % 16) * 75];
    points.push(row % 2 ? 1160 - along : 40 + along, Math.round(150 + row * 330 + Math.sin(i * 0.8) * 35));
  }
  return points;
}

export function benchFluid(kind: string, segments: number, strokes: number, extra: string, dense = false): Fluid {
  if (kind === "formes") {
    // Bassin en polygones, comme on détoure une carte.
    const sides = Math.round(segments / strokes);
    const shapes = Array.from({ length: strokes }, (_, k) => ({
      t: "g" as const,
      p: Array.from({ length: sides }, (_, i) => {
        const turn = (i / sides) * Math.PI * 2;
        const far = (strokes > 1 ? 110 : 300) * (1 + 0.25 * Math.sin(i * 2.7));
        return [Math.round((strokes > 1 ? 180 + (k % 4) * 280 : 600) + Math.cos(turn) * far), Math.round((strokes > 1 ? 250 + Math.floor(k / 4) * 300 : 400) + Math.sin(turn) * far)];
      }).flat(),
    }));
    return { ...newFluid("pool", "banc", "banc"), shapes };
  }
  const each = Math.round((extra === "cache" || extra === "rochers" ? 20 : segments) / strokes) || 1;
  const fluid = newFluid(kind as FluidKind, "banc", "banc");
  fluid.strokes = Array.from({ length: strokes }, (_, k) => ({ r: strokes > 1 ? 45 : 110, p: strokes === 1 && !dense ? river(each) : Array.from({ length: each + 1 }, (_, i) => wave(i, each, strokes > 1 ? 80 + k * 90 : 400)).flat() }));
  if (extra === "rochers") fluid.rocks = Array.from({ length: Math.min(24, Math.round(segments / 4)) }, (_, i) => ({ x: 100 + i * 42, y: 380 + (i % 3) * 30, r: 20 }));
  if (extra === "cache") fluid.hideStrokes = [{ r: 30, p: Array.from({ length: segments + 1 }, (_, i) => wave(i, segments, 360)).flat() }];
  return fluid;
}
