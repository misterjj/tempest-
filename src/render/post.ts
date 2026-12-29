// Après-rendu : brumes de chaleur, heure du jour et filtres, en un seul effet pour toute la scène
// (voir postSksl). L'ambiance de la scène s'arrête là où une zone a la sienne : les deux ne
// s'empilent pas. Pendant une transition, la scène se retire d'une zone au rythme où l'ambiance
// de la zone y apparaît (et l'inverse).

import { PARTICLE_FACTOR, type Quality } from "../local";
import { FILTER_KINDS, PLUGIN_ID, SCENE_ZONE, type Lamp } from "../state";
import type { Fluid } from "../fluids";
import { rgb } from "./frame";
import { coarsenessFor, maskBudget, zoneStrokes, type Zone } from "../zones";
import { NEUTRAL_LIGHT, type Frame } from "./frame";
import { maskFunction } from "./mask";
import { HEAT_UNIFORMS, maskValue, postSksl, type PostHeat, type PostLook } from "./shaders";
import type { WantedEffect } from "./sync";
import type { CarrierShape } from "../carrier-shape";
import { wallsPerSource, type WallSegment, type WallSource } from "../walls";
import { fewerSectors, sectorCode, sectorHelpers, sectorLimit, sectorsAround, sectorSlots, sectorUniforms } from "./wall-sectors";
import { liveCode, liveSlots, liveUniforms, liveWalls } from "./wall-live";
import { detectUniformWalls, PENUMBRA, rememberLast, slotsFor, UNIFORM_WALLS, WALL_NEAR, WALL_PAIRS, WALL_PAIRS_LOW, wallFunction, wallHelpers, wallReach, wallSlotCode, wallSlotUniforms } from "./wall-shadow";

export const POST_ID = `${PLUGIN_ID}/apres-rendu`;

/**
 * Lumière placée : sa position vient de l'objet qui la porte, comme sa rotation (en degrés), et
 * pour une lumière ronde portée par une forme dessinée, la forme d'où elle part. `heldAt` : l'outil
 * Lumières la tient, et voici où elle est (x et y restent en arrière quand Owlbear emmène l'effet).
 */
export type PlacedLamp = Lamp & { x: number; y: number; rotation?: number; carrierShape?: CarrierShape; heldAt?: { x: number; y: number } };

/** Axes du cadre d'une forme porteuse (tournés avec elle, `rotation` en degrés) et ses demi-côtés. */
export function boxOf(rotation: number, { halfWidth, halfHeight }: CarrierShape) {
  const turn = (rotation * Math.PI) / 180;
  return {
    u: { x: Math.cos(turn), y: Math.sin(turn), z: halfWidth },
    v: { x: -Math.sin(turn), y: Math.cos(turn), z: halfHeight },
  };
}

/**
 * Axe d'un cône et cosinus de ses bords (net, puis estompé). Il part du haut de son porteur
 * (y vers le bas), tourné avec lui puis de `aim`, dans le sens des aiguilles d'une montre.
 */
export function coneOf(lamp: Pick<PlacedLamp, "rotation" | "aim" | "spread">) {
  const turn = (((lamp.rotation ?? 0) + lamp.aim) * Math.PI) / 180;
  const half = (lamp.spread * Math.PI) / 360;
  const soft = Math.min(Math.PI / 22, half * 0.5);
  return {
    axis: { x: Math.sin(turn), y: -Math.cos(turn) },
    sharp: Math.cos(Math.max(half - soft, 0)),
    faded: Math.cos(Math.min(half + soft, Math.PI)),
  };
}

const f = (value: number) => {
  const text = (Math.round(value * 10) / 10).toString();
  return text.includes(".") ? text : `${text}.0`;
};

/**
 * Lueur des coulées de lave : elles éclairent ce qui les entoure (réglage Lueur), et la nuit ne
 * les éteint pas. Code SkSL ajouté à lightAt ; réglages lavaGlow<i> et lavaColor<i>.
 */
