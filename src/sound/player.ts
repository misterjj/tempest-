// Lecteur de la page de fond : joue chez chaque client les ambiances sonores lancées par le MJ, et
// les sons de la météo de la scène (le tonnerre tombe avec les éclairs, voir lightning.ts).
// Il suit l'état du son de la scène, le volume propre au joueur, et dit au MJ si le navigateur bloque
// le son (tant que la page n'a pas reçu de clic, sauf permission « autoplay » d'Owlbear).

import OBR from "@owlbear-rodeo/sdk";
import { BURST_CHANNEL, SOUND_CHANNEL, type BurstMessage, type SoundMessage, type SoundStatus } from "../channels";
import { strikesBetween } from "../lightning";
import { STATE_KEY, parseState, type TempestState } from "../state";
import { isSoundMuted, onLocalChange, soundVolume } from "../local";
import { Engine } from "./engine";
import { setById } from "./sets";
import { SOUND_KEY, emptySound, parseSound, type SoundState } from "./state";

/** Où sont les prises : en développement, servies par vite (vite.config.ts) depuis tempest-sons. */
const SOUNDS_URL = import.meta.env.VITE_SONS_URL ?? "/sons/";

let ctx: AudioContext | undefined;
let engine: Engine | undefined;
let sound: SoundState = emptySound();
let scene: TempestState | undefined;
let status: SoundStatus = "silent";

/** Ce qui doit jouer ici : rien si le MJ a coupé, ou si ce joueur a coupé le son chez lui. */
const wanted = () => (sound.on && !isSoundMuted() ? sound.ambiences.filter((ambience) => ambience.enabled) : []);

/** La météo s'entend-elle ici ? */
const weatherHeard = () => sound.on && sound.weather && !isSoundMuted();

/**
 * Météo entendue : l'intensité la plus forte de chaque météo affichée (scène et zones, sans
 * distance pour l'instant), et la fréquence d'éclairs la plus forte.
 */
function weatherNow() {
  const levels: Record<string, number> = {};
  let lightning = 0;
  if (weatherHeard() && scene && !scene.paused) {
    for (const effect of scene.weather) {
      if (!effect.enabled) continue;
      levels[effect.kind] = Math.max(levels[effect.kind] ?? 0, effect.intensity);
      lightning = Math.max(lightning, effect.options.lightning ?? 0);
    }
  }
  return { levels, lightning };
}

const anything = () => {
  const { levels, lightning } = weatherNow();
  return wanted().length > 0 || lightning > 0 || Object.values(levels).some((level) => level > 0);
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
  for (const entry of playing) {
    const set = setById(entry.set);
    if (!set) continue;
    const ambience = await player.ambience(entry.id, set);
    // L'état a pu changer pendant le chargement.
    if (!wanted().some((candidate) => candidate.id === entry.id)) continue;
    const current = sound.ambiences.find((candidate) => candidate.id === entry.id) ?? entry;
    ambience.mixLevel = current.mix;
    ambience.apply(current.values);
    ambience.toggle(true);
  }
  const sounds = player.weather;
  sounds.volume = sound.weatherVolume;
  if (weather.lightning > 0) await sounds.loadThunder();
  await sounds.apply(weatherNow().levels);
  await report(statusNow());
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
    else if (message.type === "strike" && wanted().some((ambience) => ambience.id === message.ambience)) engine?.ambiences.get(message.ambience)?.strike();
  });
  OBR.broadcast.onMessage(BURST_CHANNEL, ({ data }) => {
    if ((data as BurstMessage).kind === "lightning") burstThunder().catch(console.error);
  });
  onLocalChange(reapply);
  const load = async () => {
    const ready = await OBR.scene.isReady();
    const metadata = ready ? await OBR.scene.getMetadata() : {};
    sound = ready ? parseSound(metadata[SOUND_KEY]) : emptySound();
    scene = ready ? parseState(metadata[STATE_KEY]) : undefined;
    reapply();
  };
  OBR.scene.onReadyChange(() => load().catch(console.error));
  OBR.scene.onMetadataChange((metadata) => {
    const next = parseSound(metadata[SOUND_KEY]);
    const nextScene = parseState(metadata[STATE_KEY]);
    // Seule la météo compte ici : l'heure ou les lumières changent sans toucher au son.
    const heard = (state: TempestState | undefined) => JSON.stringify(state && [state.paused, state.weather.map((e) => [e.kind, e.enabled, e.intensity, e.options.lightning ?? 0])]);
    if (JSON.stringify(next) === JSON.stringify(sound) && heard(nextScene) === heard(scene)) return;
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
