// Rendu local : suit l'état et les zones de la scène, et les réglages de ce navigateur.
// Chaque client dessine lui-même : seuls l'état et les zones circulent sur le réseau.

import OBR, { isEffect, isWall, type Item } from "@owlbear-rodeo/sdk";
import { carrierFrame } from "../carriers";
import type { CarrierShape } from "../carrier-shape";
import { CARRIER_FOCUS_CHANNEL, type CarrierFocusMessage } from "../channels";
import { carriesLamp } from "../lamp-carriers";
import { currentQuality, isMuted, onLocalChange } from "../local";
import { parseState, PLUGIN_ID, SCENE_ZONE, STATE_KEY, type TempestState } from "../state";
import { TOOL_CHANNEL, TOOL_ID, toolSettings, type ToolMessage } from "../tool/tool";
import { newZone, parseZones, zoneCost, ZONES_KEY, type Zone, type ZonesData } from "../zones";
import { BURST_CHANNEL, type BurstKind, type BurstMessage } from "../channels";
import { defaultEffect } from "../state";
import { EMPTY_FRAME, blendFrames, ease, frameOf, type Frame, type WeatherFrame } from "./frame";
import { NATURAL_TINTS } from "./shaders";
import { FLUID_KINDS, FLUIDS_KEY, newFluid, parseFluids, type Fluid, type FluidsData } from "../fluids";
import { FLUID_CHANNEL, FLUID_TOOL_ID, fluidToolSettings, type FluidToolMessage } from "../tool/fluid-tool";
import { wantedArrows, wantedFluids } from "./fluid";
import { wantedOverlay } from "./overlay";
import { lastShadowMode, planWalls, wallPairsFor, wantedPost, type Anchor } from "./post";
import { listenDevBridge } from "./dev-bridge";
import { t } from "../i18n";
import { settled } from "./settle";
import { EffectSet } from "./sync";
import { wantedWeather } from "./weather";
import { recordRebuild, shaderStats } from "./shader-stats";
import { shaderCost } from "./shader-cost";
import { wallsDisabled } from "../diagnostic/journal";
import { sameSegments, wallSegments, type WallSegment } from "../walls";
import { rememberLast } from "./wall-shadow";
import { detectDirect3D } from "./wall-sectors";

const weather = new EffectSet("météo");
const looks = new EffectSet("après-rendu");
const overlay = new EffectSet();
const fluidSet = new EffectSet("fluides");
const arrows = new EffectSet();

let fluids: FluidsData | undefined;
/** Position des objets qui portent une lumière : les lumières les suivent. */
let carriers = new Map<string, Carrier>();
/** Objets sélectionnés par ce joueur : on suit en direct la lumière qu'il s'apprête à déplacer. */
let selection: string[] = [];
/** Centre d'un porteur de lumière, sa rotation en degrés (un cône tourne avec lui), sa forme, et sa pose (voir poseOf). */
interface Carrier {
  /** Centre, où brille sa lumière. */
  x: number;
  y: number;
  /** Position de l'objet, où Owlbear accroche l'effet qui le suit (voir Anchor). */
  origin: { x: number; y: number };
  rotation: number;
  /** Forme d'une forme dessinée : sa lumière ronde part de son bord. */
  shape?: CarrierShape;
  pose: string;
}

/**
 * Porteurs que l'outil Lumières déplace, et leur décalage : leur lumière suit le pointeur avant que
 * le porteur n'arrive à sa place. `held` : le geste est en cours.
 */
const carrierMoves = new Map<string, { offset: { x: number; y: number }; held: boolean }>();

/**
 * Décale la lumière d'un porteur, le temps qu'il arrive à sa place ; null la remet en place.
 * `held` : le geste est en cours. Owlbear emmène alors déjà l'effet accroché au porteur glissé, qui
 * ne doit pas être décalé en plus.
 */
export function moveCarrierPreview(item: string, offset: { x: number; y: number } | null, held: boolean) {
  if (offset) carrierMoves.set(item, { offset, held });
  else carrierMoves.delete(item);
  render();
}

/**
 * Les joueurs ne voient pas ce que le MJ sélectionne : on leur dit quel porteur il va sans doute
 * déplacer, pour qu'ils y accrochent leur après-rendu et voient sa lumière suivre en direct.
 */