function lavaGlowCode(lavas: Fluid[], unit: number) {
  return lavas
    .map((lava, i) => {
      const segments = lava.strokes.flatMap((stroke) => {
        const p = stroke.p.length >= 4 ? stroke.p : [stroke.p[0], stroke.p[1], stroke.p[0] + 1, stroke.p[1]];
        const out: string[] = [];
        for (let k = 2; k < p.length; k += 2) out.push(`d = min(d, capsule(p, vec2(${f(p[k - 2])}, ${f(p[k - 1])}), vec2(${f(p[k])}, ${f(p[k + 1])}), ${f(stroke.r)}));`);
        return out;
      });
      const xs = lava.strokes.flatMap((stroke) => stroke.p.filter((_, k) => k % 2 === 0).flatMap((x) => [x - stroke.r, x + stroke.r]));
      const ys = lava.strokes.flatMap((stroke) => stroke.p.filter((_, k) => k % 2 === 1).flatMap((y) => [y - stroke.r, y + stroke.r]));
      const reach = unit * 3;
      return `  if (lavaGlow${i} > 0.0 && p.x > ${f(Math.min(...xs) - reach)} && p.y > ${f(Math.min(...ys) - reach)} && p.x < ${f(Math.max(...xs) + reach)} && p.y < ${f(Math.max(...ys) + reach)}) {
    float d = 1e5;
    ${segments.join("\n    ")}
    float a = (1.0 - smoothstep(-unit * 0.3, unit * (0.5 + 2.5 * lavaGlow${i}), d)) * (0.55 + 0.45 * lavaGlow${i});
    if (a > 0.001) a *= lavaSeen(p, lavaColor${i}, unit * (0.8 + 2.5 * lavaGlow${i}));
    col += lavaColor${i} * a;
    amount = 1.0 - (1.0 - amount) * (1.0 - a);
  }`;
    })
    .join("\n");
}

/**
 * Seule la lave qu'on voit éclaire : une carte posée par-dessus (calque Notes, par exemple) la
 * cache, et la lave cachée n'éclaire pas la roche peinte au-dessus. On regarde la scène en quelques
 * points autour de p et on y cherche la couleur de la lave (sa teinte, pas sa luminosité : la roche
 * brune est peu saturée). La lave d'une couleur grise se reconnaît à sa clarté.
 */
const LAVA_SEEN = `
float lavaHot(vec2 q, vec3 tint) {
  half4 s = scene.eval((vec3(q, 1.0) * view).xy);
  if (s.a < 0.01) return 0.0;
  vec3 c = vec3(s.rgb) / float(s.a);
  vec3 want = tint - (tint.r + tint.g + tint.b) / 3.0;
  if (length(want) < 0.05) return smoothstep(0.55, 0.85, dot(c, vec3(0.299, 0.587, 0.114))) * float(s.a);
  float match = dot(c - (c.r + c.g + c.b) / 3.0, normalize(want));
  return smoothstep(0.12, 0.3, match) * float(s.a);
}
float lavaSeen(vec2 p, vec3 tint, float reach) {
  float sum = lavaHot(p, tint) * 4.0;
  float weight = 4.0;
  for (int i = 0; i < 16; i++) {
    float k = sqrt((float(i) + 0.5) / 16.0);
    float ang = float(i) * 2.39996;
    float w = 1.0 - 0.7 * k;
    sum += lavaHot(p + vec2(cos(ang), sin(ang)) * k * reach, tint) * w;
    weight += w;
  }
  return clamp(sum / weight * 2.5, 0.0, 1.0);
}
`;

/**
 * Objet que l'après-rendu suit : il lui est attaché, et Owlbear le déplace avec lui, même
 * pendant un glisser (sinon, la position d'un objet ne change qu'au lâcher). Ses lumières
 * suivent alors en direct ; `screen` : taille de la vue, que l'effet attaché ne connaît pas.
 */
export interface Anchor {
  item: string;
  /**
   * Position de l'objet (pour une forme, son coin haut gauche) : Owlbear y accroche l'effet. Les
   * lumières se placent par rapport à elle, pas au centre : une forme redimensionnée change de
   * centre sans que l'effet bouge.
   */
  x: number;
  y: number;
  /** Taille et rotation du porteur : l'effet est recréé quand elles changent. */
  pose: string;
  /** Taille de l'écran en pixels physiques, l'unité de `view` : la vignette s'y centre. */
  screen: { x: number; y: number };
}

