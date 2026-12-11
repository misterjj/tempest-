// Outil « Lumières » du MJ : poser une lumière sur la carte (clic : une torche ; glisser depuis le
// centre : choisir son rayon), et en retirer à la gomme. Une lumière posée est portée par une icône
// cachée aux joueurs, qu'on déplace et supprime comme un pion (voir lamp-markers.ts). Tant que
// l'outil est actif, chaque lumière est montrée par son cercle (utile en plein jour).

import OBR, { buildImage, buildShape, type Item } from "@owlbear-rodeo/sdk";
import { carrierCenter } from "../carriers";
import { t } from "../i18n";
import { reconcileMarkers } from "../lamp-markers";
import { readLimits, readState, updateState } from "../scene-state";
import { LAMP_MARKER_KEY, PLUGIN_ID, STATE_KEY, newLamp, parseState, type Lamp } from "../state";

export const LAMP_TOOL_ID = `${PLUGIN_ID}/lumieres`;
type LampMode = "place" | "erase";
const MODES: LampMode[] = ["place", "erase"];
const ICONS: Record<LampMode, string> = { place: "lumiere", erase: "gomme" };
const modeId = (mode: LampMode) => `${LAMP_TOOL_ID}/${mode}`;
const RING_PREFIX = `${PLUGIN_ID}/cercle-lumiere/`;
const PREVIEW_ID = `${PLUGIN_ID}/apercu-lumiere`;

let unit = 150;
let active = false;
/** Positions des objets porteurs, pour montrer aussi leurs lumières. */
let shown: string[] = [];

/** Cercles des lumières (rayon complet, et la zone vive au centre). */
async function drawRings(lamps: Lamp[]) {
  await OBR.scene.local.deleteItems(shown).catch(() => {});
  shown = [];
  if (!active || !lamps.length) return;
  const wanted = new Set(lamps.flatMap((lamp) => (lamp.item ? [lamp.item] : [])));
  const items = (await OBR.scene.items.getItems()).filter((item) => wanted.has(item.id));
  const carriers = new Map(await Promise.all(items.map(async (item) => [item.id, await carrierCenter(item)] as const)));
  const rings: Item[] = [];
  for (const lamp of lamps) {
    const at = lamp.item ? carriers.get(lamp.item) : { x: lamp.x, y: lamp.y };
    if (!at) continue;
    const r = lamp.radius * unit;
    for (const [suffix, size, dash] of [["", r, [unit * 0.15, unit * 0.1]], ["-vive", r * 0.5, []]] as const) {
      rings.push(
        buildShape()
          .id(`${RING_PREFIX}${lamp.id}${suffix}`)
          .shapeType("CIRCLE")
          .width(size * 2)
          .height(size * 2)
          .position(at)
          .fillOpacity(0)
          .strokeColor(lamp.color)
          .strokeOpacity(suffix ? 0.5 : 0.9)
          .strokeWidth(Math.max(1.5, unit * 0.03))
          .strokeDash([...dash])
          .layer("CONTROL")
          .locked(true)
          .disableHit(true)
          .build(),
      );
    }
    // Point central : là où cliquer pour la gommer.
    rings.push(
      buildShape()
        .id(`${RING_PREFIX}${lamp.id}-centre`)
        .shapeType("CIRCLE")
        .width(unit * 0.3)
        .height(unit * 0.3)
        .position(at)
        .fillColor(lamp.color)
        .fillOpacity(0.9)
        .strokeColor("#000000")
        .strokeOpacity(0.5)
        .strokeWidth(unit * 0.02)
        .layer("CONTROL")
        .locked(true)
        .disableHit(true)
        .build(),
    );
  }
  shown = rings.map((item) => item.id);
  await OBR.scene.local.addItems(rings).catch(() => {});
}

const refresh = async () => drawRings((await readState()).lamps);

let queue = Promise.resolve();
const enqueue = (work: () => Promise<void>) => {
  queue = queue.then(work).catch((error) => console.error("[Tempest!]", error));
};

// --- Icônes de lumière --------------------------------------------------------------------------

