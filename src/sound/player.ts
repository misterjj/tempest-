// Lecteur de la page de fond : joue chez chaque client les ambiances sonores lancées par le MJ.
// Il suit l'état du son de la scène, le volume propre au joueur, et dit au MJ si le navigateur bloque
// le son (tant que la page n'a pas reçu de clic, sauf permission « autoplay » d'Owlbear).

import OBR from "@owlbear-rodeo/sdk";
import { SOUND_CHANNEL, type SoundMessage, type SoundStatus } from "../channels";
import { isSoundMuted, onLocalChange, soundVolume } from "../local";
import { Engine } from "./engine";
import { setById } from "./sets";
import { SOUND_KEY, emptySound, parseSound, type SoundState } from "./state";

/** Où sont les prises : en développement, servies par vite (vite.config.ts) depuis tempest-sons. */
const SOUNDS_URL = import.meta.env.VITE_SONS_URL ?? "/sons/";

let ctx: AudioContext | undefined;
let engine: Engine | undefined;
let sound: SoundState = emptySound();
let status: SoundStatus = "silent";

/** Ce qui doit jouer ici : rien si le MJ a coupé, ou si ce joueur a coupé le son chez lui. */
const wanted = () => (sound.on && !isSoundMuted() ? sound.ambiences.filter((ambience) => ambience.enabled) : []);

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
    setInterval(() => engine?.pump(ctx!.currentTime + 1.5), 250);
  }
  return { ctx, engine: engine! };
}

const statusNow = (): SoundStatus => (!wanted().length ? "silent" : ctx?.state === "running" ? "playing" : "blocked");

let applying = Promise.resolve();

/** Met le lecteur d'accord avec l'état : ambiances à lancer, à régler, à couper ou à oublier. */
async function apply() {
  const playing = wanted();
  if (!playing.length && !ctx) return report("silent");
  const { ctx: context, engine: player } = audio();
  player.volume = sound.volume * soundVolume();
  const ids = new Set(playing.map((ambience) => ambience.id));
  for (const id of [...player.ambiences.keys()]) if (!sound.ambiences.some((ambience) => ambience.id === id)) player.remove(id);
  for (const ambience of sound.ambiences) if (!ids.has(ambience.id)) player.ambiences.get(ambience.id)?.toggle(false);
  if (playing.length) {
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
  await report(statusNow());
}

const reapply = () => (applying = applying.then(apply).catch((error) => console.error("[Tempest!] son", error)));

export async function startSound() {
  OBR.broadcast.onMessage(SOUND_CHANNEL, ({ data }) => {
    const message = data as SoundMessage;
    if (message.type === "ask") void report(statusNow());
    else if (message.type === "strike" && wanted().some((ambience) => ambience.id === message.ambience)) engine?.ambiences.get(message.ambience)?.strike();
  });
  onLocalChange(reapply);
  const load = async () => {
    sound = (await OBR.scene.isReady()) ? parseSound((await OBR.scene.getMetadata())[SOUND_KEY]) : emptySound();
    if (!(await OBR.scene.isReady())) sound.ambiences = [];
    reapply();
  };
  OBR.scene.onReadyChange(() => load().catch(console.error));
  OBR.scene.onMetadataChange((metadata) => {
    const next = parseSound(metadata[SOUND_KEY]);
    if (JSON.stringify(next) === JSON.stringify(sound)) return;
    sound = next;
    reapply();
  });
  // Un clic n'importe où dans Owlbear ne passe pas par cette page : on retente de temps en temps,
  // le navigateur finit souvent par accepter une fois l'utilisateur actif sur la page.
  setInterval(() => {
    if (ctx && ctx.state !== "running" && wanted().length) ctx.resume().catch(() => {});
  }, 3000);
  await load();
}