/**
 * Demi-côté du carré de l'effet attaché, en unités de carte : il doit couvrir toute la vue,
 * où que soit l'objet.
 */
export const ANCHOR_HALF = 50000;

/** Ordre de l'après-rendu dans son calque : au-dessus de ce que les autres extensions y posent. */
const POST_Z = 1_000_000;

/** Distance du centre d'une lumière au plus loin qu'elle éclaire : sa portée, plus le contour d'une forme porteuse. */
const reachFromCenter = (lamp: PlacedLamp, unit: number) =>
  lamp.radius * unit + (lamp.carrierShape ? Math.hypot(lamp.carrierShape.halfWidth, lamp.carrierShape.halfHeight) : 0);

/**
 * Murs que teste chaque lumière, refaits seulement quand les murs ou les lumières changent (voir
 * wallsPerSource). Une lumière y compte à la case près, sa portée élargie d'une case : portée par
 * un pion, elle ne change de murs, donc ne recompile, qu'en changeant de case.
 */
const wallPlan = rememberLast(wallsPerSource, (segments, sources, pairs, shared) => [segments, pairs, shared, sources.map(({ x, y, reach }) => `${x},${y},${reach}`).join(";")]);

/** Paires lumière × mur au plus, selon la qualité choisie sur ce navigateur. */
export const wallPairsFor = (quality: Quality) => (quality === "low" ? WALL_PAIRS_LOW : WALL_PAIRS);

/** Les murs de chaque lumière de `lamps` que les murs arrêtent, dans l'ordre de `blocked`. */
export function planWalls(walls: WallSegment[], lamps: PlacedLamp[], unit: number, pairs = WALL_PAIRS) {
  const blocked = walls.length ? lamps.filter((lamp) => lamp.walls) : [];
  const sources = blocked.map(
    (lamp): WallSource => ({ cell: unit, near: WALL_NEAR * unit, x: Math.round(lamp.x / unit) * unit, y: Math.round(lamp.y / unit) * unit, reach: wallReach(reachFromCenter(lamp, unit), unit) + unit }),
  );
  // Le partage laisse un cinquième des paires aux places de réglages : une porte ou une lumière
  // qui bouge allonge une liste sans dépasser ses places, donc sans recompiler (voir shadowsOf).
  return { blocked, sources, ...wallPlan(walls, sources, Math.floor(pairs * PLANNED_SHARE), Math.floor(pairs * SHARED_SHARE)) };
}

/** Code des ombres : une fonction par liste de murs (une seule tant que toutes testent tous les murs). */
const wallCode = rememberLast(
  (lists: WallSegment[][], reaches: number[], hard: boolean, unit: number) =>
    wallHelpers(hard, unit) + lists.map((list, i) => wallFunction(`wallsAt${i}`, list, reaches[i])).join(""),
  (lists, reaches, hard, unit) => [hard, unit, reaches.join(","), ...lists],
);

/** Part des paires sous laquelle toutes les lumières testent tous les murs, sans trier ceux qu'elles voient. */
const SHARED_SHARE = 0.6;

/** Part des paires partagée entre les murs des lumières ; le reste sert de réserve aux places. */
const PLANNED_SHARE = 0.8;

/** Places de murs en réglages sur ce GPU, lues une fois (voir uniformWallsFor). */
let uniformWalls: number | undefined;
const uniformWallsHere = () => (uniformWalls ??= typeof document === "undefined" ? UNIFORM_WALLS : detectUniformWalls());

/** Dev : comment les ombres du dernier rendu ont été écrites (voir dev-bridge.ts). */
export let lastShadowMode: { mode: "code" | "uniforms" | "sectors"; walls: number[]; slots: number[]; total: number; tested: number } | null = null;

/** Places de chaque liste de murs au dernier rendu : gardées tant qu'elles suffisent (voir slotsFor). */
let slotMemory: number[] = [];

/**
 * Code et réglages des ombres. Tant que les places tiennent dans les réglages et dans le compte de
 * Skia, les murs sont des réglages : une porte ne recompile rien. Sinon, ils sont écrits dans le code.
 */
