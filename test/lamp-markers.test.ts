import { describe, expect, it } from "vitest";
import { carriesLamp, reconcileMarkers } from "../src/lamp-markers";
import { LAMP_KEY, LAMP_MARKER_KEY, newLamp, parseState, defaultState, type Lamp } from "../src/state";

const onMarker = (item: string, id = `lampe-${item}`): Lamp => ({ ...newLamp(item, "torch", id), marker: true });
const fresh = (item: string) => onMarker(item, `nouvelle-${item}`);

describe("lumières portées par une icône", () => {
  it("ne change rien quand chaque icône a sa lumière", () => {
    const lamps = [onMarker("a"), newLamp("pion")];
    expect(reconcileMarkers(lamps, ["a"], new Map(), fresh, 16)).toBeNull();
  });

  it("retire la lumière d'une icône supprimée, mais jamais celle d'un pion supprimé", () => {
    const removed = new Map<string, Lamp>();
    const lamps = [onMarker("a"), newLamp("pion-disparu")];
    expect(reconcileMarkers(lamps, [], removed, fresh, 16)).toEqual([lamps[1]]);
    expect(removed.get("a")).toBe(lamps[0]);
  });

  it("rend ses réglages à une icône qui revient (Ctrl+Z)", () => {
    const removed = new Map<string, Lamp>();
    const lamp = { ...onMarker("a"), radius: 3, color: "#123456" };
    const after = reconcileMarkers([lamp], [], removed, fresh, 16)!;
    expect(reconcileMarkers(after, ["a"], removed, fresh, 16)).toEqual([lamp]);
    expect(removed.size).toBe(0);
  });

  it("donne une lumière neuve à une icône collée, dans la limite", () => {
    const lamps = [onMarker("a")];
    expect(reconcileMarkers(lamps, ["a", "b", "c"], new Map(), fresh, 2)).toEqual([lamps[0], fresh("b")]);
  });

  it("garde la marque d'icône en relisant l'état, et elle seule", () => {
    const state = parseState({ ...defaultState(), lamps: [onMarker("a"), { ...newLamp("pion"), marker: "oui" }] });
    expect(state.lamps.map((lamp) => lamp.marker)).toEqual([true, undefined]);
  });
});

describe("porteurs suivis par le rendu", () => {
  const item = (metadata: Record<string, unknown>) => ({ metadata });

  it("suit les pions éclairés et les icônes de lumière, pas les autres objets", () => {
    expect(carriesLamp(item({ [LAMP_KEY]: true }))).toBe(true);
    expect(carriesLamp(item({ [LAMP_MARKER_KEY]: true }))).toBe(true);
    expect(carriesLamp(item({}))).toBe(false);
  });
});
