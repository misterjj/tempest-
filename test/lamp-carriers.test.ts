import { describe, expect, it } from "vitest";
import { carriesLamp, reconcileCarriers, type CarrierOnMap } from "../src/lamp-carriers";
import { LAMP_KEY, LAMP_MARKER_KEY, newLamp, parseState, defaultState, type Lamp } from "../src/state";

const onMarker = (item: string, id = `lampe-${item}`): Lamp => ({ ...newLamp(item, "torch", id), marker: true });
const onToken = (item: string, id = `lampe-${item}`): Lamp => newLamp(item, "torch", id);
const marker = (item: string, tag: unknown = `lampe-${item}`): CarrierOnMap => ({ item, type: "IMAGE", marker: true, tag });
const token = (item: string, tag: unknown = `lampe-${item}`): CarrierOnMap => ({ item, type: "IMAGE", marker: false, tag });

function reconcile(lamps: Lamp[], carriers: CarrierOnMap[], { removed = new Map<string, Lamp>(), limit = 16 } = {}) {
  let made = 0;
  const fresh = (carrier: CarrierOnMap) => ({ ...newLamp(carrier.item, "candle", `nouvelle-${carrier.item}`) });
  return reconcileCarriers(lamps, carriers, { removed, fresh, newId: () => `copie-${++made}`, limit });
}

describe("porteurs et lumières", () => {
  it("ne change rien quand chaque porteur a sa lumière et sa marque", () => {
    expect(reconcile([onMarker("a"), onToken("pion")], [marker("a"), token("pion")])).toEqual({ lamps: null, tags: [] });
  });

  it("retire la lumière d'une icône supprimée, mais jamais celle d'un pion supprimé", () => {
    const removed = new Map<string, Lamp>();
    const lamps = [onMarker("a"), onToken("pion-disparu")];
    expect(reconcile(lamps, [], { removed }).lamps).toEqual([lamps[1]]);
    expect(removed.get("a")).toBe(lamps[0]);
  });

  it("rend ses réglages à une icône qui revient (Ctrl+Z)", () => {
    const removed = new Map<string, Lamp>();
    const lamp = { ...onMarker("a"), radius: 3, color: "#123456" };
    const { lamps: after } = reconcile([lamp], [], { removed });
    expect(reconcile(after!, [marker("a")], { removed }).lamps).toEqual([lamp]);
    expect(removed.size).toBe(0);
  });

  it("double la lumière de l'original sur une copie collée, et marque la copie", () => {
    const original = { ...onToken("pion"), color: "#123456", shape: "cone" as const };
    const { lamps, tags } = reconcile([original], [token("pion"), token("copie", original.id)]);
    expect(lamps).toEqual([original, { ...original, id: "copie-1", item: "copie" }]);
    expect(tags).toEqual([{ item: "copie", marker: false, lampId: "copie-1" }]);
  });

  it("double aussi une icône de lumière collée, qui reste une icône", () => {
    const original = { ...onMarker("a"), radius: 3 };
    const { lamps } = reconcile([original], [marker("a"), marker("b", original.id)]);
    expect(lamps![1]).toEqual({ ...original, id: "copie-1", item: "b", marker: true });
  });

  it("fait suivre la lumière d'un pion coupé puis collé, sans la doubler", () => {
    const lamp = { ...onToken("pion"), radius: 3 };
    const { lamps } = reconcile([lamp], [token("colle", lamp.id)], { limit: 1 });
    expect(lamps).toEqual([{ ...lamp, item: "colle" }]);
  });

  it("fait suivre la lumière d'une icône coupée puis collée", () => {
    const removed = new Map<string, Lamp>();
    const lamp = { ...onMarker("a"), radius: 3 };
    const { lamps } = reconcile([lamp], [marker("b", lamp.id)], { removed });
    expect(lamps).toEqual([{ ...lamp, item: "b" }]);
    expect(removed.size).toBe(0);
  });

  it("donne une lumière neuve à une copie venue d'ailleurs, dans la limite", () => {
    const lamps = [onMarker("a")];
    const { lamps: after } = reconcile(lamps, [marker("a"), marker("b", "inconnue"), marker("c", true)], { limit: 2 });
    expect(after).toEqual([lamps[0], { ...newLamp("b", "candle", "nouvelle-b"), marker: true }]);
  });

  it("marque de l'identifiant de leur lumière les porteurs d'avant (marqués true)", () => {
    expect(reconcile([onToken("pion")], [token("pion", true)])).toEqual({ lamps: null, tags: [{ item: "pion", marker: false, lampId: "lampe-pion" }] });
  });

  it("garde la marque d'icône en relisant l'état, et elle seule", () => {
    const state = parseState({ ...defaultState(), lamps: [onMarker("a"), { ...newLamp("pion"), marker: "oui" }] });
    expect(state.lamps.map((lamp) => lamp.marker)).toEqual([true, undefined]);
  });
});

describe("porteurs suivis par le rendu", () => {
  const item = (metadata: Record<string, unknown>) => ({ metadata });

  it("suit les pions éclairés et les icônes de lumière, pas les autres objets", () => {
    expect(carriesLamp(item({ [LAMP_KEY]: "lampe" }))).toBe(true);
    expect(carriesLamp(item({ [LAMP_KEY]: true }))).toBe(true);
    expect(carriesLamp(item({ [LAMP_MARKER_KEY]: "lampe" }))).toBe(true);
    expect(carriesLamp(item({}))).toBe(false);
  });
});
