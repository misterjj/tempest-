import { describe, expect, it } from "vitest";
import { Paths, hearing, wallsBetween } from "../src/sound/spatial";
import { parseSound } from "../src/sound/state";

const at = (x: number, y = 0) => ({ x, y });
const wall = (x: number) => ({ ax: x, ay: -100, bx: x, by: 100, oneSided: true });

describe("son dans l'espace", () => {
  it("s'entend à plein tout près, puis de moins en moins, et plus du tout hors de portée", () => {
    const near = hearing(at(0), at(10), 1000, []), mid = hearing(at(0), at(500), 1000, []), far = hearing(at(0), at(1000), 1000, []);
    expect(near.gain).toBe(1);
    expect(mid.gain).toBeLessThan(near.gain);
    expect(mid.gain).toBeGreaterThan(0);
    expect(mid.lowpass).toBeLessThan(near.lowpass);
    expect(far.gain).toBe(0);
  });

  it("vient du côté de la source, et de partout quand on est dessus", () => {
    expect(hearing(at(0), at(400), 1000, []).pan).toBeGreaterThan(0.3);
    expect(hearing(at(0), at(-400), 1000, []).pan).toBeLessThan(-0.3);
    expect(Math.abs(hearing(at(0), at(5), 1000, []).pan)).toBeLessThan(0.05);
  });

  it("s'assourdit derrière chaque mur, des deux côtés", () => {
    const open = hearing(at(0), at(300), 1000, []);
    const one = hearing(at(0), at(300), 1000, [wall(150)]);
    const back = hearing(at(300), at(0), 1000, [wall(150)]);
    const two = hearing(at(0), at(300), 1000, [wall(100), wall(200)]);
    expect(one.gain).toBeCloseTo(open.gain * 0.4);
    expect(back.gain).toBeCloseTo(one.gain);
    expect(one.lowpass).toBeLessThan(open.lowpass);
    expect(two.gain).toBeLessThan(one.gain);
    expect(wallsBetween(at(0), at(100), [wall(150)])).toBe(0);
  });

  it("garde les sources valides de la scène, bornées", () => {
    const state = parseSound({ sources: [{ id: "a", item: "i", sound: "feu", radius: 99, volume: -1 }, { item: "j", sound: "inconnu" }, { sound: "feu" }] });
    expect(state.sources).toEqual([{ id: "a", item: "i", sound: "feu", enabled: true, radius: 40, volume: 0 }]);
  });
});

describe("le son contourne les murs", () => {
  const seg = (ax: number, ay: number, bx: number, by: number, window = false) => ({ ax, ay, bx, by, oneSided: false, ...(window ? { window: true } : {}) });
  /** Mur vertical en x = 500, ouvert d'une porte entre y = 300 et y = 400. */
  const withDoor = [seg(500, -1000, 500, 300), seg(500, 400, 500, 1000)];
  const closed = [seg(500, -1000, 500, 1000)];

  it("passe par une porte ouverte, même quand la ligne droite touche le mur", () => {
    const listener = at(300), source = at(700);
    const through = hearing(listener, source, 2000, withDoor, new Paths(source, 2000, withDoor));
    const wall = hearing(listener, source, 2000, closed, new Paths(source, 2000, closed));
    const straight = hearing(listener, source, 2000, withDoor);
    expect(through.gain).toBeGreaterThan(wall.gain * 1.3);
    expect(through.gain).toBeGreaterThan(straight.gain);
    expect(through.lowpass).toBeGreaterThan(wall.lowpass);
  });

  it("semble venir de la porte", () => {
    const source = at(700, -300);
    const heard = hearing(at(300, 600), source, 3000, withDoor, new Paths(source, 3000, withDoor));
    // La source est à droite et au-dessus ; la porte est à droite aussi.
    expect(heard.pan).toBeGreaterThan(0);
  });

  it("ne fuit pas par l'angle d'une pièce fermée", () => {
    const room = [seg(0, 0, 1000, 0), seg(1000, 0, 1000, 1000), seg(1000, 1000, 0, 1000), seg(0, 1000, 0, 0)];
    const source = at(500, 500);
    const paths = new Paths(source, 4000, room);
    expect(paths.route(at(1500, 1500))).toBeNull();
    expect(paths.route(at(-300, 500))).toBeNull();
  });

  it("tourne au coin d'un couloir", () => {
    // Couloir en L : l'auditeur ne voit pas la source, mais le coin intérieur les relie.
    const corridor = [seg(0, 0, 1000, 0), seg(1000, 0, 1000, -1000), seg(0, 200, 1200, 200), seg(1200, 200, 1200, -1000)];
    const source = at(1100, -800);
    const route = new Paths(source, 4000, corridor).route(at(100, 100));
    expect(route).not.toBeNull();
    expect(route!.bends).toBe(1);
    expect(route!.length).toBeGreaterThan(Math.hypot(1000, 900));
  });

  it("s'assourdit un peu derrière une fenêtre, moins que derrière un mur", () => {
    const open = hearing(at(0), at(300), 1000, []);
    const pane = hearing(at(0), at(300), 1000, [seg(150, -100, 150, 100, true)]);
    const wall = hearing(at(0), at(300), 1000, [seg(150, -100, 150, 100)]);
    expect(pane.gain).toBeCloseTo(open.gain * 0.7);
    expect(pane.gain).toBeGreaterThan(wall.gain);
    expect(pane.lowpass).toBeLessThan(open.lowpass);
  });
});
