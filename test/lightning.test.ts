import { describe, expect, it } from "vitest";
import { FLASH_SECONDS, flashAt, nextStrike, strikesBetween } from "../src/lightning";

const DAY = 1_765_800_000;

describe("éclairs", () => {
  it("tombent à la même heure pour tout le monde", () => {
    expect(strikesBetween(0.5, DAY, DAY + 600)).toEqual(strikesBetween(0.5, DAY, DAY + 600));
  });

  it("suivent la fréquence choisie", () => {
    const count = (level: number) => strikesBetween(level, DAY, DAY + 25_000).length;
    // 10 000 fenêtres de 2,5 s, une chance sur level × 0,45 dans chacune.
    expect(count(1) / 10_000).toBeCloseTo(0.45, 1);
    expect(count(0.2) / 10_000).toBeCloseTo(0.09, 1);
    expect(count(0)).toBe(0);
  });

  it("éclairent juste après leur chute, puis s'éteignent", () => {
    const strike = nextStrike(0.8, DAY)!;
    expect(strike).toBeGreaterThanOrEqual(DAY);
    expect(flashAt(0.8, strike - 0.01)).toBe(0);
    expect(flashAt(0.8, strike + 0.02)).toBeGreaterThan(0.7);
    expect(flashAt(0.8, strike + 0.2)).toBeGreaterThan(flashAt(0.8, strike + 0.15));
    expect(flashAt(0.8, strike + FLASH_SECONDS)).toBe(0);
  });

  it("gardent les éclairs d'une fréquence plus faible quand elle monte", () => {
    const weak = strikesBetween(0.3, DAY, DAY + 3000);
    const strong = new Set(strikesBetween(0.9, DAY, DAY + 3000));
    expect(weak.every((strike) => strong.has(strike))).toBe(true);
  });
});