function shadowsOf(distinct: WallSegment[][], lists: WallSegment[][], reaches: number[], hard: boolean, unit: number, pairs: number) {
  if (!distinct.length) return { shadows: "", wallUniforms: [] };
  const testedWith = (slots: number[]) => lists.reduce((sum, list) => sum + (list.length ? slots[distinct.indexOf(list)] : 0), 0);
  let slots = distinct.map((list, i) => slotsFor(list.length, slotMemory[i]));
  if (testedWith(slots) > pairs) {
    // Avec leur marge habituelle, les places débordent du compte de Skia : wallsPerSource a coupé
    // les listes. Les places d'avant sont gardées tant que chaque liste y tient ; sinon chacune
    // reçoit sa juste taille et une part égale de ce qui reste, en réserve pour la suite.
    const kept = slotMemory.length === distinct.length && distinct.every((list, i) => list.length <= slotMemory[i]) && testedWith(slotMemory) <= pairs;
    if (kept) slots = slotMemory;
    else {
      const exact = distinct.map((list) => Math.max(2, list.length + (list.length % 2)));
      const spare = Math.max(0, pairs - testedWith(exact));
      const extra = Math.floor(spare / distinct.length / 2) * 2;
      slots = exact.map((count) => count + extra);
    }
  }
  const total = slots.reduce((sum, count) => sum + count, 0);
  const tested = testedWith(slots);
  // L'arrondi au pair ajoute au plus une place par liste.
  if (total > uniformWallsHere() || tested > pairs + distinct.length) {
    slotMemory = [];
    lastShadowMode = { mode: "code", walls: distinct.map((list) => list.length), slots, total, tested };
    return { shadows: wallCode(distinct, reaches, hard, unit), wallUniforms: [] };
  }
  slotMemory = slots;
  lastShadowMode = { mode: "uniforms", walls: distinct.map((list) => list.length), slots, total, tested };
  return {
    shadows: slotCode(slots, hard, unit),
    wallUniforms: distinct.flatMap((list, i) => wallSlotUniforms(i, list, slots[i], reaches[i])),
  };
}

/** Places de secteurs au plus, toutes lumières comprises. */
const SECTOR_TOTAL = { high: 512, low: 256 };
let sectorMemory: number[] = [];
/** Secteurs par lumière, refaits quand elle bouge ou que les murs changent. */
const sectorCache = new Map<string, { walls: WallSegment[]; sectors: ReturnType<typeof sectorsAround> }>();

/** Ombres par secteurs (voir wall-sectors.ts) : une fonction et des réglages par lumière. */
function sectorShadows(walls: WallSegment[], lamps: PlacedLamp[], hard: boolean, unit: number, anchor: Anchor | null) {
  const blocked = walls.length ? lamps.filter((lamp) => lamp.walls) : [];
  const names = new Map(blocked.map((lamp, i) => [lamp, `wallsAt${i}`] as const));
  if (!blocked.length) return { shadows: "", wallUniforms: [], names, live: false };
  const limit = sectorLimit(blocked.length, hard ? SECTOR_TOTAL.low : SECTOR_TOTAL.high);
  const used = new Set<string>();
  const origins = blocked.map((lamp) => lamp.heldAt ?? { x: lamp.x, y: lamp.y });
  const all = blocked.map((lamp, i) => {
    const { x, y } = origins[i];
    const reach = wallReach(reachFromCenter(lamp, unit), unit);
    const key = `${x},${y},${reach},${unit}`;
    used.add(key);
    const known = sectorCache.get(key);
    if (known?.walls === walls) return known.sectors;
    const sectors = sectorsAround(walls, x, y, reach, WALL_NEAR * unit);
    sectorCache.set(key, { walls, sectors });
    return sectors;
  });
  for (const key of sectorCache.keys()) if (!used.has(key)) sectorCache.delete(key);
  // Tant que l'outil tient une lumière, ses places ne changent pas : rien ne se recompile pendant le geste.
  const slots = all.map((sectors, i) => (blocked[i].heldAt && sectorMemory[i] <= limit ? sectorMemory[i] : sectorSlots(sectors.length, limit, sectorMemory[i])));
  sectorMemory = slots;
  const total = slots.reduce((sum, count) => sum + count, 0);
  lastShadowMode = { mode: "sectors", walls: all.map((sectors) => sectors.length), slots, total, tested: total };
  const direct = anchor ? liveShadows(walls, blocked, origins, hard, unit, anchor) : { code: "", uniforms: [] };
  return {
    shadows: sectorHelpers(hard, unit, PENUMBRA) + slots.map((count, i) => sectorCode(`wallsAt${i}`, i, count, hard, unit)).join("") + direct.code,
    wallUniforms: [...all.flatMap((sectors, i) => sectorUniforms(i, origins[i], fewerSectors(sectors, slots[i]), slots[i], hard)), ...direct.uniforms],
    names,
    live: anchor !== null,
  };
}

