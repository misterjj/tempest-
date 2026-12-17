// Mode trajet du MJ (objets locaux, chez lui seulement) : le chemin de chaque son posé jusqu'au
// point d'écoute, coloré selon la façon dont il arrive, et le volume entendu près de la source.

import OBR, { buildCurve, buildLabel, type Curve, type Label } from "@owlbear-rodeo/sdk";
import { PLUGIN_ID } from "../state";
import type { TraceKind } from "./spatial";
import type { WallSegment } from "../walls";

const PREFIX = `${PLUGIN_ID}/trajet-son/`;

/** Vert : tout droit ; orange : par un détour (porte, coin) ; rouge : à travers un mur ; gris : hors de portée. */
const COLORS: Record<TraceKind, string> = { clear: "#3ddc97", around: "#ffb03d", wall: "#ff5f6d", silent: "#9aa3ad" };

export interface Trace {
  id: string;
  points: { x: number; y: number }[];
  kind: TraceKind;
  /** Volume entendu, 0 à 1,5 */
  gain: number;
  /** Nom affiché avant le volume (une ambiance de zone) */
  label?: string;
}

export const decibels = (gain: number) => (gain <= 0.001 ? "—" : `${Math.round(20 * Math.log10(gain))} dB`);
const caption = (trace: Trace) => (trace.label ? `${trace.label} · ${decibels(trace.gain)}` : decibels(trace.gain));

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
    const spec = JSON.stringify([trace.points.map((point) => [Math.round(point.x), Math.round(point.y)]), trace.kind, caption(trace), unit]);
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
            label.text.plainText = caption(trace);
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
      .plainText(caption(trace))
      .position(source)
      .pointerDirection("DOWN")
      .backgroundOpacity(0.8)
      .layer("CONTROL")
      .locked(true)
      .disableHit(true)
      .build(),
  ];
}

// --- Les murs tels que le son les voit (mode trajet) -------------------------------------------

const WALLS_ID = `${PREFIX}murs/`;
let wallsShown = "";

/**
 * Dessine les murs lus pour le son : cyan, les fenêtres en pointillés. Une liste vide les efface.
 * Les segments qui se suivent forment un seul trait.
 */
export async function drawWalls(segments: WallSegment[], unit: number) {
  const spec = JSON.stringify([segments, unit]);
  if (spec === wallsShown) return;
  const before = wallsShown;
  wallsShown = spec;
  const lines: { points: { x: number; y: number }[]; window: boolean }[] = [];
  for (const segment of segments) {
    const last = lines[lines.length - 1];
    const end = last?.points[last.points.length - 1];
    if (last && end && end.x === segment.ax && end.y === segment.ay && last.window === !!segment.window) last.points.push({ x: segment.bx, y: segment.by });
    else lines.push({ points: [{ x: segment.ax, y: segment.ay }, { x: segment.bx, y: segment.by }], window: !!segment.window });
  }
  try {
    if (before) {
      const old = await OBR.scene.local.getItems((item) => item.id.startsWith(WALLS_ID));
      if (old.length) await OBR.scene.local.deleteItems(old.map((item) => item.id));
    }
    if (!lines.length) return;
    await OBR.scene.local.addItems(
      lines.map((line, index) =>
        buildCurve()
          .id(`${WALLS_ID}${index}`)
          .points(line.points)
          .position({ x: 0, y: 0 })
          .tension(0)
          .closed(false)
          .fillOpacity(0)
          .strokeColor("#3dd6ff")
          .strokeOpacity(0.9)
          .strokeWidth(Math.max(2, unit * 0.025))
          .strokeDash(line.window ? [unit * 0.08, unit * 0.08] : [])
          .layer("CONTROL")
          .locked(true)
          .disableHit(true)
          .build(),
      ),
    );
  } catch (error) {
    console.error("[Tempest!] murs du trajet", error);
  }
}

// --- Ce qu'on entend au point d'écoute (mode trajet) -------------------------------------------

const HEARD_ID = `${PREFIX}entendu`;
let heardShown = "";
let heardBusy = false;
let heardWaiting: { at?: { x: number; y: number }; text: string } | undefined;

/** Montre la liste de ce qu'on entend sous ce point (sans point : l'efface). Ne garde que le dernier appel. */
export function drawHeard(at: { x: number; y: number } | undefined, text: string) {
  heardWaiting = { at, text };
  if (!heardBusy) void flushHeard();
}

async function flushHeard() {
  heardBusy = true;
  try {
    while (heardWaiting) {
      const { at, text } = heardWaiting;
      heardWaiting = undefined;
      const spec = at ? JSON.stringify([Math.round(at.x), Math.round(at.y), text]) : "";
      if (spec === heardShown) continue;
      const before = heardShown;
      heardShown = spec;
      if (before && at) {
        await OBR.scene.local.updateItems([HEARD_ID], (items) => {
          for (const item of items) {
            (item as Label).position = at;
            (item as Label).text.plainText = text;
          }
        });
      } else if (before) await OBR.scene.local.deleteItems([HEARD_ID]);
      else if (at)
        await OBR.scene.local.addItems([
          buildLabel()
            .id(HEARD_ID)
            .plainText(text)
            .position(at)
            .pointerDirection("UP")
            .backgroundOpacity(0.85)
            .layer("CONTROL")
            .locked(true)
            .disableHit(true)
            .build(),
        ]);
    }
  } catch (error) {
    console.error("[Tempest!] entendu", error);
    heardShown = "";
  } finally {
    heardBusy = false;
  }
}
