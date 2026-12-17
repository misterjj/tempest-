// Lecteur de la page de fond : joue chez chaque client les ambiances sonores lancées par le MJ, et
// les sons de la météo de la scène (le tonnerre tombe avec les éclairs, voir lightning.ts), et les
// sons posés sur les objets de la carte, entendus depuis son pion (ou le centre de sa vue), comme
// les ambiances et la météo des zones peintes (voir heard.ts).
// Il suit l'état du son de la scène, le volume propre au joueur, et dit au MJ si le navigateur bloque
// le son (tant que la page n'a pas reçu de clic, sauf permission « autoplay » d'Owlbear).

import OBR, { isWall, type Item } from "@owlbear-rodeo/sdk";
import { sameSegments, soundSegments, type WallSegment } from "../walls";
import { Paths, trace } from "./spatial";
import { decibels, drawHeard, drawTraces, drawWalls, type Trace } from "./debug";
import { t, type Key } from "../i18n";
import { isPremium, onPremiumChange } from "../premium";
import { centersOf } from "./centers";
import { BURST_CHANNEL, SOUND_CHANNEL, type BurstMessage, type SoundMessage, type SoundStatus } from "../channels";
import { strikesBetween } from "../lightning";
import { SCENE_ZONE, STATE_KEY, parseState, type TempestState } from "../state";
import { ZONES_KEY, emptyZones, parseZones, type ZonesData } from "../zones";
import { heardAt, usesZones, zoneHeard, type Hearer } from "./heard";
import { effectById } from "./effects";
import { isSoundDebug, isSoundMuted, onLocalChange, soundVolume } from "../local";
import { Engine, weatherBedGain } from "./engine";
import { LINK, SOUNDS_URL, ambienceName, setById, soundName } from "./sets";
import { SOUND_KEY, emptySound, parseSound, soundOf, unlockedSources, type SoundState } from "./state";

let ctx: AudioContext | undefined;
let engine: Engine | undefined;
let sound: SoundState = emptySound();
let scene: TempestState | undefined;
let zones: ZonesData = emptyZones();
let status: SoundStatus = "silent";

/**
 * Ce qui doit jouer ici : rien si le MJ a coupé, ou si ce joueur a coupé le son chez lui. Une
 * ambiance de zone ne joue que pour un abonné, et tant que sa zone existe.
 */
const wanted = () =>
  sound.on && !isSoundMuted()
    ? sound.ambiences.filter((ambience) => ambience.enabled && zoneHeard({ zones, premium: isPremium() }, ambience.zone) && (ambience.set !== LINK || isPremium()))
    : [];

/** La météo s'entend-elle ici ? */
const weatherHeard = () => sound.on && sound.weather && !isSoundMuted();

/** Ce qu'il faut pour savoir ce qu'on entend, où que l'on soit. */
const hearer = (): Hearer => ({
  ambiences: wanted(),
  weather: weatherHeard() && scene && !scene.paused ? scene.weather.filter((effect) => effect.enabled) : [],
  zones,
  premium: isPremium(),
  unit,
  // Ce qui déborde d'une zone est assourdi par les murs : réservé aux abonnés, comme les zones.
  walls: isPremium() ? walls : [],
});

/** Ce qu'on entend depuis le point d'écoute : part de chaque ambiance, météo, éclairs. */
const heardNow = () => heardAt(hearer(), listener());

/** Météo entendue ici, et la fréquence d'éclairs la plus forte. */
function weatherNow() {
  const { weather, lightning } = heardNow();
  return { levels: weather, lightning };
}

// --- Sources posées sur la carte, et l'auditeur ------------------------------------------------

type Point = { x: number; y: number };
/** Ce qu'on garde des objets de la carte : où ils sont, et à qui. */
let items = new Map<string, { position: Point }>();
let walls: WallSegment[] = [];
/** Taille d'une case, en unités de la carte */
let unit = 150;
let playerId = "";
let role = "PLAYER";
let selection: string[] = [];
let viewCenter: Point = { x: 0, y: 0 };
/** Centre des objets qui portent un son */
let centers = new Map<string, Point>();

