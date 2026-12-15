import { describe, expect, it } from "vitest";
import { markerColor, markerSvg, markerUrl } from "../src/lamp-marker";

describe("icône d'une lumière posée", () => {
  it("prend la couleur de la lumière", () => {
    expect(markerSvg("#00c2a0")).toContain('fill="#00c2a0"');
  });
  it("garde un trait sombre sur un disque clair, clair sur un disque sombre", () => {
    expect(markerSvg("#ffb15c")).toContain('stroke="#3a2a12"');
    expect(markerSvg("#1020a0")).toContain('stroke="#f4ead8"');
  });
  it("a une adresse par couleur, que le site sait relire", () => {
    const url = markerUrl("#FF00AA", "https://tempest.example");
    expect(url).toBe("https://tempest.example/icone/ff00aa.svg");
    expect(markerColor(url.split("/").pop()!)).toBe("#ff00aa");
  });
  it("refuse une adresse qui n'est pas une couleur", () => {
    expect(markerColor("../secret")).toBeNull();
    expect(markerColor("ff00a.svg")).toBeNull();
  });
});
