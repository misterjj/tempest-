// Mode trajet du MJ (objets locaux, chez lui seulement) : le chemin de chaque son posé jusqu'au
// point d'écoute, coloré selon la façon dont il arrive, et le volume entendu près de la source.

import OBR, { buildCurve, buildLabel, type Curve, type Label } from "@owlbear-rodeo/sdk";
import { PLUGIN_ID } from "../state";
import type { TraceKind } from "./spatial";

const PREFIX = `${PLUGIN_ID}/trajet-son/`;

/** Vert : tout droit ; orange : par un détour (porte, coin) ; rouge : à travers un mur ; gris : hors de portée. */
const COLORS: Record<TraceKind, string> = { clear: "#3ddc97", around: "#ffb03d", wall: "#ff5f6d", silent: "#9aa3ad" };

export interface Trace {
  id: string;
  points: { x: number; y: number }[];
  kind: TraceKind;
  /** Volume entendu, 0 à 1,5 */
  gain: number;
}

const decibels = (gain: number) => (gain <= 0.001 ? "—" : `${Math.round(20 * Math.log10(gain))} dB`);

/** Dessins posés : identifiant de la source → description, pour ne refaire que ce qui change. */
const drawn = new Map<string, string>();
let busy = false;
let waiting: { traces: Trace[]; unit: number } | undefined;

/** Montre ces trajets (une liste vide efface tout). Les appels rapprochés ne gardent que le dernier. */
export function drawTraces(traces: Trace[], unit: number) {
  waiting = { traces, unit };
  if (!busy) void flush();
}

async function flush() {
  busy = true;
  try {
    while (waiting) {
      const { traces, unit } = waiting;
      waiting = undefined;
      await draw(traces, unit);
    }
  } catch (error) {
    console.error("[Tempest!] trajet", error);
  } finally {
    busy = false;
  }
}

async function draw(traces: Trace[], unit: number) {
  const wanted = new Map(traces.map((trace) => [trace.id, trace]));
  const gone = [...drawn.keys()].filter((id) => !wanted.has(id));
  const fresh: (Curve | Label)[] = [];
  const changed: Trace[] = [];
  for (const trace of traces) {
    const spec = JSON.stringify([trace.points.map((point) => [Math.round(point.x), Math.round(point.y)]), trace.kind, decibels(trace.gain), unit]);
    if (drawn.get(trace.id) === spec) continue;
    if (drawn.has(trace.id)) changed.push(trace);
    else fresh.push(...build(trace, unit));
    drawn.set(trace.id, spec);
  }
  for (const id of gone) drawn.delete(id);
  if (gone.length) await OBR.scene.local.deleteItems(gone.flatMap((id) => [`${PREFIX}${id}/ligne`, `${PREFIX}${id}/volume`]));
  if (fresh.length) await OBR.scene.local.addItems(fresh);
  if (changed.length) {
    const byId = new Map(changed.map((trace) => [trace.id, trace]));
    await OBR.scene.local.updateItems(
      changed.flatMap((trace) => [`${PREFIX}${trace.id}/ligne`, `${PREFIX}${trace.id}/volume`]),
      (items) => {
        for (const item of items) {
          const [, id, part] = item.id.slice(PREFIX.length - 1).split("/");
          const trace = byId.get(id);
          if (!trace) continue;
          if (part === "ligne") {
            const curve = item as Curve;
            curve.points = trace.points;
            curve.style.strokeColor = COLORS[trace.kind];
          } else {
            const label = item as Label;
            label.position = trace.points[trace.points.length - 1];
            label.text.plainText = decibels(trace.gain);
          }
        }
      },
    );
  }
}

function build(trace: Trace, unit: number): (Curve | Label)[] {
  const source = trace.points[trace.points.length - 1];
  return [
    buildCurve()
      .id(`${PREFIX}${trace.id}/ligne`)
      .points(trace.points)
      .position({ x: 0, y: 0 })
      .tension(0)
      .closed(false)
      .fillOpacity(0)
      .strokeColor(COLORS[trace.kind])
      .strokeOpacity(0.9)
      .strokeWidth(Math.max(3, unit * 0.05))
      .strokeDash([unit * 0.2, unit * 0.1])
      .layer("CONTROL")
      .locked(true)
      .disableHit(true)
      .build(),
    buildLabel()
      .id(`${PREFIX}${trace.id}/volume`)
      .plainText(decibels(trace.gain))
      .position(source)
      .pointerDirection("DOWN")
      .backgroundOpacity(0.8)
      .layer("CONTROL")
      .locked(true)
      .disableHit(true)
      .build(),
  ];
}