export function focusCarrierForPlayers(item: string) {
  const message: CarrierFocusMessage = { item };
  OBR.broadcast.sendMessage(CARRIER_FOCUS_CHANNEL, message, { destination: "REMOTE" }).catch(console.error);
}

/** Porteur de lumière suivi par l'après-rendu (voir Anchor dans post.ts). */
let anchorId: string | null = null;

/** Le porteur sélectionné ; sinon celui déjà suivi, s'il porte encore une lumière ; sinon le premier. */
function pickAnchor(carried: string[]) {
  const selected = selection.find((id) => carried.includes(id));
  if (selected) anchorId = selected;
  else if (!anchorId || !carried.includes(anchorId)) anchorId = carried[0] ?? null;
  return anchorId;
}
/** Outil Fluides actif chez le MJ, et coulée choisie : les chevrons du courant les suivent. */
let tracing = false;
let selectedFluid: string | null = null;

let state: TempestState | undefined;
let zones: ZonesData | undefined;
/**
 * Chaque coup de pinceau du MJ change le code des shaders de la zone, et leur compilation fige
 * l'image un instant, chez lui comme chez les joueurs. La météo et l'après-rendu attendent donc
 * qu'il cesse de peindre : une seule compilation pour une série de traits. La surimpression du MJ
 * suit chaque trait.
 */
const ZONE_SETTLE_MS = 500;
const drawnZones = settled<ZonesData | undefined>(ZONE_SETTLE_MS, () => render());
/**
 * Murs natifs de la scène, recréés chez chaque client par Smoke & Spectre! ou Dynamic Fog (voir
 * walls.ts). Ouvrir une porte change le code de l'ombre : on attend que les murs se posent, pour
 * une seule compilation.
 */
const WALL_SETTLE_MS = 300;
let seenWalls: WallSegment[] = [];
const drawnWalls = settled<WallSegment[]>(WALL_SETTLE_MS, () => render());
/**
 * Brouillard d'Owlbear : sa couleur, et s'il couvre quelque chose (rempli, ou des formes sur son
 * calque). Chez un joueur, aucune lumière ne paraît dessus (voir Sight dans post.ts).
 */
