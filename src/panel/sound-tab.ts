// Onglet Sons du MJ (POC) : les ambiances sonores de la scène, leurs curseurs, et ce qu'en dit le
// navigateur de chaque joueur. Le panneau lui passe les clics et les curseurs qui le concernent.

import OBR from "@owlbear-rodeo/sdk";
import { SOUND_CHANNEL, type SoundMessage, type SoundStatus } from "../channels";
import { t } from "../i18n";
import { writeScene } from "../scene-state";
import { SETS, setById } from "../sound/sets";
import { SOUND_KEY, emptySound, newAmbience, parseSound, type SoundState } from "../sound/state";
import { icon } from "./icons";

const escape = (text: string) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const percent = (value: number) => `${Math.round(value * 100)} %`;

let sound: SoundState = emptySound();
/** Réponses des pages de fond : joueur → nom, rôle, état du son chez lui. */
const statuses = new Map<string, { name: string; role: string; status: SoundStatus }>();
let redraw = () => {};

// --- Écriture, au plus toutes les 120 ms, sans redessiner sur ses propres échos ----------------

const written: string[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;

function writeNow() {
  clearTimeout(timer);
  timer = undefined;
  const text = JSON.stringify(sound);
  written.push(text);
  if (written.length > 30) written.shift();
  writeScene({ [SOUND_KEY]: sound }).catch((error) => console.error("[Tempest!] son", error));
}

function change(apply: (data: SoundState) => void, rerender = true) {
  apply(sound);
  if (rerender) redraw();
  if (!timer) timer = setTimeout(writeNow, 120);
}

// --- Affichage ---------------------------------------------------------------------------------

const range = (id: string, value: number, max: number, label: string) => `
  <label class="field">
    <span class="field-row">${escape(label)}<span class="value" data-value="${id}">${percent(value)}</span></span>
    <input type="range" data-range="${id}" min="0" max="${max}" step="0.01" value="${value}" />
  </label>`;

function playersList() {
  const rows = [...statuses.values()]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(({ name, role, status }) => `<li><span>${escape(name)}${role === "GM" ? " (MJ)" : ""}</span><span class="sound-status ${status}">${t(`sound.status.${status}`)}</span></li>`)
    .join("");
  return `
    <div class="field-row sound-players-head">
      <p class="label">${t("sound.players")}</p>
      <button type="button" class="text-button" id="sound-ask">${t("sound.check")}</button>
    </div>
    ${rows ? `<ul class="sound-players">${rows}</ul>` : `<p class="hint flush">${t("sound.noAnswer")}</p>`}`;
}

function ambienceCard(id: string) {
  const entry = sound.ambiences.find((ambience) => ambience.id === id)!;
  const set = setById(entry.set)!;
  const thunder = set.layers.some((layer) => "thunder" in layer && layer.thunder);
  return `
    <div class="card ${entry.enabled ? "" : "off"}">
      <div class="card-head">
        <span class="card-title sound-title" title="${escape(set.text)}">${escape(set.name)}<span class="summary">${percent(entry.mix)}</span></span>
        ${thunder ? `<button type="button" class="icon-button" data-sound-strike="${id}" title="${t("sound.strike")}" ${entry.enabled && sound.on ? "" : "disabled"}>${icon("burst-lightning")}</button>` : ""}
        <button type="button" class="icon-button" data-sound-toggle="${id}" aria-pressed="${!entry.enabled}" title="${t(entry.enabled ? "sound.mute" : "sound.unmute")}">${icon(entry.enabled ? "eye" : "eyeOff")}</button>
        <button type="button" class="icon-button danger" data-sound-delete="${id}" title="${t("sound.delete")}">${icon("trash")}</button>
      </div>
      <div class="card-body">
        ${range(`sound:${id}:mix`, entry.mix, 1.5, t("sound.mix"))}
        ${set.layers.map((layer) => range(`sound:${id}:${layer.key}`, entry.values[layer.key] ?? layer.value, 1, layer.label)).join("")}
        ${"distance" in entry.values ? range(`sound:${id}:distance`, entry.values.distance, 1, t("sound.distance")) : ""}
      </div>
    </div>`;
}

export function soundTab() {
  return `
    <label class="switch big">
      <input type="checkbox" id="sound-on" ${sound.on ? "checked" : ""} />
      <span>${t("sound.forAll")}</span>
    </label>
    ${range("sound:volume", sound.volume, 1.5, t("sound.volume"))}
    <section class="settings sound-weather">
      <label class="switch">
        <input type="checkbox" id="sound-weather" ${sound.weather ? "checked" : ""} />
        <span>${t("sound.weather")}</span>
      </label>
      ${sound.weather ? range("sound:weatherVolume", sound.weatherVolume, 1.5, t("sound.weatherVolume")) : ""}
      <p class="hint flush">${t("sound.weatherHint")}</p>
    </section>
    <p class="label add-label">${t("sound.ambiences")}</p>
    ${sound.ambiences.length ? `<div class="cards">${sound.ambiences.map((ambience) => ambienceCard(ambience.id)).join("")}</div>` : `<p class="hint flush">${t("sound.empty")}</p>`}
    <p class="label add-label">${t("sound.add")}</p>
    <div class="add-row">
      ${SETS.map((set) => `<button type="button" class="stop" data-sound-add="${set.id}" title="${escape(set.text)}">${escape(set.name)}</button>`).join("")}
    </div>
    ${playersList()}`;
}

// --- Gestes ------------------------------------------------------------------------------------

/** Un clic du panneau : vrai s'il était pour cet onglet. */
export function onSoundClick(button: HTMLButtonElement) {
  const data = button.dataset;
  if (data.soundAdd) change((draft) => draft.ambiences.push(newAmbience(data.soundAdd!)));
  else if (data.soundToggle) change((draft) => {
    const entry = draft.ambiences.find((ambience) => ambience.id === data.soundToggle);
    if (entry) entry.enabled = !entry.enabled;
  });
  else if (data.soundDelete) change((draft) => (draft.ambiences = draft.ambiences.filter((ambience) => ambience.id !== data.soundDelete)));
  else if (data.soundStrike) {
    const message: SoundMessage = { type: "strike", ambience: data.soundStrike };
    OBR.broadcast.sendMessage(SOUND_CHANNEL, message, { destination: "ALL" }).catch(console.error);
  } else if (button.id === "sound-ask") ask();
  else return false;
  return true;
}

/** Interrupteur « Son pour tous » : vrai s'il était pour cet onglet. */
export function onSoundChangeInput(input: HTMLInputElement) {
  if (input.id === "sound-on") change((draft) => (draft.on = input.checked));
  else if (input.id === "sound-weather") change((draft) => (draft.weather = input.checked));
  else return false;
  return true;
}

/** Un curseur `sound:…` : vrai s'il était pour cet onglet. */
export function onSoundRange(key: string, value: number) {
  if (!key.startsWith("sound:")) return false;
  const [, id, field] = key.split(":");
  change((draft) => {
    if (id === "volume") draft.volume = value;
    if (id === "weatherVolume") draft.weatherVolume = value;
    const entry = draft.ambiences.find((ambience) => ambience.id === id);
    if (!entry) return;
    if (field === "mix") entry.mix = value;
    else entry.values[field] = value;
  }, false);
  const shown = document.querySelector<HTMLElement>(`[data-value="${CSS.escape(key)}"]`);
  if (shown) shown.textContent = percent(value);
  if (field === "mix") {
    const summary = shown?.closest(".card")?.querySelector<HTMLElement>(".summary");
    if (summary) summary.textContent = percent(value);
  }
  return true;
}

/** Curseur relâché : l'écriture en attente part tout de suite. */
export const flushSound = () => timer && writeNow();

function ask() {
  statuses.clear();
  redraw();
  const message: SoundMessage = { type: "ask" };
  OBR.broadcast.sendMessage(SOUND_CHANNEL, message, { destination: "ALL" }).catch(console.error);
}

/**
 * Suit le son de la scène et les réponses des joueurs. `rerender` redessine l'onglet s'il est
 * affiché ; `isHolding` dit si un curseur est tenu (on ne redessine pas sous le doigt).
 */
export async function startSoundTab(rerender: () => void, isHolding: () => boolean) {
  redraw = rerender;
  OBR.broadcast.onMessage(SOUND_CHANNEL, ({ data }) => {
    const message = data as SoundMessage;
    if (message.type !== "status") return;
    statuses.set(message.player, { name: message.name, role: message.role, status: message.status });
    if (!isHolding()) redraw();
  });
  OBR.scene.onMetadataChange((metadata) => {
    const next = parseSound(metadata[SOUND_KEY]);
    const text = JSON.stringify(next);
    if (written.includes(text) || isHolding() || timer || text === JSON.stringify(sound)) return;
    sound = next;
    redraw();
  });
  const load = async () => {
    if (!(await OBR.scene.isReady())) return;
    sound = parseSound((await OBR.scene.getMetadata())[SOUND_KEY]);
    redraw();
    ask();
  };
  OBR.scene.onReadyChange(() => load().catch(console.error));
  await load();
}