let liveMemory: number | undefined;

/**
 * Ombre en direct (voir wall-live.ts) des lumières portées par l'objet suivi : elles ont toutes le
 * même centre. Le code reste là même s'il n'en porte aucune : changer d'objet suivi ne recompile pas.
 */
function liveShadows(walls: WallSegment[], blocked: PlacedLamp[], origins: { x: number; y: number }[], hard: boolean, unit: number, anchor: Anchor) {
  const carried = blocked.flatMap((lamp, i) => (lamp.item === anchor.item ? [i] : []));
  const from = origins[carried[0] ?? 0];
  const lamp = blocked[carried[0] ?? 0];
  const reach = Math.max(0, ...carried.map((i) => reachFromCenter(blocked[i], unit)));
  const { near, cover } = liveWalls(walls, from);
  const slots = (liveMemory = liveSlots(near.length, liveMemory));
  return {
    code: liveCode(slots, hard, unit),
    // L'animation d'une lumière fait un peu varier sa portée.
    uniforms: liveUniforms(near, slots, { x: ANCHOR_HALF + lamp.x - anchor.x, y: ANCHOR_HALF + lamp.y - anchor.y }, from, reach * 1.5, cover),
  };
}

/** Code des ombres en réglages : il ne dépend que du nombre de places de chaque liste. */
const slotCode = rememberLast(
  (slots: number[], hard: boolean, unit: number) =>
    wallHelpers(hard, unit) + slots.map((count, i) => wallSlotCode(`wallsAt${i}`, i, count)).join(""),
  (slots, hard, unit) => [hard, unit, slots.join(",")],
);

/**
 * Ce qui cache la lumière chez ce client : les murs natifs (`wallPairs` paires lumière × mur au
 * plus, voir planWalls), et pour un
 * joueur, le brouillard d'Owlbear de couleur `fogColor`. L'après-rendu passe au-dessus du
 * brouillard : sans lui, une lumière y rendrait sa couleur à la pièce cachée, qui se dessinerait.
 */
export interface Sight {
  walls?: WallSegment[];
  wallPairs?: number;
  fogColor?: string | null;
  /** Ombres par secteurs, pour Direct3D (voir wall-sectors.ts) */
  sectors?: boolean;
}

/** Effets ponctuels en cours chez ce joueur (voir render/index.ts). */
export interface Bursts {
  flash: number;
  shake: { x: number; y: number };
}