const MARKER_PIXELS = 64;
/** Taille de l'icône sur la carte, en cases. */
const MARKER_CELLS = 0.6;

/** Icône d'une lumière posée : cachée aux joueurs, le MJ la voit en transparence. */
function buildLampMarker(at: { x: number; y: number }) {
  return buildImage(
    { url: `${location.origin}/lumiere-icone.svg`, mime: "image/svg+xml", width: MARKER_PIXELS, height: MARKER_PIXELS },
    { dpi: MARKER_PIXELS / MARKER_CELLS, offset: { x: MARKER_PIXELS / 2, y: MARKER_PIXELS / 2 } },
  )
    .name(t("lamp.marker"))
    .position(at)
    .layer("PROP")
    .visible(false)
    .metadata({ [LAMP_MARKER_KEY]: true })
    .build();
}

const isLampMarker = (item: Item) => item.metadata[LAMP_MARKER_KEY] === true;

/** Lumières d'icônes supprimées pendant la session : Ctrl+Z rend l'icône, et sa lumière avec. */
const removedLamps = new Map<string, Lamp>();

async function reconcile() {
  if (!(await OBR.scene.isReady())) return;
  const markers = (await OBR.scene.items.getItems(isLampMarker)).map((item) => item.id);
  const [state, { lamps: limit }] = await Promise.all([readState(), readLimits()]);
  const next = reconcileMarkers(state.lamps, markers, removedLamps, (item) => ({ ...newLamp(item), marker: true }), limit);
  if (next) await updateState((draft) => (draft.lamps = next));
}

/** Les lumières fixes d'avant les icônes (sans porteur) reçoivent chacune la leur, à leur place. */
async function convertFixedLamps() {
  if (!(await OBR.scene.isReady())) return;
  const fixed = (await readState()).lamps.filter((lamp) => !lamp.item);
  if (!fixed.length) return;
  const markers = new Map(fixed.map((lamp) => [lamp.id, buildLampMarker({ x: lamp.x, y: lamp.y })]));
  await OBR.scene.items.addItems([...markers.values()]);
  await updateState((state) =>
    state.lamps.forEach((lamp) => {
      const marker = markers.get(lamp.id);
      if (!marker || lamp.item) return;
      lamp.item = marker.id;
      lamp.marker = true;
    }),
  );
}

/** Le MJ seul tient les lumières à jour quand ses icônes sont supprimées, rendues ou collées. */
async function followMarkers() {
  if ((await OBR.player.getRole()) !== "GM") return;
  let known = "";
  const onReady = (ready: boolean) => {
    known = "";
    if (ready) enqueue(async () => {
      await convertFixedLamps();
      await reconcile();
    });
  };
  OBR.scene.onReadyChange(onReady);
  onReady(await OBR.scene.isReady());
  // Chaque déplacement de pion arrive ici : on ne relit l'état que si les icônes ont changé.
  OBR.scene.items.onChange((items) => {
    const markers = items.filter(isLampMarker).map((item) => item.id).sort().join();
    if (markers === known) return;
    known = markers;
    enqueue(reconcile);
  });
}

// --- Poser et gommer -----------------------------------------------------------------------------

function place(center: { x: number; y: number }, edge: { x: number; y: number } | null) {
  const dragged = edge ? Math.hypot(edge.x - center.x, edge.y - center.y) : 0;
  enqueue(async () => {
    const [state, { lamps: limit }] = await Promise.all([readState(), readLimits()]);
    if (state.lamps.length >= limit) {
      OBR.notification.show(t("lamp.full", { limit }), "WARNING");
      return;
    }
    // L'icône d'abord : la lumière qui la désigne ne doit jamais attendre un porteur absent.
    const marker = buildLampMarker(center);
    await OBR.scene.items.addItems([marker]);
    const lamp: Lamp = { ...newLamp(marker.id, "torch", crypto.randomUUID(), center), marker: true };
    // Un glissement depuis le centre donne le rayon, arrondi à la demi-case.
    if (dragged > unit * 0.4) lamp.radius = Math.max(0.5, Math.round((dragged / unit) * 2) / 2);
    await updateState((draft) => void draft.lamps.push(lamp));
  });
}

