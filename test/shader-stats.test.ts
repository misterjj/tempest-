import { afterEach, describe, expect, it, vi } from "vitest";
import { recordRebuild, shaderStats } from "../src/render/shader-stats";
import type { WantedEffect } from "../src/render/sync";

const effect = (zones: string, murs: string, rest = "main"): WantedEffect => ({
  id: "tempest/post",
  sksl: zones + murs + rest,
  layer: "POST_PROCESS",
  uniforms: [],
  parts: { zones, murs },
});

function rows() {
  const table = vi.spyOn(console, "table").mockImplementation(() => {});
  shaderStats();
  return table.mock.calls[0][0] as Record<string, string>[];
}

describe("journal des shaders", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
    shaderStats(true);
  });

  it("dit quel morceau a changé, et si le code est déjà connu", () => {
    const closed = effect("zzzz", "mm");
    const open = effect("zzzz", "m");
    recordRebuild("après-rendu", closed, undefined);
    recordRebuild("après-rendu", open, closed);
    recordRebuild("après-rendu", closed, open);
    recordRebuild("après-rendu", effect("zzzz", "mm", "lampes"), closed);
    expect(rows().map(({ cause, nouveau, zones, murs, reste }) => [cause, nouveau, zones, murs, reste])).toEqual([
      ["création", "oui", "0.0 Ko", "0.0 Ko", "0.0 Ko"],
      ["murs", "oui", "0.0 Ko", "0.0 Ko", "0.0 Ko"],
      ["murs", "non", "0.0 Ko", "0.0 Ko", "0.0 Ko"],
      ["reste", "oui", "0.0 Ko", "0.0 Ko", "0.0 Ko"],
    ]);
    expect(rows()[0].effet).toBe("après-rendu post");
  });

  it("compte les tailles en Ko", () => {
    recordRebuild("", effect("z".repeat(2048), "m".repeat(1024), "r".repeat(512)), undefined);
    const [row] = rows();
    expect([row.code, row.zones, row.murs, row.reste]).toEqual(["3.5 Ko", "2.0 Ko", "1.0 Ko", "0.5 Ko"]);
  });
});