export function wantedPost(
  frame: Frame,
  zones: Zone[],
  quality: Quality,
  unit: number,
  lamps: PlacedLamp[] = [],
  fluids: Fluid[] = [],
  bursts: Bursts | null = null,
  anchor: Anchor | null = null,
  { walls = [], wallPairs = wallPairsFor(quality), fogColor = null, sectors = false }: Sight = {},
): WantedEffect[] {
  const lavas = fluids.filter((fluid) => fluid.kind === "lava" && fluid.enabled && fluid.strokes.length);
  const byId = new Map(zones.map((zone) => [zone.id, zone]));
  const exists = (zone: string) => zone === SCENE_ZONE || byId.has(zone);
  const heats = frame.weather.filter((effect) => effect.kind === "heat" && exists(effect.zone));
  const looks = frame.looks.filter((look) => exists(look.zone));
  // Sans ambiance, chaleur ni lumière visible de jour, l'après-rendu n'existe que le temps d'un
  // effet ponctuel.
  const bursting = bursts !== null && (bursts.flash > 0 || bursts.shake.x !== 0 || bursts.shake.y !== 0);
  if (!heats.length && !looks.length && !bursting && !lamps.some((lamp) => lamp.day)) return [];

  // Un masque par zone utilisée, partagé par tout ce qui la vise. Une lumière dont la zone n'existe
  // plus éclaire partout, comme avant qu'on la lui donne.
  const bounded = lamps.map((lamp) => lamp.zone).filter((zone) => byId.has(zone));
  const used = [...new Set([...heats.map((heat) => heat.zone), ...looks.map((look) => look.zone), ...bounded])].filter((zone) => zone !== SCENE_ZONE);
  const maskName = new Map(used.map((zone, index) => [zone, `zm${index}`]));
  const coarse = coarsenessFor(used.map((id) => byId.get(id)!), maskBudget(quality === "low"));
  const zoneMasks = used.map((id) => {
    const zone = byId.get(id)!;
    const name = maskName.get(id)!;
    return { name, code: maskFunction(name, zoneStrokes(zone, unit, coarse), zone.feather * unit) };
  });
  const maskOf = (zone: string) => (zone === SCENE_ZONE ? "1.0" : maskValue(maskName.get(zone)!));

  const lookPrefix = new Map(looks.map((look, index) => [look.zone, `l${index}_`]));
  const zoned = looks.filter((look) => look.zone !== SCENE_ZONE);
  const postLooks: PostLook[] = looks.map((look) => {
    const prefix = lookPrefix.get(look.zone)!;
    // La scène, sauf les zones qui ont leur propre ambiance, à proportion de leur présence.
    const body =
      look.zone === SCENE_ZONE
        ? `${prefix}weight * (1.0 - ${zoned.map((other) => `${maskOf(other.zone)} * ${lookPrefix.get(other.zone)}weight`).reduce((a, b) => `max(${a}, ${b})`, "0.0")})`
        : `${prefix}weight * ${maskOf(look.zone)}`;
    return {
      prefix,
      mask: body,
      time: look.light !== null,
      filters: FILTER_KINDS.filter((kind) => kind in look.filters),
    };
  });
  const postHeats: PostHeat[] = heats.map((heat, index) => ({ prefix: `h${index}_`, mask: maskOf(heat.zone) }));
  // Lumières portées par l'objet suivi : placées par rapport au coin de l'effet, elles le suivent.
  const live = anchor ? lamps.flatMap((lamp, i) => (lamp.item === anchor.item ? [i] : [])) : [];
  const bySector = sectors ? sectorShadows(walls, lamps, quality === "low", unit, anchor) : null;
  const { blocked, sources, lists } = planWalls(bySector ? [] : walls, lamps, unit, wallPairs);
  const distinct = [...new Set(lists.filter((list) => list.length))];
  const wallName = bySector?.names ?? new Map(blocked.flatMap((lamp, i) => (lists[i].length ? [[lamp, `wallsAt${distinct.indexOf(lists[i])}`] as const] : [])));
  const reaches = distinct.map((list) => Math.max(...sources.filter((_, i) => lists[i] === list).map((source) => source.reach)));
  const { shadows, wallUniforms } = bySector ?? shadowsOf(distinct, lists, reaches, quality === "low", unit, wallPairs);

  return [
    {
      id: POST_ID,
      sksl: postSksl(
        zoneMasks,
        postHeats,
        postLooks,
        lamps.map((lamp) => ({
          animation: lamp.animation,
          day: lamp.day,
          shape: lamp.shape,
          ...(lamp.carrierShape ? { outline: lamp.carrierShape.outline } : {}),
          ...(maskName.has(lamp.zone) ? { mask: maskName.get(lamp.zone)! } : {}),
          ...(wallName.has(lamp) ? { walls: wallName.get(lamp) } : {}),
        })),
        lavas.map((_, i) => `uniform float lavaGlow${i};\nuniform vec3 lavaColor${i};`).join("\n") + (lavas.length ? LAVA_SEEN : ""),
        lavaGlowCode(lavas, unit),
        bursts !== null,
        anchor !== null,
        shadows,
        fogColor !== null,
        bySector?.live,
      ),
      parts: { zones: zoneMasks.map((mask) => mask.code).join("\n"), murs: shadows },
      layer: "POST_PROCESS",
      // Après les effets des autres extensions sur ce calque : le brouillard de traînée de Smoke
      // & Spectre! y pose les siens, qui repeignaient l'image sans l'ambiance ni les lumières.
      zIndex: POST_Z,
      ...(anchor
        ? {
            attach: {
              to: anchor.item,
              x: anchor.x - ANCHOR_HALF,
              y: anchor.y - ANCHOR_HALF,
              width: ANCHOR_HALF * 2,
              height: ANCHOR_HALF * 2,
              pose: anchor.pose,
            },
          }
        : {}),
      uniforms: [
        { name: "unit", value: unit },
        ...wallUniforms,
        ...(anchor ? [{ name: "screenSize", value: anchor.screen }] : []),
        ...(fogColor !== null ? [{ name: "fogColor", value: rgb(fogColor) }] : []),
        ...(bursts
          ? [
              { name: "flash", value: bursts.flash },
              { name: "shakeX", value: bursts.shake.x },
              { name: "shakeY", value: bursts.shake.y },
            ]
          : []),
        ...lamps.flatMap((lamp, i) => [
          {
            name: `lamp${i}`,
            // Une lumière portée par l'objet suivi est placée par rapport au coin de l'effet, accroché
            // à la position de l'objet ; l'outil Lumières l'en écarte en la déplaçant (voir moveCarrierPreview).
            value: live.includes(i)
              ? { x: ANCHOR_HALF + lamp.x - anchor!.x, y: ANCHOR_HALF + lamp.y - anchor!.y, z: lamp.radius * unit }
              : { x: lamp.x, y: lamp.y, z: lamp.radius * unit },
          },
          // Jamais nul : le fondu de la lumière vive serait indéfini.
          { name: `lampBright${i}`, value: Math.max(Math.min(lamp.bright, lamp.radius) * unit, 0.5) },
          { name: `lampPower${i}`, value: lamp.intensity },
          { name: `lampColor${i}`, value: rgb(lamp.color) },
          { name: `lampFlicker${i}`, value: lamp.flicker },
          { name: `lampSpeed${i}`, value: lamp.speed },
          // Portée par l'objet suivi : un réglage, pour que changer d'objet suivi ne recompile pas.
          ...(anchor ? [{ name: `lampLive${i}`, value: live.includes(i) ? 1 : 0 }] : []),
          ...(lamp.shape === "cone"
            ? (() => {
                const cone = coneOf(lamp);
                return [
                  { name: `lampAim${i}`, value: { x: cone.axis.x, y: cone.axis.y, z: cone.sharp } },
                  { name: `lampAimEdge${i}`, value: cone.faded },
                ];
              })()
            : []),
          ...(lamp.carrierShape
            ? (() => {
                const box = boxOf(lamp.rotation ?? 0, lamp.carrierShape);
                return [
                  { name: `lampBoxU${i}`, value: box.u },
                  { name: `lampBoxV${i}`, value: box.v },
                ];
              })()
            : []),
        ]),
        ...lavas.flatMap((lava, i) => [
          { name: `lavaGlow${i}`, value: (lava.options.glow ?? 0.6) * lava.opacity },
          { name: `lavaColor${i}`, value: lava.color ? rgb(lava.color) : { x: 1, y: 0.42, z: 0.12 } },
        ]),
        ...heats.flatMap((heat, index) => {
          const values: Record<(typeof HEAT_UNIFORMS)[number], number> = {
            angle: heat.direction,
            speed: heat.speed,
            density: heat.intensity * PARTICLE_FACTOR[quality],
            drops: heat.scale,
            opacity: heat.opacity,
            turbulence: heat.turbulence,
            gusts: heat.gusts,
            patches: heat.patches,
          };
          return HEAT_UNIFORMS.map((name) => ({ name: `h${index}_${name}`, value: values[name] }));
        }),
        ...looks.flatMap((look, index) => {
          const prefix = postLooks[index].prefix;
          const light = look.light ?? NEUTRAL_LIGHT;
          return [
            { name: `${prefix}weight`, value: look.weight },
            { name: `${prefix}tint`, value: light.tint },
            { name: `${prefix}bright`, value: light.bright },
            { name: `${prefix}sat`, value: light.sat },
            { name: `${prefix}contr`, value: light.contr },
            ...postLooks[index].filters.map((kind) => ({ name: `${prefix}f_${kind}`, value: look.filters[kind]! })),
          ];
        }),
      ],
    },
  ];
}
