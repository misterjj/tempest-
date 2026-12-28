import { describe, expect, it } from "vitest";
import { addEvent, frozeBefore, nextJournal, parseJournal, reportText } from "../src/diagnostic/journal";

describe("journal de la version d'essai", () => {
  it("garde la session précédente, et la compilation qui l'a figée", () => {
    const first = nextJournal(parseJournal(null), "un");
    first.current!.pending = "après-rendu 9000 ops 80 KB";
    const second = nextJournal(parseJournal(JSON.stringify(first)), "deux");
    expect(second.previous!.pending).toContain("9000 ops");
    expect(second.current!.pending).toBeNull();
    expect(frozeBefore(second)).toBe(true);
    expect(frozeBefore(first)).toBe(false);
    // Un gel bref, fini avant la fermeture, ne coupe pas les effets.
    second.current!.worstFreezeMs = 2000;
    expect(frozeBefore(nextJournal(second, "trois"))).toBe(false);
    second.current!.worstFreezeMs = 40000;
    expect(frozeBefore(nextJournal(second, "trois"))).toBe(true);
    expect(reportText(second, "1.3.3")).toContain("frozen while compiling: après-rendu 9000 ops 80 KB");
  });

  it("se remet d'un journal abîmé", () => {
    expect(parseJournal("{oups")).toEqual({ current: null, previous: null });
    expect(parseJournal("null")).toEqual({ current: null, previous: null });
  });

  it("reste court, en gardant le début et la fin", () => {
    const { current } = nextJournal(parseJournal(null), "un");
    for (let i = 0; i < 500; i++) addEvent(current!, i, `e${i}`);
    expect(current!.events).toHaveLength(150);
    expect(current!.events[0]).toContain("e0");
    expect(current!.events.at(-1)).toContain("e499");
  });
});
