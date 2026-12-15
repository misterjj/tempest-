// Outil « Lumières » du MJ. Sur un endroit libre : un clic pose une torche, un glisser depuis le
// centre choisit son rayon. Sur le point central d'une lumière : un clic la choisit (le panneau
// s'ouvre sur ses réglages), un glisser la déplace avec son porteur ; Suppr la retire, Échap la
// lâche. La gomme retire celle qu'on touche. Une lumière posée est portée par une icône cachée aux
// joueurs, qu'on déplace, copie et supprime aussi comme un pion (voir lamp-carriers.ts). Tant que l'outil
// est actif, chaque lumière est montrée par son cercle (utile en plein jour).

import OBR, { buildCurve, buildImage, buildShape, isCurve, isImage, isShape, type Curve, type Item, type Shape } from "@owlbear-rodeo/sdk";
import { outlinePoints, type CarrierShape } from "../carrier-shape";
import { carrierFrame } from "../carriers";
import { showInPanel } from "../channels";
import { t } from "../i18n";
import { nearestLamp, planLampRemoval, type LampOnMap } from "../lamp-edit";
import { carriesLamp, reconcileCarriers, type CarrierOnMap } from "../lamp-carriers";
import { markerUrl } from "../lamp-marker";
import { readLimits, readState, updateState } from "../scene-state";
import { LAMP_KEY, LAMP_MARKER_KEY, LAMP_PRESETS, PLUGIN_ID, STATE_KEY, firstPresetFor, newLamp, parseState, type Lamp } from "../state";
import { shortId } from "../compact";

export const LAMP_TOOL_ID = `${PLUGIN_ID}/lumieres`;
type LampMode = "place" | "erase";
const MODES: LampMode[] = ["place", "erase"];
const ICONS: Record<LampMode, string> = { place: "lumiere", erase: "gomme" };
const modeId = (mode: LampMode) => `${LAMP_TOOL_ID}/${mode}`;
const RING_PREFIX = `${PLUGIN_ID}/cercle-lumiere/`;
const PREVIEW_ID = `${PLUGIN_ID}/apercu-lumiere`;

let unit = 150;
let active = false;
/** Cercles montrés sur la carte. */
let shown: string[] = [];
/** Lumière choisie : ses cercles ressortent, et Suppr la retire. */
let selected: string | null = null;
/** Distance au centre d'une lumière, en cases, à laquelle un clic la vise. */
const REACH_CELLS = 0.5;

/** Une lumière, le centre de son porteur, sa rotation en degrés, et pour une forme dessinée, sa forme. */
type LampFrame = LampOnMap & { rotation: number; shape?: CarrierShape };

/** Les lumières et le cadre de leur porteur ; celles dont le porteur a disparu n'y sont pas. */
async function lampsOnMap(lamps: Lamp[]): Promise<LampFrame[]> {
  const wanted = new Set(lamps.flatMap((lamp) => (lamp.item ? [lamp.item] : [])));
  const items = (await OBR.scene.items.getItems()).filter((item) => wanted.has(item.id));
  const frames = new Map(
    await Promise.all(items.map(async (item) => [item.id, { ...(await carrierFrame(item)), rotation: item.rotation }] as const)),
  );
  return lamps.flatMap((lamp): LampFrame[] => {
    if (!lamp.item) return [{ lamp, at: { x: lamp.x, y: lamp.y }, rotation: 0 }];
    const frame = frames.get(lamp.item);
    return frame ? [{ ...frame, lamp, at: { x: frame.x, y: frame.y } }] : [];
  });
}

/**
 * Tracé d'une lumière à `margin` de sa source : un cercle autour du centre, ou pour une lumière
 * ronde portée par une forme dessinée, le contour de celle-ci élargi d'autant, tourné avec elle.
 * Leurs identifiants diffèrent : un tracé n'est modifié sur place que par un tracé de même sorte.
 */
function ringOf(placed: LampFrame, margin: number, id: string) {
  if (placed.lamp.shape !== "circle" || !placed.shape)
    return buildShape().id(id).shapeType("CIRCLE").width(margin * 2).height(margin * 2).position(placed.at);
  return buildCurve()
    .id(`${id}-contour`)
    .points(outlinePoints(placed.shape, margin))
    .position(placed.at)
    .rotation(placed.rotation)
    .tension(0)
    .closed(true);
}

