import { describe, expect, it, vi } from "vitest";
import { fittedHeight } from "../src/window/fit";

// Le SDK a besoin d'une page ; seul le calcul est testé ici.
vi.mock("@owlbear-rodeo/sdk", () => ({ default: {}, buildShape: () => ({}) }));

describe("hauteur d'une palette", () => {
  it("prend celle de son contenu tant qu'elle tient sous sa place", () => {
    expect(fittedHeight(400.2, 72, 900)).toBe(401);
  });

  it("s'arrête au bas de l'écran, où que soit la fenêtre : le contenu défile", () => {
    expect(fittedHeight(2000, 72, 900)).toBe(820);
    expect(fittedHeight(2000, 392, 900)).toBe(500);
    expect(fittedHeight(2000, 0, 900)).toBe(884);
  });
});