/** Supprime l'icône de lumière la plus proche du clic (à moins d'une case) : sa lumière part avec. */
function erase(point: { x: number; y: number }) {
  enqueue(async () => {
    let best: Item | undefined;
    let bestDistance = unit;
    for (const item of await OBR.scene.items.getItems(isLampMarker)) {
      const distance = Math.hypot(point.x - item.position.x, point.y - item.position.y);
      if (distance < bestDistance) [best, bestDistance] = [item, distance];
    }
    if (best) await OBR.scene.items.deleteItems([best.id]);
  });
}

/** Ouvre l'outil en mode « poser » : depuis l'onglet Lumières du panneau. */
export async function placeLamps() {
  await OBR.tool.activateTool(LAMP_TOOL_ID);
  await OBR.tool.activateMode(LAMP_TOOL_ID, modeId("place"));
}

/** Aperçu du rayon pendant le glissement. */
let preview: { from: { x: number; y: number }; update?: (change: (item: Item) => void) => void; stop?: () => void } | undefined;

export function setupLampTool() {
  followMarkers().catch((error) => console.error("[Tempest!]", error));
  const whenActive = { activeTools: [LAMP_TOOL_ID], roles: ["GM" as const] };
  OBR.tool.create({
    id: LAMP_TOOL_ID,
    icons: [{ icon: "/lumiere.svg", label: t("lamp.tool"), filter: { roles: ["GM"] } }],
    disabled: { roles: ["PLAYER"] },
    defaultMode: modeId("place"),
  });
  for (const mode of MODES) {
    OBR.tool.createMode({
      id: modeId(mode),
      icons: [{ icon: `/tool/${ICONS[mode]}.svg`, label: t(`lamp.mode.${mode}`), filter: whenActive }],
      cursors: [{ cursor: "crosshair" }],
      async onToolClick(_context, event) {
        if (mode === "place") place(event.pointerPosition, null);
        else erase(event.pointerPosition);
        return false;
      },
      async onToolDragStart(_context, event) {
        if (mode !== "place") return;
        const from = event.pointerPosition;
        const current: NonNullable<typeof preview> = { from };
        preview = current;
        const [update, stop] = await OBR.interaction.startItemInteraction(
          buildShape().id(PREVIEW_ID).shapeType("CIRCLE").width(0).height(0).position(from).fillColor("#ffb15c").fillOpacity(0.15).strokeColor("#ffb15c").strokeWidth(unit * 0.04).layer("CONTROL").locked(true).disableHit(true).build(),
        );
        if (preview !== current) return stop();
        current.update = update as typeof current.update;
        current.stop = stop;
      },
      onToolDragMove(_context, event) {
        const current = preview;
        if (!current?.update) return;
        const r = Math.hypot(event.pointerPosition.x - current.from.x, event.pointerPosition.y - current.from.y);
        current.update((item) => {
          const shape = item as Item & { width: number; height: number };
          shape.width = r * 2;
          shape.height = r * 2;
        });
      },
      onToolDragEnd(_context, event) {
        const current = preview;
        preview = undefined;
        current?.stop?.();
        if (mode === "place" && current) place(current.from, event.pointerPosition);
      },
      onToolDragCancel() {
        preview?.stop?.();
        preview = undefined;
      },
      async onActivate() {
        active = true;
        unit = await OBR.scene.grid.getDpi();
        enqueue(refresh);
      },
    });
  }
  OBR.tool.onToolChange((id) => {
    const now = id === LAMP_TOOL_ID;
    if (now === active) return;
    active = now;
    enqueue(refresh);
  });
  // Les cercles suivent les lumières (ajout, gomme, réglages) et les pions qui bougent.
  OBR.scene.onMetadataChange((metadata) => {
    if (active) enqueue(() => drawRings(parseState(metadata[STATE_KEY]).lamps));
  });
  OBR.scene.items.onChange(() => {
    if (active) enqueue(refresh);
  });
}