/** Sources entendues : allumées, sur un objet qui existe encore. */
const heardSources = () => (sound.on && !isSoundMuted() ? unlockedSources(sound, isPremium()).filter((source) => source.enabled && items.has(source.item) && soundOf(source)) : []);

/**
 * Pion d'où l'on écoute : celui que le MJ a choisi pour ce joueur. Sans pion choisi (ou s'il a été
 * supprimé), on écoute depuis la caméra : le centre de sa vue.
 */
function listenerToken(): string | undefined {
  // Écouter depuis un pion est réservé aux abonnés : sinon, chacun écoute depuis sa caméra.
  if (!isPremium()) return undefined;
  const ear = sound.ears[playerId];
  return ear && items.has(ear.item) ? ear.item : undefined;
}

/**
 * Positions lues pendant un glisser : Owlbear ne prévient d'un déplacement qu'au lâcher, mais le
 * cadre de l'objet (getItemBounds) suit déjà le pointeur. Effacées quand le déplacement est connu.
 */
const dragged = new Map<string, Point>();

function listener(): Point {
  const token = listenerToken();
  if (!token) return viewCenter;
  return dragged.get(token) ?? centers.get(token) ?? items.get(token)!.position;
}

/** Faut-il suivre le point d'écoute ? Quand un son posé s'entend, ou qu'une zone sonne. */
const spatial = () => heardSources().length > 0 || usesZones(hearer());

/** Mode trajet : seulement chez le MJ qui l'a allumé. */
const debugging = () => role === "GM" && isSoundDebug();

/**
 * Point d'où le mode trajet trace les sons : le pion que le MJ a sélectionné (seul, et sans son
 * posé dessus), pour voir ce qu'il entend ; sinon d'où le MJ écoute.
 */
function debugOrigin(): string | undefined {
  if (!debugging() || selection.length !== 1 || !items.has(selection[0])) return undefined;
  return sound.sources.some((source) => source.item === selection[0]) ? undefined : selection[0];
}

/** Objets à suivre pendant un glisser : le pion qui écoute, les porteurs de son sélectionnés, et le pion du mode trajet. */
function followedItems() {
  const token = listenerToken();
  const origin = debugOrigin();
  const carriers = heardSources().map((source) => source.item).filter((item) => selection.includes(item));
  return [...new Set([...(token ? [token] : []), ...(origin ? [origin] : []), ...carriers])];
}

/** 10 fois par seconde, seulement quand le son dépend du lieu : où sont les objets suivis. */
async function followDrag() {
  if (!engine || !spatial()) return;
  const ids = followedItems();
  if (!ids.length) return;
  const found = await centersOf(ids);
  let moved = false;
  for (const [id, at] of found) {
    const known = dragged.get(id) ?? centers.get(id) ?? items.get(id)?.position;
    if (known && Math.hypot(at.x - known.x, at.y - known.y) < 2) continue;
    dragged.set(id, at);
    moved = true;
  }
  if (moved) placeSources(0.08);
}

/**
 * Chemins autour des murs de chaque source (spatial.ts) : refaits quand elle bouge, que son rayon
 * change ou que les murs changent (une porte qui s'ouvre). Pendant qu'on la fait glisser, on garde
 * les anciens : ils sont refaits au lâcher.
 */
const paths = new Map<string, { key: string; paths: Paths }>();
/** Des trajets sont dessinés : il faudra les effacer quand le mode s'éteint. */
let shownTraces = false;
let wallsVersion = 0;

function pathsOf(id: string, at: Point, radius: number, moving: boolean) {
  const key = `${Math.round(at.x)},${Math.round(at.y)},${radius},${wallsVersion}`;
  const known = paths.get(id);
  if (known && (known.key === key || moving)) return known.paths;
  const fresh = new Paths(at, radius, walls);
  paths.set(id, { key, paths: fresh });
  return fresh;
}

