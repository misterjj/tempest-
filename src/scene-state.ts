// Lecture et écriture de l'état dans les métadonnées de la scène.

import OBR, { type Metadata } from "@owlbear-rodeo/sdk";
import { compact, jsonBytes, shortId } from "./compact";
import { t } from "./i18n";
import { STATE_KEY, forgetZone, parseState, type TempestState } from "./state";
import { limitsIn, settingsWith, type Limits } from "./limits";
import { FLUIDS_KEY, parseFluids, type FluidsData } from "./fluids";
import { ZONES_KEY, parseZones, type ZonesData } from "./zones";
import { SOUND_KEY, parseSound, type SoundState } from "./sound/state";

// --- Écriture compacte, dans la place qu'Owlbear donne à la scène -----------------------------

/**
 * Place annoncée par Owlbear pour les métadonnées d'une scène, toutes extensions comprises. Nos
 * essais ont vu passer bien plus sans refus : on prévient le MJ au-delà, sans bloquer l'écriture,
 * pour ne pas figer une scène qui marche.
 */
export const SCENE_BYTES = 16 * 1024;
/** Le MJ n'est prévenu qu'une fois par passage au-dessus de la limite. */
let warnedFull = false;

const READERS: Record<string, (raw: unknown) => unknown> = { [STATE_KEY]: parseState, [ZONES_KEY]: parseZones, [FLUIDS_KEY]: parseFluids, [SOUND_KEY]: parseSound };

/** Ce que pèseraient les métadonnées de la scène avec ces clés remplacées. */
export const sceneBytesWith = (metadata: Metadata, changes: Metadata) => jsonBytes({ ...metadata, ...changes });

/**
 * Écrit des clés de Tempest! sans ce que leur lecture retrouve seule (voir compact.ts), et prévient
 * le MJ si la scène dépasse la place annoncée. `metadata` : celles de la scène, si on les a déjà.
 */
export async function writeScene(values: Metadata, metadata?: Metadata) {
  const changes = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, compact(value, READERS[key])]));
  const current = metadata ?? (await OBR.scene.getMetadata());
  await OBR.scene.setMetadata(changes);
  const full = sceneBytesWith(current, changes) > SCENE_BYTES;
  if (full && !warnedFull) OBR.notification.show(t("scene.full"), "WARNING");
  warnedFull = full;
}

export async function readState(): Promise<TempestState> {
  const metadata = await OBR.scene.getMetadata();
  return parseState(metadata[STATE_KEY]);
}

/** Modifie l'état de la scène (MJ seulement). */
export async function updateState(change: (state: TempestState) => void): Promise<TempestState> {
  const metadata = await OBR.scene.getMetadata();
  const state = parseState(metadata[STATE_KEY]);
  change(state);
  state.rev = shortId();
  await writeScene({ [STATE_KEY]: state }, metadata);
  return state;
}

export function onStateChange(callback: (state: TempestState) => void) {
  return OBR.scene.onMetadataChange((metadata) => callback(parseState(metadata[STATE_KEY])));
}

// --- Zones peintes, sous leur propre clé ------------------------------------------------------

export async function readZones(): Promise<ZonesData> {
  return parseZones((await OBR.scene.getMetadata())[ZONES_KEY]);
}

/** Modifie les zones de la scène (MJ seulement). */
export async function updateZones(change: (data: ZonesData) => void): Promise<ZonesData> {
  const metadata = await OBR.scene.getMetadata();
  const data = parseZones(metadata[ZONES_KEY]);
  change(data);
  await writeScene({ [ZONES_KEY]: data }, metadata);
  return data;
}

export function onZonesChange(callback: (data: ZonesData) => void) {
  return OBR.scene.onMetadataChange((metadata) => callback(parseZones(metadata[ZONES_KEY])));
}

/** Supprime une zone, et les effets, réglages et ambiances sonores qui la visaient. */
export async function deleteZone(id: string) {
  const metadata = await OBR.scene.getMetadata();
  const state = parseState(metadata[STATE_KEY]);
  const zones = parseZones(metadata[ZONES_KEY]);
  const sound = parseSound(metadata[SOUND_KEY]);
  forgetZone(state, id);
  state.rev = shortId();
  zones.zones = zones.zones.filter((zone) => zone.id !== id);
  const ambiences = sound.ambiences.filter((ambience) => ambience.zone !== id);
  const changes: Metadata = { [STATE_KEY]: state, [ZONES_KEY]: zones };
  if (ambiences.length !== sound.ambiences.length) changes[SOUND_KEY] = { ...sound, ambiences };
  await writeScene(changes, metadata);
}

// --- Réglages de la salle --------------------------------------------------------------------

export async function readLimits(): Promise<Limits> {
  return limitsIn(await OBR.room.getMetadata());
}

/** Change les limites de la salle (MJ seulement). */
export async function writeLimits(limits: Limits) {
  await OBR.room.setMetadata(settingsWith(await OBR.room.getMetadata(), { limits }));
}

export function onLimitsChange(callback: (limits: Limits) => void) {
  return OBR.room.onMetadataChange((metadata) => callback(limitsIn(metadata)));
}

// --- Fluides, sous leur propre clé -------------------------------------------------------------

export async function readFluids(): Promise<FluidsData> {
  return parseFluids((await OBR.scene.getMetadata())[FLUIDS_KEY]);
}

/** Écrit les fluides, sous une nouvelle révision `rev` (voir FluidsData.rev). */
export async function writeFluids(data: FluidsData, rev: string = shortId()) {
  data.rev = rev;
  await writeScene({ [FLUIDS_KEY]: data });
}

/** Modifie les fluides de la scène (MJ seulement). */
export async function updateFluids(change: (data: FluidsData) => void): Promise<FluidsData> {
  const data = await readFluids();
  change(data);
  await writeFluids(data);
  return data;
}

export function onFluidsChange(callback: (data: FluidsData) => void) {
  return OBR.scene.onMetadataChange((metadata) => callback(parseFluids(metadata[FLUIDS_KEY])));
}

// --- Son, sous sa propre clé ---------------------------------------------------------------------

export async function readSound(): Promise<SoundState> {
  return parseSound((await OBR.scene.getMetadata())[SOUND_KEY]);
}

/** Modifie le son de la scène (MJ seulement). */
export async function updateSound(change: (data: SoundState) => void): Promise<SoundState> {
  const metadata = await OBR.scene.getMetadata();
  const data = parseSound(metadata[SOUND_KEY]);
  change(data);
  await writeScene({ [SOUND_KEY]: data }, metadata);
  return data;
}

export function onSoundChange(callback: (data: SoundState) => void) {
  return OBR.scene.onMetadataChange((metadata) => callback(parseSound(metadata[SOUND_KEY])));
}