const lampAt = async (point: { x: number; y: number }) => nearestLamp(await lampsOnMap((await readState()).lamps), point, unit * REACH_CELLS);

/**
 * Cercles des lumières (rayon complet, et la zone vive au centre). Ceux déjà posés sont modifiés
 * sur place : supprimés puis recréés sous le même identifiant, ils pouvaient garder l'ancienne taille.
 */
async function drawRings(lamps: Lamp[]) {
  const rings: Item[] = [];
  // Outil inactif : aucun cercle, ceux posés s'en vont.
  for (const placed of active ? await lampsOnMap(lamps) : []) {
    const { lamp, at } = placed;
    const chosen = lamp.id === selected;
    const r = lamp.radius * unit;
    for (const [suffix, size, dash] of [["", r, [unit * 0.15, unit * 0.1]], ["-vive", Math.min(lamp.bright, lamp.radius) * unit, []]] as const) {
      rings.push(
        ringOf(placed, size, `${RING_PREFIX}${lamp.id}${suffix}`)
          .fillOpacity(0)
          .strokeColor(chosen ? "#ffffff" : lamp.color)
          .strokeOpacity(suffix ? 0.5 : 0.9)
          .strokeWidth(Math.max(1.5, unit * (chosen ? 0.06 : 0.03)))
          .strokeDash([...dash])
          .layer("CONTROL")
          .locked(true)
          .disableHit(true)
          .build(),
      );
    }
    // Point central : là où cliquer pour la choisir, la déplacer ou la gommer.
    rings.push(
      buildShape()
        .id(`${RING_PREFIX}${lamp.id}-centre`)
        .shapeType("CIRCLE")
        .width(unit * (chosen ? 0.4 : 0.3))
        .height(unit * (chosen ? 0.4 : 0.3))
        .position(at)
        .fillColor(lamp.color)
        .fillOpacity(0.9)
        .strokeColor(chosen ? "#ffffff" : "#000000")
        .strokeOpacity(chosen ? 1 : 0.5)
        .strokeWidth(unit * (chosen ? 0.05 : 0.02))
        .layer("CONTROL")
        .locked(true)
        .disableHit(true)
        .build(),
    );
  }
  const byId = new Map(rings.map((ring) => [ring.id, ring]));
  const placed = new Set(shown);
  const gone = shown.filter((id) => !byId.has(id));
  const kept = rings.filter((ring) => placed.has(ring.id));
  const added = rings.filter((ring) => !placed.has(ring.id));
  shown = rings.map((ring) => ring.id);
  if (gone.length) await OBR.scene.local.deleteItems(gone).catch(() => {});
  if (kept.length)
    await OBR.scene.local
      .updateItems(
        kept.map((ring) => ring.id),
        (items) => {
          for (const item of items) {
            const ring = byId.get(item.id);
            if (!ring) continue;
            item.position = ring.position;
            item.rotation = ring.rotation;
            if (isShape(item)) {
              item.width = (ring as Shape).width;
              item.height = (ring as Shape).height;
              item.style = (ring as Shape).style;
            } else if (isCurve(item)) {
              item.points = (ring as Curve).points;
              item.style = (ring as Curve).style;
            }
          }
        },
      )
      .catch(() => {});
  if (added.length) await OBR.scene.local.addItems(added).catch(() => {});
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

/** Icône d'une lumière posée, marquée de son identifiant : cachée aux joueurs, le MJ la voit en transparence. */
function buildLampMarker(at: { x: number; y: number }, lampId: string, color: string) {
  return buildImage(
    { url: markerUrl(color, location.origin), mime: "image/svg+xml", width: MARKER_PIXELS, height: MARKER_PIXELS },
    { dpi: MARKER_PIXELS / MARKER_CELLS, offset: { x: MARKER_PIXELS / 2, y: MARKER_PIXELS / 2 } },
  )
    .name(t("lamp.marker"))
    .position(at)
    .layer("PROP")
    .visible(false)
    .metadata({ [LAMP_MARKER_KEY]: lampId })
    .build();
}

/** Lumières d'icônes supprimées pendant la session : Ctrl+Z rend l'icône, et sa lumière avec. */
const removedLamps = new Map<string, Lamp>();

/** Rapproche porteurs et lumières (voir reconcileCarriers), puis marque les porteurs de leur lumière. */
async function reconcile() {
  if (!(await OBR.scene.isReady())) return;
  const carriers: CarrierOnMap[] = (await OBR.scene.items.getItems(carriesLamp)).map((item) => {
    const marker = item.metadata[LAMP_MARKER_KEY] !== undefined;
    return { item: item.id, type: item.type, marker, tag: item.metadata[marker ? LAMP_MARKER_KEY : LAMP_KEY] };
  });
  const [state, { lamps: limit }] = await Promise.all([readState(), readLimits()]);
  const fresh = (carrier: CarrierOnMap) => newLamp(carrier.item, carrier.marker ? "torch" : firstPresetFor(carrier));
  const { lamps, tags } = reconcileCarriers(state.lamps, carriers, { removed: removedLamps, fresh, newId: shortId, limit });
  if (lamps) await updateState((draft) => (draft.lamps = lamps));
  if (!tags.length) return;
  const tagOf = new Map(tags.map((tag) => [tag.item, tag]));
  await OBR.scene.items.updateItems([...tagOf.keys()], (items) =>
    items.forEach((item) => {
      const tag = tagOf.get(item.id)!;
      item.metadata[tag.marker ? LAMP_MARKER_KEY : LAMP_KEY] = tag.lampId;
    }),
  );
}

/** Les lumières fixes d'avant les icônes (sans porteur) reçoivent chacune la leur, à leur place. */
async function convertFixedLamps() {
  if (!(await OBR.scene.isReady())) return;
  const fixed = (await readState()).lamps.filter((lamp) => !lamp.item);
  if (!fixed.length) return;
  const markers = new Map(fixed.map((lamp) => [lamp.id, buildLampMarker({ x: lamp.x, y: lamp.y }, lamp.id, lamp.color)]));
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

/** Chaque icône prend la couleur de sa lumière : les anciennes, les copiées et celles dont on change la couleur. */
async function paintMarkers(lamps: Lamp[]) {
  const wanted = new Map(lamps.flatMap((lamp) => (lamp.marker && lamp.item ? [[lamp.item, markerUrl(lamp.color, location.origin)] as const] : [])));
  if (!wanted.size) return;
  const stale = (await OBR.scene.items.getItems([...wanted.keys()])).filter((item) => isImage(item) && item.image.url !== wanted.get(item.id));
  if (!stale.length) return;
  await OBR.scene.items.updateItems(
    stale.map((item) => item.id),
    (items) => items.forEach((item) => isImage(item) && (item.image.url = wanted.get(item.id)!)),
  );
}

/** Le MJ seul tient les lumières à jour quand leurs porteurs sont supprimés, rendus ou collés. */
async function followCarriers() {
  if ((await OBR.player.getRole()) !== "GM") return;
  let known = "";
  const onReady = (ready: boolean) => {
    known = "";
    if (ready) enqueue(async () => {
      await convertFixedLamps();
      await reconcile();
      await paintMarkers((await readState()).lamps);
    });
  };
  OBR.scene.onReadyChange(onReady);
  onReady(await OBR.scene.isReady());
  // Chaque déplacement de pion arrive ici : on ne relit l'état que si les porteurs ont changé.
  // Une couleur changée, une icône copiée : chaque icône suit la couleur de sa lumière.
  OBR.scene.onMetadataChange((metadata) => enqueue(() => paintMarkers(parseState(metadata[STATE_KEY]).lamps)));
  OBR.scene.items.onChange((items) => {
    const carriers = items.filter(carriesLamp).map((item) => item.id).sort().join();
    if (carriers === known) return;
    known = carriers;
    enqueue(reconcile);
  });
}

// --- Poser, choisir, déplacer, retirer -----------------------------------------------------------

/** Choisit une lumière ; `inPanel` : le panneau s'ouvre sur ses réglages. */
async function select(lampId: string | null, inPanel = false) {
  selected = lampId;
  await refresh();
  if (lampId && inPanel) await showInPanel({ type: "lamp", lampId });
}

/** Retire des lumières (voir planLampRemoval). */
async function removeLamps(ids: string[]) {
  const present = new Set((await OBR.scene.items.getItems()).map((item) => item.id));
  const { markers, dropped, freed } = planLampRemoval((await readState()).lamps, ids, present);
  if (selected && ids.includes(selected)) selected = null;
  if (markers.length) await OBR.scene.items.deleteItems(markers);
  if (dropped.length) await updateState((draft) => (draft.lamps = draft.lamps.filter((lamp) => !dropped.includes(lamp.id))));
  if (freed.length) await OBR.scene.items.updateItems(freed, (list) => list.forEach((item) => delete item.metadata[LAMP_KEY]));
}

/** Clic en mode « poser » : choisit la lumière visée, ou en pose une. */
function clickToPlace(point: { x: number; y: number }) {
  enqueue(async () => {
    const lamp = await lampAt(point);
    if (lamp?.item) hooks.onCarrierFocus(lamp.item);
    if (lamp) await select(lamp.id, true);
    else place(point, null);
  });
}

function place(center: { x: number; y: number }, edge: { x: number; y: number } | null) {
  const dragged = edge ? Math.hypot(edge.x - center.x, edge.y - center.y) : 0;
  enqueue(async () => {
    const [state, { lamps: limit }] = await Promise.all([readState(), readLimits()]);
    if (state.lamps.length >= limit) {
      OBR.notification.show(t("lamp.full", { limit }), "WARNING");
      return;
    }
    // L'icône d'abord : la lumière qui la désigne ne doit jamais attendre un porteur absent.
    const lampId = shortId();
    const marker = buildLampMarker(center, lampId, LAMP_PRESETS.torch.color);
    await OBR.scene.items.addItems([marker]);
    const lamp: Lamp = { ...newLamp(marker.id, "torch", lampId, center), marker: true };
    // Un glissement depuis le centre donne le rayon, arrondi à la demi-case.
    if (dragged > unit * 0.4) {
      lamp.radius = Math.max(0.5, Math.round((dragged / unit) * 2) / 2);
      lamp.bright = lamp.radius / 2;
    }
    await updateState((draft) => void draft.lamps.push(lamp));
    await select(lamp.id);
  });
}

/** Retire la lumière visée par la gomme (son icône part avec elle). */
function erase(point: { x: number; y: number }) {
  enqueue(async () => {
    const lamp = await lampAt(point);
    if (lamp) await removeLamps([lamp.id]);
  });
}

/** Ouvre l'outil en mode « poser » : depuis l'onglet Lumières du panneau. */
export async function placeLamps() {
  await OBR.tool.activateTool(LAMP_TOOL_ID);
  await OBR.tool.activateMode(LAMP_TOOL_ID, modeId("place"));
}

/**
 * Glisser en cours : depuis un endroit libre, l'aperçu du rayon de la lumière posée ; depuis le
 * centre d'une lumière, son porteur qui suit le pointeur. `update` et `stop` arrivent quand Owlbear
 * a lancé l'interaction.
 */
type Drag = {
  from: { x: number; y: number };
  /**
   * Porteur déplacé, sa position de départ, sa lumière et la position de départ de ses tracés.
   * Absent : on pose une lumière.
   */
  moving?: { item: string; start: { x: number; y: number }; lampId: string; rings: Map<string, { x: number; y: number }> };
  /** Les cercles sont en train d'être déplacés : on attend avant d'en demander un autre. */
  ringsBusy?: boolean;
  update?: (change: (item: Item) => void) => void;
  stop?: () => void;
};
let drag: Drag | undefined;

/** Le porteur de la lumière visée, s'il peut bouger. */
async function movableCarrier(point: { x: number; y: number }) {
  const lamp = await lampAt(point);
  if (!lamp?.item) return undefined;
  const [item] = await OBR.scene.items.getItems([lamp.item]);
  return item && !item.locked ? { lamp, item } : undefined;
}

const delta = (current: Drag, to: { x: number; y: number }) => ({ x: to.x - current.from.x, y: to.y - current.from.y });
const shifted = (point: { x: number; y: number }, by: { x: number; y: number }) => ({ x: point.x + by.x, y: point.y + by.y });

/** Déplace les cercles de la lumière glissée ; saute un pas si le précédent n'est pas fini. */
function moveRings(current: Drag, by: { x: number; y: number }) {
  if (current.ringsBusy || !current.moving) return;
  const { rings: starts } = current.moving;
  current.ringsBusy = true;
  OBR.scene.local
    .updateItems([...starts.keys()], (rings) => rings.forEach((ring) => (ring.position = shifted(starts.get(ring.id)!, by))))
    .catch(() => {})
    .finally(() => (current.ringsBusy = false));
}

function previewRadius(from: { x: number; y: number }) {
  return buildShape().id(PREVIEW_ID).shapeType("CIRCLE").width(0).height(0).position(from).fillColor("#ffb15c").fillOpacity(0.15).strokeColor("#ffb15c").strokeWidth(unit * 0.04).layer("CONTROL").locked(true).disableHit(true).build();
}

async function startDrag(from: { x: number; y: number }) {
  const current: Drag = { from };
  drag = current;
  const carried = await movableCarrier(from);
  if (drag !== current) return;
  if (carried) {
    const ids = shown.filter((id) => id.startsWith(`${RING_PREFIX}${carried.lamp.id}`));
    const rings = new Map((await OBR.scene.local.getItems(ids)).map((ring) => [ring.id, { ...ring.position }]));
    current.moving = { item: carried.item.id, start: { ...carried.item.position }, lampId: carried.lamp.id, rings };
    selected = carried.lamp.id;
    hooks.onCarrierFocus(carried.item.id);
  }
  const [update, stop] = await OBR.interaction.startItemInteraction(carried ? carried.item : previewRadius(from));
  if (drag !== current) return stop();
  current.update = update as Drag["update"];
  current.stop = stop;
}

function moveDrag(to: { x: number; y: number }) {
  const current = drag;
  if (!current?.update) return;
  if (current.moving) {
    const by = delta(current, to);
    const position = shifted(current.moving.start, by);
    // Owlbear modifie l'objet avec immer : la fonction ne doit rien renvoyer.
    current.update((item) => {
      item.position = position;
    });
    hooks.onCarrierMove(current.moving.item, by, true);
    moveRings(current, by);
    return;
  }
  const r = Math.hypot(to.x - current.from.x, to.y - current.from.y);
  current.update((item) => {
    const shape = item as Item & { width: number; height: number };
    shape.width = r * 2;
    shape.height = r * 2;
  });
}

function endDrag(to: { x: number; y: number }) {
  const current = drag;
  drag = undefined;
  current?.stop?.();
  if (!current) return;
  if (!current.moving) return place(current.from, to);
  const { item, start } = current.moving;
  const by = delta(current, to);
  // La lumière reste décalée jusqu'à ce que le porteur arrive (le rendu lâche alors le décalage).
  if (!by.x && !by.y) return hooks.onCarrierMove(item, null, false);
  hooks.onCarrierMove(item, by, false);
  enqueue(async () => {
    try {
      await OBR.scene.items.updateItems([item], (items) => items.forEach((carrier) => (carrier.position = shifted(start, by))));
    } catch (error) {
      hooks.onCarrierMove(item, null, false);
      throw error;
    }
  });
}

function cancelDrag() {
  const current = drag;
  drag = undefined;
  current?.stop?.();
  if (current?.moving) {
    hooks.onCarrierMove(current.moving.item, null, false);
    enqueue(refresh);
  }
}

/** Ce que la page de fond branche sur l'outil. */
export interface LampToolHooks {
  /** Décale la lumière d'un porteur glissé ; null : plus de décalage. `held` : le geste est en cours. */
  onCarrierMove: (item: string, offset: { x: number; y: number } | null, held: boolean) => void;
  /** Le MJ a choisi la lumière de ce porteur : il va sans doute le déplacer. */
  onCarrierFocus: (item: string) => void;
}
let hooks: LampToolHooks = { onCarrierMove: () => {}, onCarrierFocus: () => {} };

export function setupLampTool(toolHooks: LampToolHooks) {
  hooks = toolHooks;
  followCarriers().catch((error) => console.error("[Tempest!]", error));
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
        if (mode === "place") clickToPlace(event.pointerPosition);
        else erase(event.pointerPosition);
        return false;
      },
      async onToolDragStart(_context, event) {
        if (mode === "place") await startDrag(event.pointerPosition);
      },
      onToolDragMove(_context, event) {
        moveDrag(event.pointerPosition);
      },
      onToolDragEnd(_context, event) {
        endDrag(event.pointerPosition);
      },
      onToolDragCancel: cancelDrag,
      onKeyDown(_context, event) {
        if (event.key === "Escape") enqueue(() => select(null));
        else if ((event.key === "Delete" || event.key === "Backspace") && selected) {
          const lampId = selected;
          enqueue(() => removeLamps([lampId]));
        }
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