/**
 * Règle chaque source d'après la distance et les murs entre elle et l'auditeur, en `glide` secondes
 * environ (court pendant un glisser, pour suivre le pointeur sans à-coups).
 */
function placeSources(glide = 0.15) {
  if (!engine) return;
  const from = listener();
  const origin = debugOrigin();
  const debugFrom = origin ? (dragged.get(origin) ?? centers.get(origin) ?? items.get(origin)!.position) : from;
  const traces: Trace[] = placeZones(origin ? debugFrom : undefined);
  for (const source of heardSources()) {
    const node = engine.sources.get(source.id);
    const at = dragged.get(source.item) ?? centers.get(source.item) ?? items.get(source.item)!.position;
    if (!node) continue;
    // Les murs qui assourdissent (et les portes qui laissent passer) sont réservés aux abonnés.
    const route = isPremium() && walls.length ? pathsOf(source.id, at, source.radius * unit, dragged.has(source.item)) : undefined;
    const heard = trace(from, at, source.radius * unit, isPremium() ? walls : [], route);
    node.place(heard.hearing, source.volume, glide);
    if (debugging()) {
      const seen = origin ? trace(debugFrom, at, source.radius * unit, isPremium() ? walls : [], route) : heard;
      traces.push({ id: source.id, points: seen.points, kind: seen.kind, gain: seen.hearing.gain * source.volume });
    }
  }
  for (const id of [...paths.keys()]) if (!engine.sources.has(id)) paths.delete(id);
  // Ce qu'on entend au point tracé : météo, fonds sonores et sons posés, avec leur volume.
  drawHeard(debugging() ? debugFrom : undefined, debugging() ? heardList(debugFrom, traces) : "");
  if (debugging() || shownTraces) {
    drawTraces(traces, unit);
    void drawWalls(debugging() && isPremium() ? walls : [], unit);
  }
  shownTraces = traces.length > 0;
}

/**
 * Ce qu'on entend des zones à cet endroit : la part de chaque ambiance, et la météo. Renvoie, pour
 * le mode trajet, par où arrive chaque ambiance de zone (depuis `debugFrom`, sinon d'ici).
 */
function placeZones(debugFrom?: Point): Trace[] {
  if (!engine || !usesZones(hearer())) return [];
  const heard = heardNow();
  for (const entry of wanted()) engine.ambiences.get(entry.id)?.setMix(entry.mix * (heard.ambiences.get(entry.id) ?? 1), 0.5);
  engine.weather.apply(heard.weather).catch(console.error);
  if (!debugging()) return [];
  const seen = debugFrom ? heardAt(hearer(), debugFrom) : heard;
  // Dehors, le trajet depuis la zone ; dedans, rien à tracer : la liste de ce qu'on entend le dit.
  return wanted()
    .filter((entry) => entry.zone !== SCENE_ZONE && (seen.traces.get(entry.id)?.points.length ?? 0) > 1)
    .map((entry): Trace => {
      const path = seen.traces.get(entry.id)!;
      const name = ambienceName(entry);
      const share = seen.ambiences.get(entry.id) ?? 0;
      return { id: `zone-${entry.id}`, points: path.points, kind: share <= 0.001 ? "silent" : path.kind, gain: share * entry.mix, label: name };
    });
}

/**
 * Mode trajet : tout ce qu'on entend en ce point, du plus fort au plus faible, avec le volume en dB
 * (avant le volume général et celui du joueur). `traces` donne le volume des sons posés.
 */
