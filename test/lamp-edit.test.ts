import { describe, expect, it } from "vitest";
import { nearestLamp, planLampRemoval } from "../src/lamp-edit";
import { newLamp, type Lamp } from "../src/state";

const onToken = (item: string, id: string): Lamp => newLamp(item, "torch", id);
const onMarker = (item: string, id: string): Lamp => ({ ...newLamp(item, "torch", id), marker: true });

describe("lumière visée", () => {
  const lamps = [
    { lamp: onMarker("a", "la"), at: { x: 0, y: 0 } },
    { lamp: onToken("b", "lb"), at: { x: 100, y: 0 } },
  ];

  it("prend la plus proche à portée", () => {
    expect(nearestLamp(lamps, { x: 70, y: 0 }, 50)?.id).toBe("lb");
    expect(nearestLamp(lamps, { x: 20, y: 0 }, 50)?.id).toBe("la");
  });

  it("ne prend rien hors de portée", () => {
    expect(nearestLamp(lamps, { x: 50, y: 60 }, 50)).toBeUndefined();
  });
});

describe("suppression de lumières", () => {
  const lamps = [onMarker("icone", "l1"), onToken("pion", "l2"), onToken("pion", "l3"), onToken("autre", "l4")];
  const present = new Set(["icone", "pion", "autre"]);

  it("supprime l'icône d'une lumière posée, sans toucher l'état", () => {
    expect(planLampRemoval(lamps, ["l1"], present)).toEqual({ markers: ["icone"], dropped: [], freed: [] });
  });

  it("garde la marque d'un pion qui porte encore une lumière", () => {
    expect(planLampRemoval(lamps, ["l2"], present)).toEqual({ markers: [], dropped: ["l2"], freed: [] });
    expect(planLampRemoval(lamps, ["l2", "l3"], present)).toEqual({ markers: [], dropped: ["l2", "l3"], freed: ["pion"] });
  });

  it("retire de l'état la lumière d'une icône déjà disparue", () => {
    expect(planLampRemoval(lamps, ["l1", "l4"], new Set(["pion"]))).toEqual({ markers: [], dropped: ["l1", "l4"], freed: [] });
  });
});
