import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { settled } from "../src/render/settle";

describe("valeur suivie avec retard", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("ne prend la dernière valeur qu'une fois les changements arrêtés, et prévient une seule fois", () => {
    const onSettle = vi.fn();
    const zones = settled<string>(500, onSettle);
    zones.now("a");
    zones.later("b");
    vi.advanceTimersByTime(400);
    zones.later("c");
    vi.advanceTimersByTime(400);
    expect(zones.get()).toBe("a");
    expect(onSettle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(zones.get()).toBe("c");
    expect(onSettle).toHaveBeenCalledTimes(1);
  });

  it("oublie la valeur en attente quand une autre est prise tout de suite", () => {
    const onSettle = vi.fn();
    const zones = settled<string>(500, onSettle);
    zones.later("b");
    zones.now("d");
    vi.advanceTimersByTime(1000);
    expect(zones.get()).toBe("d");
    expect(onSettle).not.toHaveBeenCalled();
  });
});