function heardList(at: Point, traces: Trace[]) {
  const seen = heardAt(hearer(), at);
  const rows: { name: string; gain: number }[] = [];
  for (const [kind, level] of Object.entries(seen.weather)) {
    const gain = weatherBedGain(kind, level) * sound.weatherVolume;
    if (gain > 0.001) rows.push({ name: `${t(`weather.${kind}` as Key)} (${t("sound.heard.weather")})`, gain });
  }
  for (const entry of wanted()) {
    const name = ambienceName(entry);
    const zone = entry.zone === SCENE_ZONE ? t("sound.heard.scene") : (zones.zones.find((candidate) => candidate.id === entry.zone)?.name || "—");
    const gain = entry.mix * (seen.ambiences.get(entry.id) ?? 1);
    if (gain > 0.001) rows.push({ name: `${name} (${zone})`, gain });
  }
  for (const source of heardSources()) {
    const gain = traces.find((trace) => trace.id === source.id)?.gain ?? 0;
    if (gain > 0.001) rows.push({ name: `${source.sound === LINK ? source.name || t("sound.link") : (soundOf(source) ? soundName(soundOf(source)!) : "")} (${t("sound.heard.placed")})`, gain });
  }
  rows.sort((a, b) => b.gain - a.gain);
  const master = sound.volume * soundVolume();
  return [`${t("sound.heard.title")} · ${t("sound.heard.master")} ${decibels(master)}`, ...(rows.length ? rows.map((row) => `${decibels(row.gain)}  ${row.name}`) : [t("sound.heard.none")])].join("\n");
}

/** Relit le centre des porteurs, puis replace les sources. */
async function refreshCenters(glide = 0.15) {
  const token = listenerToken();
  const origin = debugOrigin();
  centers = await centersOf([...heardSources().map((source) => source.item), ...(token ? [token] : []), ...(origin ? [origin] : [])]);
  // Les positions sont connues : celles lues pendant le glisser ne servent plus.
  dragged.clear();
  placeSources(glide);
}

function followItems(list: Item[]) {
  const before = new Set(heardSources().map((source) => source.id));
  items = new Map(list.map((item) => [item.id, { position: item.position }]));
  const after = heardSources().map((source) => source.id);
  // Un objet porteur apparu ou supprimé : la liste des sources change.
  if (after.length !== before.size || after.some((id) => !before.has(id))) reapply();
  else refreshCenters().catch(console.error);
}

/** La vue n'a pas d'événement : on la relit 4 fois par seconde, seulement quand le son dépend du lieu. */
async function followView() {
  if (!spatial() || !(await OBR.scene.isReady())) return;
  const [width, height] = await Promise.all([OBR.viewport.getWidth(), OBR.viewport.getHeight()]);
  const center = await OBR.viewport.inverseTransformPoint({ x: width / 2, y: height / 2 });
  if (Math.hypot(center.x - viewCenter.x, center.y - viewCenter.y) < 1) return;
  viewCenter = center;
  placeSources();
}

const anything = () => {
  const { levels, lightning } = weatherNow();
  return wanted().length > 0 || heardSources().length > 0 || lightning > 0 || Object.values(levels).some((level) => level.intensity > 0);
};

async function report(next: SoundStatus) {
  status = next;
  const [player, name, role] = await Promise.all([OBR.player.getId(), OBR.player.getName(), OBR.player.getRole()]);
  const message: SoundMessage = { type: "status", player, name, role, status };
  OBR.broadcast.sendMessage(SOUND_CHANNEL, message, { destination: "ALL" }).catch(() => {});
}

/** Le contexte audio est créé au premier son demandé, pas avant : une page muette ne coûte rien. */
function audio() {
  if (!ctx) {
    ctx = new AudioContext();
    engine = new Engine(ctx, SOUNDS_URL);
    ctx.onstatechange = () => void report(statusNow());
    setInterval(pump, 250);
  }
  return { ctx, engine: engine! };
}

const statusNow = (): SoundStatus => (!anything() ? "silent" : ctx?.state === "running" ? "playing" : "blocked");

/** Prochains éclairs déjà confiés à l'horloge audio jusqu'à cette heure (secondes). */
let thunderUntil = 0;