let fogColor: string | null = null;
let fogFilled = false;
let fogShapes = false;
/** Couleur du brouillard en #rrggbb ; une autre écriture coupe la détection plutôt que de la fausser. */
const opaqueHex = (color: string) => (/^#[0-9a-f]{6}/i.test(color) ? color.slice(0, 7) : null);
/** Murs d'essai ajoutés en dev par tempestBenchWalls (voir benchWalls). */
let benchSegments: WallSegment[] = [];
/** Version d'essai : l'ombre des murs coupée depuis le panneau. */
const NO_WALLS: WallSegment[] = [];
/** Fluides d'essai ajoutés en dev, jamais enregistrés dans la scène (voir benchFluids). */
let benchedFluids: Fluid[] = [];
/** Zone d'essai ajoutée en dev, jamais enregistrée dans la scène (voir benchZone). */
let benchedZone: Zone | null = null;
/** Le MJ a été prévenu que des murs sont laissés de côté ; il le sera de nouveau s'ils redeviennent tous testés puis débordent. */
let warnedWallsCut = false;
/** La même liste d'une image à l'autre : l'ombre n'est refaite que si les murs changent. */
const wallsWithBench = rememberLast((walls: WallSegment[], bench: WallSegment[]) => (bench.length ? [...walls, ...bench] : walls));
/** Direct3D : ombres par secteurs (voir wall-sectors.ts). En dev, `sectors` du pont l'impose. */
let direct3D: boolean | undefined;
const sectorsHere = () => (direct3D ??= detectDirect3D());
let isGM = false;
/** Dev seulement : le MJ voit le rendu d'un joueur (avec « Voir comme » de Smoke), voir dev-bridge.ts. */
let renderAsPlayer = false;
/** Rendu de MJ : surimpressions, et brouillard qui ne cache rien. */
const rendersAsGM = () => isGM && !renderAsPlayer;
/** Outil de peinture actif chez le MJ, et zone choisie : la surimpression les suit. */
let painting = false;
let selectedZone: string | null = null;
let unit = 150;

/** Une image toutes les 40 ms pendant une transition : fluide, sans charger Owlbear. */
const TRANSITION_STEP_MS = 40;

/** Image affichée en dernier : une nouvelle transition part de là, même au milieu d'une autre. */
let shown: Frame = EMPTY_FRAME;
/** Transition en cours : elle va de `from` vers l'état actuel, qui peut encore bouger en route. */
let transition: { from: Frame; start: number; end: number } | undefined;
/** Dernier changement doux vu : un nouveau lance une transition. */
let lastSmooth: string | undefined;
let tick: ReturnType<typeof setTimeout> | undefined;

// --- Effets ponctuels ------------------------------------------------------------------------

/** Durée de chaque effet, en secondes. */
const BURST_DURATION: Record<BurstKind, number> = { lightning: 0.9, gust: 3, quake: 1.6 };
let bursts: { kind: BurstKind; start: number }[] = [];

const bump = (t: number, at: number, width: number) => Math.exp(-(((t - at) / width) ** 2));

/** Éclat d'un éclair, secousse de la carte, et coup de vent à ajouter à la météo. */
function currentBursts(now: number, scene: TempestState | undefined) {
  bursts = bursts.filter((burst) => (now - burst.start) / 1000 < BURST_DURATION[burst.kind]);
  let flash = 0;
  const shake = { x: 0, y: 0 };
  const extra: WeatherFrame[] = [];
  for (const burst of bursts) {
    const t = (now - burst.start) / 1000;
    if (burst.kind === "lightning") flash = Math.max(flash, bump(t, 0.05, 0.04), 0.7 * bump(t, 0.28, 0.06), 0.35 * bump(t, 0.5, 0.08));
    else if (burst.kind === "quake") {
      const amplitude = unit * 0.12 * (1 - t / BURST_DURATION.quake) ** 2;
      const angle = Math.random() * Math.PI * 2;
      shake.x += Math.cos(angle) * amplitude;
      shake.y += Math.sin(angle) * amplitude;
    } else {
      // Le coup de vent suit la météo de la scène, s'il y en a une.
      const along = scene?.weather.find((effect) => effect.enabled && effect.zone === "scene")?.direction ?? 90;
      const fade = Math.min(1, t / 0.4) * (1 - Math.max(0, (t - 2.2) / 0.8));
      const wind = defaultEffect("wind", "scene", "rafale");
      extra.push({
        id: `rafale-${burst.start}`,
        kind: "wind",
        zone: "scene",
        direction: along,
        speed: 2.6,
        scale: 1,
        turbulence: 0.4,
        intensity: 0.85,
        opacity: Math.max(0, fade),
        tint: NATURAL_TINTS.wind,
        gusts: 0.8,
        variety: 0.5,
        patches: 0.5,
        options: { ...wind.options, debris: 0.8 },
        natural: true,
      });
    }
  }
  return { flash, shake, extra };
}

/** L'état vient de changer : un changement doux part de ce qui est affiché. */
function follow(next: TempestState) {
  if (lastSmooth !== undefined && next.smooth !== lastSmooth && next.transition > 0) {
    const now = performance.now();
    transition = { from: shown, start: now, end: now + next.transition * 1000 };
  }
  lastSmooth = next.smooth;
}

/** Les mises à jour s'enchaînent dans l'ordre ; si plusieurs arrivent pendant ce temps, seule la dernière compte. */
let running: Promise<void> | null = null;
let again = false;

async function apply() {
  const on = Boolean(state && zones && !isMuted());
  const zoneList = [...(drawnZones.get()?.zones ?? []), ...(benchedZone ? [benchedZone] : [])];
  const drawnState = on && benchedZone ? withBenchZone(state!, benchedZone.id) : state;
  const target = on ? frameOf(drawnState!, new Set(zoneList.map((zone) => zone.id))) : EMPTY_FRAME;
  let frame = target;
  if (transition) {
    const t = (performance.now() - transition.start) / (transition.end - transition.start);
    if (t >= 1) transition = undefined;
    else frame = blendFrames(transition.from, target, ease(t));
  }
  shown = frame;
  const burst = currentBursts(performance.now(), state);
  if (!isMuted() && burst.extra.length) frame = { ...frame, weather: [...frame.weather, ...burst.extra] };
  const cartoon = state?.style === "cartoon";
  await weather.sync(wantedWeather(frame.weather, zoneList, currentQuality(), unit, cartoon));
  const carriedLamps = on ? state!.lamps.filter((lamp) => lamp.enabled && (!lamp.item || carriers.has(lamp.item))) : [];
  const anchorItem = pickAnchor([...new Set(carriedLamps.flatMap((lamp) => (lamp.item ? [lamp.item] : [])))]);
  const lamps = carriedLamps.map((lamp) => {
    if (!lamp.item) return lamp;
    const at = carriers.get(lamp.item)!;
    const move = carrierMoves.get(lamp.item);
    const offset = !move || (move.held && lamp.item === anchorItem) ? { x: 0, y: 0 } : move.offset;
    return {
      ...lamp,
      x: at.x + offset.x,
      y: at.y + offset.y,
      rotation: at.rotation,
      ...(move?.held ? { heldAt: { x: at.x + move.offset.x, y: at.y + move.offset.y } } : {}),
      ...(lamp.shape === "circle" && at.shape ? { carrierShape: at.shape } : {}),
    };
  });
  const idle = { flash: 0, shake: { x: 0, y: 0 } };
  const walls = import.meta.env.MODE === "debug" && wallsDisabled() ? NO_WALLS : wallsWithBench(drawnWalls.get() ?? [], benchSegments);
  const anchorAt = anchorItem ? carriers.get(anchorItem) : undefined;
  // Owlbear donne la taille de l'écran en pixels CSS ; l'après-rendu compte en pixels physiques.
  const screenInPixels = async () => ({ x: (await OBR.viewport.getWidth()) * devicePixelRatio, y: (await OBR.viewport.getHeight()) * devicePixelRatio });
  const anchor: Anchor | null =
    anchorItem && anchorAt ? { item: anchorItem, x: anchorAt.origin.x, y: anchorAt.origin.y, pose: anchorAt.pose, screen: await screenInPixels() } : null;
  await looks.sync(
    wantedPost(
      frame,
      zoneList,
      currentQuality(),
      unit,
      lamps,
      on && !state!.paused ? fluids?.fluids ?? [] : [],
      isMuted() ? idle : { flash: burst.flash, shake: burst.shake },
      anchor,
      { walls, fogColor: !rendersAsGM() && (fogFilled || fogShapes) ? fogColor : null, sectors: sectorsHere() },
    ),
  );
  // Par secteurs, aucun mur n'est laissé de côté.
  const { cut } = sectorsHere() ? { cut: false } : planWalls(walls, lamps, unit, wallPairsFor(currentQuality()));
  if (isGM && cut && !warnedWallsCut) OBR.notification.show(t("walls.cut"), "WARNING");
  warnedWallsCut = cut;
  await overlay.sync(rendersAsGM() ? wantedOverlay(zones?.zones ?? [], selectedZone, painting, unit) : []);
  const fluidList = [...(fluids?.fluids ?? []), ...benchedFluids];
  await fluidSet.sync(on && !state!.paused ? wantedFluids(fluidList, currentQuality(), unit, 1, cartoon) : []);
  await arrows.sync(rendersAsGM() && tracing ? wantedArrows(fluidList, selectedFluid, unit) : []);
}

function render() {
  if (running) {
    again = true;
    return;
  }
  running = apply()
    .catch((error) => console.error("[Tempest!] rendu impossible", error))
    .finally(() => {
      running = null;
      clearTimeout(tick);
      // Transition ou effet ponctuel : 25 images par seconde. Heure qui avance : une par seconde.
      const clockRunning = state?.looks.some((look) => look.time.enabled && look.time.pace > 0);
      tick = transition || bursts.length ? setTimeout(render, TRANSITION_STEP_MS) : clockRunning ? setTimeout(render, 1000) : undefined;
      if (again) {
        again = false;
        render();
      }
    });
}

/**
 * Taille et rotation d'un porteur. Owlbear décale l'effet attaché quand son porteur grandit ou
 * tourne : l'effet est alors recréé (voir WantedEffect.attach).
 */
const poseOf = (item: Item) => `${item.scale.x}x${item.scale.y}@${item.rotation}`;

/** Le brouillard couvre-t-il quelque chose ? Renvoie true s'il vient d'apparaître ou de disparaître. */
function followFogShapes(items: Item[]) {
  const next = items.some((item) => item.layer === "FOG");
  const changed = next !== fogShapes;
  fogShapes = next;
  return changed;
}

/** Les murs locaux ont peut-être changé : Owlbear prévient de chaque objet local, les nôtres compris. */
function followWalls(items: Item[]) {
  const next = wallSegments(items.filter(isWall));
  if (sameSegments(next, seenWalls)) return;
  seenWalls = next;
  drawnWalls.later(next);
}

/**
 * Dev seulement : `tempestBenchWalls(n)` ajoute n murs au hasard autour des lumières, pour mesurer
 * ce que coûtent les ombres ; `tempestBenchWalls(0)` les retire.
 */
function benchWalls(count: number) {
  const lamps = state?.lamps ?? [];
  const placed = lamps.map((lamp) => (lamp.item ? carriers.get(lamp.item) : lamp)).filter((at) => at !== undefined);
  const center = placed.length ? { x: placed.reduce((sum, at) => sum + at.x, 0) / placed.length, y: placed.reduce((sum, at) => sum + at.y, 0) / placed.length } : { x: 0, y: 0 };
  const span = unit * 20;
  const randomWall = (): WallSegment => {
    const ax = center.x + (Math.random() - 0.5) * span;
    const ay = center.y + (Math.random() - 0.5) * span;
    const turn = Math.random() * Math.PI * 2;
    const length = unit * (0.5 + Math.random() * 1.5);
    return { ax: Math.round(ax), ay: Math.round(ay), bx: Math.round(ax + Math.cos(turn) * length), by: Math.round(ay + Math.sin(turn) * length), oneSided: false };
  };
  benchSegments = Array.from({ length: count }, randomWall);
  console.log(`[Tempest!] ${count} murs d'essai autour de (${Math.round(center.x)}, ${Math.round(center.y)})`);
  render();
}

/** Dev seulement : une coulée de chaque type, avec une branche, sous le point (x, y) ; `segments` à 0 les retire. */
function benchFluids(segments: number, x: number, y: number) {
  const wave = (count: number, top: number, from = 0) => Array.from({ length: count + 1 }, (_, i) => [Math.round(x + (from + i) * unit * 0.5), Math.round(top + Math.sin((from + i) * 0.8) * unit * 0.25)]).flat();
  benchedFluids = segments
    ? FLUID_KINDS.map((kind, k) => {
        const top = y + k * unit * 2;
        const branch = [...wave(1, top, 3).slice(0, 2), Math.round(x + unit * 3), Math.round(top + unit * 0.8), Math.round(x + unit * 5), Math.round(top + unit * 0.9)];
        return { ...newFluid(kind, "essai", `essai-${kind}`), strokes: [{ r: unit * 0.5, p: wave(segments, top) }, ...(kind === "water" || kind === "lava" ? [{ r: unit * 0.3, p: branch }] : [])] };
      })
    : [];
  render();
}

/** Dev seulement : une zone de `count` segments autour du centre donné, avec sa pluie et son ambiance ; 0 la retire. */
function benchZone(count: number, x = 0, y = 0) {
  if (!count) benchedZone = null;
  else {
    benchedZone = { ...newZone("essai", [], "essai"), feather: 0.5 };
    while (zoneCost(benchedZone) < count) {
      const p = [x + (Math.random() - 0.5) * unit * 60, y + (Math.random() - 0.5) * unit * 40];
      for (let i = 0; i < 12; i++) p.push(p[p.length - 2] + (Math.random() - 0.5) * unit * 4, p[p.length - 2] + (Math.random() - 0.5) * unit * 4);
      benchedZone.shapes.push({ t: "b", r: unit / 2, p: p.map(Math.round) });
    }
  }
  render();
}

/** L'état de la scène, plus la pluie et l'ambiance de la zone d'essai. */
function withBenchZone(scene: TempestState, zone: string): TempestState {
  const look = structuredClone(scene.looks[0]);
  return { ...scene, weather: [...scene.weather, defaultEffect("rain", zone, "essai")], looks: [...scene.looks, { ...look, zone, time: { ...look.time, enabled: true, hour: 18 } }] };
}

/** Garde le centre des objets porteurs ; redessine seulement si l'un d'eux a bougé. */
async function trackCarriers(items: Item[]) {
  const carried = items.filter(carriesLamp);
  const frames = await Promise.all(carried.map(carrierFrame));
  const next = new Map<string, Carrier>(carried.map((item, i) => [item.id, { ...frames[i], origin: { ...item.position }, rotation: item.rotation, pose: poseOf(item) }]));
  const moved = [...next].filter(([id, at]) => carriers.get(id)?.x !== at.x || carriers.get(id)?.y !== at.y).map(([id]) => id);
  const reshaped = (id: string, at: Carrier) => {
    const before = carriers.get(id);
    return before?.pose !== at.pose || JSON.stringify(before.shape) !== JSON.stringify(at.shape);
  };
  const changed = next.size !== carriers.size || moved.length > 0 || [...next].some(([id, at]) => reshaped(id, at));
  // Le porteur déplacé par l'outil est arrivé : sa lumière n'a plus besoin d'être décalée.
  moved.forEach((id) => carrierMoves.delete(id));
  carriers = next;
  return changed;
}

export async function startRenderer() {
  isGM = (await OBR.player.getRole()) === "GM";
  /** La scène était prête au dernier chargement : ses objets locaux, nos effets compris, sont encore là. */
  let wasReady = false;
  const load = async () => {
    const ready = await OBR.scene.isReady();
    // La scène a changé ou s'est rechargée : ses objets locaux ont disparu avec elle. Un second
    // chargement de la même scène (au démarrage, Owlbear annonce aussi qu'elle est prête) les garde.
    if (!ready || !wasReady) {
      weather.forget();
      looks.forget();
      overlay.forget();
      fluidSet.forget();
      arrows.forget();
    }
    wasReady = ready;
    // Scène ouverte ou rechargée : elle s'affiche telle quelle, sans transition.
    shown = EMPTY_FRAME;
    transition = undefined;
    lastSmooth = undefined;
    if (!ready) {
      state = undefined;
      zones = undefined;
      drawnZones.now(undefined);
      seenWalls = [];
      drawnWalls.now([]);
      return;
    }
    const metadata = await OBR.scene.getMetadata();
    state = parseState(metadata[STATE_KEY]);
    lastSmooth = state.smooth;
    zones = parseZones(metadata[ZONES_KEY]);
    drawnZones.now(zones);
    fluids = parseFluids(metadata[FLUIDS_KEY]);
    const items = await OBR.scene.items.getItems();
    await trackCarriers(items);
    followFogShapes(items);
    fogColor = opaqueHex(await OBR.scene.fog.getColor());
    fogFilled = await OBR.scene.fog.getFilled();
    seenWalls = wallSegments(await OBR.scene.local.getItems(isWall));
    drawnWalls.now(seenWalls);
    unit = await OBR.scene.grid.getDpi();
    render();
  };
  OBR.scene.onReadyChange(() => load().catch(console.error));
  // Un porteur de lumière sélectionné devient celui que l'après-rendu suit, avant qu'on le déplace.
  selection = (await OBR.player.getSelection()) ?? [];
  OBR.player.onChange((player) => {
    const next = player.selection ?? [];
    if (next.join() === selection.join()) return;
    selection = next;
    const focus = next.find((id) => carriers.has(id) && id !== anchorId);
    if (!focus) return;
    render();
    if (isGM) focusCarrierForPlayers(focus);
  });
  if (!isGM)
    OBR.broadcast.onMessage(CARRIER_FOCUS_CHANNEL, ({ data }) => {
      const { item } = data as CarrierFocusMessage;
      if (item === anchorId || !carriers.has(item)) return;
      anchorId = item;
      render();
    });
  OBR.scene.local.onChange(followWalls);
  if (import.meta.env.MODE === "debug") {
    const { startRecorder } = await import("../diagnostic/recorder");
    startRecorder(
      () => ({
        gm: isGM,
        muted: isMuted(),
        walls: drawnWalls.get()?.length ?? 0,
        wallShadows: wallsDisabled() ? "off" : lastShadowMode,
        lamps: state?.lamps.filter((lamp) => lamp.enabled).map((lamp) => `${lamp.shape}/${lamp.radius}${lamp.walls ? "/walls" : ""}${lamp.zone === SCENE_ZONE ? "" : "/zone"}`),
        zoneSegments: drawnZones.get()?.zones.map(zoneCost),
        weather: state?.weather.filter((effect) => effect.enabled).map((effect) => `${effect.kind}${effect.zone === SCENE_ZONE ? "" : "/zone"}`),
        moods: state?.looks.length,
        fluidSegments: fluids?.fluids.filter((fluid) => fluid.enabled).map((fluid) => `${fluid.kind}:${fluid.strokes.reduce((sum, stroke) => sum + stroke.p.length / 2, 0)}`),
        fog: fogFilled || fogShapes,
      }),
      render,
    );
  }
  if (import.meta.env.DEV) {
    EffectSet.observer = recordRebuild;
    Object.assign(globalThis, { tempestBenchWalls: benchWalls, tempestShaderStats: shaderStats });
    listenDevBridge({ bench: (n) => benchWalls(Number(n)), benchZone: (n, x, y) => benchZone(Number(n), Number(x ?? 0), Number(y ?? 0)),
      cost: () => looks.shaders().map((sksl) => shaderCost(sksl).total), weatherCost: () => weather.shaders().map((sksl) => shaderCost(sksl).total), walls: () => ({ seen: seenWalls.length, drawn: drawnWalls.get()?.length ?? 0, lamps: state?.lamps.length ?? 0 }),
      layers: async () => {
        const count = (items: Item[]) => {
          const out: Record<string, number> = {};
          for (const item of items) {
            if (item.id.startsWith(PLUGIN_ID)) continue;
            const key = `${item.layer}/${item.type}${isEffect(item) ? `/${item.effectType}/${item.blendMode}` : ""}`;
            out[key] = (out[key] ?? 0) + 1;
          }
          return out;
        };
        return { local: count(await OBR.scene.local.getItems()), shared: count(await OBR.scene.items.getItems()) };
      },
      benchFluids: (n, x, y) => benchFluids(Number(n), Number(x ?? 0), Number(y ?? 0)),
      lampAt: () => { const lamp = state?.lamps[0]; return lamp && (lamp.item ? carriers.get(lamp.item) : lamp); },
      sectors: (on) => {
        direct3D = Boolean(on);
        render();
        return direct3D;
      },
      asPlayer: (on) => {
        renderAsPlayer = Boolean(on);
        render();
        return renderAsPlayer;
      },
      state: () => ({ isGM, renderAsPlayer, fogColor, fogFilled, fogShapes, paused: state?.paused, looks: state?.looks, weather: state?.weather.map((w) => ({ kind: w.kind, zone: w.zone, enabled: w.enabled })), zones: zones?.zones.map((z) => ({ id: z.id, name: z.name, feather: z.feather })) }),
    });
  }
  OBR.scene.fog.onChange((fog) => {
    fogColor = opaqueHex(fog.style.color);
    fogFilled = fog.filled;
    render();
  });
  OBR.scene.items.onChange((items) => {
    const fogChanged = followFogShapes(items);
    trackCarriers(items)
      .then((changed) => (changed || fogChanged) && render())
      .catch((error) => console.error("[Tempest!] lumières", error));
  });
  OBR.scene.onMetadataChange((metadata) => {
    state = parseState(metadata[STATE_KEY]);
    follow(state);
    const nextZones = parseZones(metadata[ZONES_KEY]);
    // Des zones pas encore dessinées (scène qui s'ouvre) sont prises tout de suite : attendre ferait
    // compiler l'après-rendu une fois sans elles, puis une fois avec.
    if (drawnZones.get() === undefined) drawnZones.now(nextZones);
    else if (JSON.stringify(nextZones) !== JSON.stringify(zones)) drawnZones.later(nextZones);
    zones = nextZones;
    fluids = parseFluids(metadata[FLUIDS_KEY]);
    render();
  });
  // Une grille changée change la taille des gouttes et des fondus.
  OBR.scene.grid.onChange(async () => {
    unit = await OBR.scene.grid.getDpi();
    render();
  });
  onLocalChange(render);
  OBR.broadcast.onMessage(BURST_CHANNEL, ({ data }) => {
    bursts.push({ kind: (data as BurstMessage).kind, start: performance.now() });
    render();
  });
  if (isGM) {
    painting = (await OBR.tool.getActiveTool()) === TOOL_ID;
    selectedZone = (await toolSettings()).zone;
    tracing = (await OBR.tool.getActiveTool()) === FLUID_TOOL_ID;
    selectedFluid = (await fluidToolSettings()).fluid;
    OBR.tool.onToolChange((id) => {
      painting = id === TOOL_ID;
      tracing = id === FLUID_TOOL_ID;
      render();
    });
    OBR.broadcast.onMessage(FLUID_CHANNEL, ({ data }) => {
      const message = data as FluidToolMessage;
      if (message.type === "selection") {
        selectedFluid = message.fluid;
        render();
      }
    });
    OBR.broadcast.onMessage(TOOL_CHANNEL, ({ data }) => {
      const message = data as ToolMessage;
      if (message.type === "selection") {
        selectedZone = message.zone;
        render();
      }
    });
  }
  await load();
}