/** Planifie les sons de la prochaine seconde et demie, dont le tonnerre des éclairs à venir. */
function pump() {
  if (!ctx || !engine) return;
  engine.pump(ctx.currentTime + 1.5);
  const { lightning } = weatherNow();
  const now = Date.now() / 1000;
  if (lightning > 0 && ctx.state === "running") {
    for (const strike of strikesBetween(lightning, Math.max(thunderUntil, now), now + 1.5)) engine.weather.strike(ctx.currentTime + (strike - now));
  }
  thunderUntil = now + 1.5;
}

let applying = Promise.resolve();

/** Met le lecteur d'accord avec l'état : ambiances à lancer, à régler, à couper ou à oublier. */
async function apply() {
  const playing = wanted();
  const weather = weatherNow();
  if (!anything() && !ctx) return report("silent");
  const { ctx: context, engine: player } = audio();
  player.volume = sound.volume * soundVolume();
  const ids = new Set(playing.map((ambience) => ambience.id));
  for (const id of [...player.ambiences.keys()]) if (!sound.ambiences.some((ambience) => ambience.id === id)) player.remove(id);
  for (const ambience of sound.ambiences) if (!ids.has(ambience.id)) player.ambiences.get(ambience.id)?.toggle(false);
  if (anything()) {
    // Sans clic sur la page, le navigateur peut refuser : resume() échoue ou reste en attente.
    await Promise.race([context.resume().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 500))]);
    if (playing.some((ambience) => !player.ambiences.has(ambience.id))) await report("loading");
  }
  if (spatial()) await followView();
  const shares = heardNow().ambiences;
  for (const entry of playing) {
    const set = setById(entry.set);
    if (!set && !(entry.set === LINK && entry.url)) continue;
    // Un lien direct se lit en continu : rien à charger avant.
    const ambience = set ? await player.ambience(entry.id, set) : player.linkAmbience(entry.id, entry.url!);
    // L'état a pu changer pendant le chargement.
    if (!wanted().some((candidate) => candidate.id === entry.id)) continue;
    const current = sound.ambiences.find((candidate) => candidate.id === entry.id) ?? entry;
    ambience.setMix(current.mix * (shares.get(entry.id) ?? 1));
    ambience.apply(current.values);
    ambience.toggle(true);
  }
  const sources = heardSources();
  for (const id of [...player.sources.keys()]) if (!sources.some((source) => source.id === id)) player.removeSource(id);
  for (const source of sources) await player.source(source.id, soundOf(source)!);
  // Les sources ont pu changer pendant le chargement.
  for (const id of [...player.sources.keys()]) if (!heardSources().some((source) => source.id === id)) player.removeSource(id);
  await refreshCenters();
  const sounds = player.weather;
  sounds.volume = sound.weatherVolume;
  if (weather.lightning > 0) await sounds.loadThunder();
  await sounds.apply(weatherNow().levels);
  await report(statusNow());
}

/** Bruitage lancé par le MJ : joué une fois, même sans fond sonore, si le son est allumé. */
async function playEffect(id: string) {
  const effect = effectById(id);
  if (!effect || !sound.on || isSoundMuted()) return;
  const { engine: player } = audio();
  player.volume = sound.volume * soundVolume();
  await player.effect(effect, sound.effectVolume);
}

/** Éclair lancé par le MJ (bouton en haut du panneau) : un coup de tonnerre tout proche. */
async function burstThunder() {
  if (!weatherHeard()) return;
  const { ctx: context, engine: player } = audio();
  await player.weather.loadThunder();
  player.weather.strike(context.currentTime, 0.1 + Math.random() * 0.2);
}

const reapply = () => (applying = applying.then(apply).catch((error) => console.error("[Tempest!] son", error)));

export async function startSound() {
  OBR.broadcast.onMessage(SOUND_CHANNEL, ({ data }) => {
    const message = data as SoundMessage;
    if (message.type === "ask") void report(statusNow());
    else if (message.type === "effect") playEffect(message.effect).catch(console.error);
    else if (message.type === "strike" && wanted().some((ambience) => ambience.id === message.ambience)) engine?.ambiences.get(message.ambience)?.strike();
  });
  OBR.broadcast.onMessage(BURST_CHANNEL, ({ data }) => {
    if ((data as BurstMessage).kind === "lightning") burstThunder().catch(console.error);
  });
  onLocalChange(reapply);
  onPremiumChange(reapply);
  [playerId, selection, role] = await Promise.all([OBR.player.getId(), OBR.player.getSelection().then((ids) => ids ?? []), OBR.player.getRole()]);
  OBR.player.onChange((player) => {
    const next = player.selection ?? [];
    role = player.role;
    if (next.join() === selection.join()) return;
    selection = next;
    // Le mode trajet suit le pion sélectionné : son centre est relu.
    if (debugging()) refreshCenters().catch(console.error);
    else placeSources();
  });
  OBR.scene.items.onChange(followItems);
  // Owlbear prévient de chaque objet local, dont les effets que Tempest! redessine à chaque
  // déplacement : on ne replace les sons que si les murs ont changé (sinon le glissement d'un pion
  // lâché serait écrasé aussitôt).
  OBR.scene.local.onChange((list) => {
    const next = soundSegments(list.filter(isWall));
    if (sameSegments(next, walls)) return;
    walls = next;
    wallsVersion++;
    placeSources();
  });
  OBR.scene.grid.onChange(async () => {
    unit = await OBR.scene.grid.getDpi();
    placeSources();
  });
  setInterval(() => followView().catch(() => {}), 250);
  setInterval(() => followDrag().catch(() => {}), 100);
  const load = async () => {
    const ready = await OBR.scene.isReady();
    const metadata = ready ? await OBR.scene.getMetadata() : {};
    sound = ready ? parseSound(metadata[SOUND_KEY]) : emptySound();
    scene = ready ? parseState(metadata[STATE_KEY]) : undefined;
    zones = ready ? parseZones(metadata[ZONES_KEY]) : emptyZones();
    if (ready) {
      const [list, local, dpi] = await Promise.all([OBR.scene.items.getItems(), OBR.scene.local.getItems(isWall), OBR.scene.grid.getDpi()]);
      items = new Map(list.map((item) => [item.id, { position: item.position }]));
      walls = soundSegments(local);
      wallsVersion++;
      unit = dpi;
    } else items = new Map();
    reapply();
  };
  OBR.scene.onReadyChange(() => load().catch(console.error));
  OBR.scene.onMetadataChange((metadata) => {
    const next = parseSound(metadata[SOUND_KEY]);
    const nextScene = parseState(metadata[STATE_KEY]);
    const nextZones = parseZones(metadata[ZONES_KEY]);
    // Seule la météo compte ici : l'heure ou les lumières changent sans toucher au son.
    const heard = (state: TempestState | undefined) => JSON.stringify(state && [state.paused, state.weather.map((e) => [e.kind, e.zone, e.enabled, e.intensity, e.options.lightning ?? 0])]);
    const zonesChanged = JSON.stringify(nextZones) !== JSON.stringify(zones);
    zones = nextZones;
    if (JSON.stringify(next) === JSON.stringify(sound) && heard(nextScene) === heard(scene)) {
      // Le MJ a repeint une zone : seul ce qu'on entend ici change.
      if (zonesChanged) reapply();
      return;
    }
    sound = next;
    scene = nextScene;
    reapply();
  });
  // Un clic n'importe où dans Owlbear ne passe pas par cette page : on retente de temps en temps,
  // le navigateur finit souvent par accepter une fois l'utilisateur actif sur la page.
  setInterval(() => {
    if (ctx && ctx.state !== "running" && anything()) ctx.resume().catch(() => {});
  }, 3000);
  await load();
}
