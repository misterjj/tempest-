// Onglet Sons du MJ (POC) : les ambiances sonores de la scène, leurs curseurs, et ce qu'en dit le
// navigateur de chaque joueur. Le panneau lui passe les clics et les curseurs qui le concernent.

import OBR from "@owlbear-rodeo/sdk";
import { SOUND_CHANNEL, type SoundMessage, type SoundStatus } from "../channels";
import { t } from "../i18n";
import { writeScene } from "../scene-state";
import { LINK, SETS, SOURCE_SOUNDS, linkName, setById, sourceSoundById } from "../sound/sets";
import { MAX_SPILL, SOUND_KEY, SOURCE_ITEM_KEY, emptySound, newAmbience, newLinkAmbience, parseSound, soundOf, unlockedSources, type SoundSource, type SoundState } from "../sound/state";
import { checkLink } from "../sound/link-check";
import { isPremium } from "../premium";
import { isSoundDebug, setSoundDebug } from "../local";
import { SCENE_ZONE } from "../state";
import { ZONES_KEY, parseZones, type Zone } from "../zones";
import { icon } from "./icons";

const escape = (text: string) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const percent = (value: number) => `${Math.round(value * 100)} %`;

let sound: SoundState = emptySound();
/** Réponses des pages de fond : joueur → nom, rôle, état du son chez lui. */
const statuses = new Map<string, { name: string; role: string; status: SoundStatus }>();
let redraw = () => {};
/** Noms des objets de la carte, pour les sons qui y sont posés. */
let itemNames = new Map<string, string>();
/** Pions de la carte (calque des personnages), pour l'écoute des joueurs. */
let tokens: { id: string; name: string }[] = [];
/**
 * Liens directs en cours de saisie : ce qui est tapé (gardé d'un dessin à l'autre), et ce qu'a dit
 * la vérification. Clé : "ambience" pour l'ajout d'une ambiance, ou l'identifiant d'une source.
 */
const linkDrafts = new Map<string, string>();
const linkNotes = new Map<string, { text: string; error: boolean }>();
/** Sources dont le MJ a choisi « Lien direct… » sans avoir encore donné de lien valable. */
const linkEditing = new Set<string>();

/** Nom affiché d'une ambiance ou d'un son par lien. */
const linkTitle = (entry: { url?: string; name?: string }) => entry.name || linkName(entry.url ?? "");

/** Champ de lien direct, avec son bouton et ce qu'a dit la vérification. */
function linkField(key: string, value: string, button: string) {
  const note = linkNotes.get(key);
  return `
    <div class="link-row">
      <input type="url" data-link-draft="${escape(key)}" value="${escape(linkDrafts.get(key) ?? value)}" placeholder="${t("sound.link.placeholder")}" ${isPremium() ? "" : "disabled"} />
      <button type="button" class="stop" data-link-use="${escape(key)}" ${isPremium() ? "" : "disabled"}>${button}</button>
    </div>
    ${note ? `<p class="hint flush ${note.error ? "link-error" : ""}">${escape(note.text)}</p>` : ""}`;
}

/** Vérifie le lien tapé, puis le donne à `use` s'il est bon ; sinon dit pourquoi. */
async function tryLink(key: string, use: (url: string) => void) {
  const raw = document.querySelector<HTMLInputElement>(`[data-link-draft="${CSS.escape(key)}"]`)?.value ?? linkDrafts.get(key) ?? "";
  linkDrafts.set(key, raw);
  linkNotes.set(key, { text: t("sound.link.checking"), error: false });
  redraw();
  const check = await checkLink(raw);
  if (check.result === "ok") {
    linkNotes.delete(key);
    linkDrafts.delete(key);
    use(check.url);
    return;
  }
  const text = check.result === "missing" ? t("sound.link.missing", { status: check.status }) : t(`sound.link.${check.result}`);
  linkNotes.set(key, { text, error: true });
  redraw();
}

/** Zones peintes de la scène, pour y mettre une ambiance. */
let zones: Zone[] = [];
/** Joueurs connectés, hors MJ qui regarde ce panneau. */
let party: { id: string; name: string }[] = [];

const tokensOf = (items: { id: string; name: string; layer: string }[]) =>
  items.filter((item) => item.layer === "CHARACTER").map((item) => ({ id: item.id, name: item.name })).sort((a, b) => a.name.localeCompare(b.name));
/** Son tout juste posé depuis le menu : l'onglet descend jusqu'à sa carte, dès qu'elle est là. */
let reveal: string | undefined;

/** Montre la carte de ce son, quand l'état qui la contient sera arrivé. */
export function revealSource(id: string) {
  reveal = id;
}

function revealNow() {
  if (!reveal) return;
  const card = document.querySelector<HTMLElement>(`[data-source-card="${CSS.escape(reveal)}"]`);
  if (!card) return;
  reveal = undefined;
  card.scrollIntoView({ block: "center", behavior: "smooth" });
  card.classList.add("just-added");
  setTimeout(() => card.classList.remove("just-added"), 1600);
}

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

/** Écoute des joueurs : le pion depuis lequel chacun entend les sons posés. */
function earsSection() {
  // Joueurs connectés, et ceux qui ont un pion choisi même s'ils sont partis.
  const people = new Map(party.map((player) => [player.id, player.name]));
  for (const [id, ear] of Object.entries(sound.ears)) if (!people.has(id)) people.set(id, ear.name);
  const rows = [...people.entries()]
    .sort((a, b) => a[1].localeCompare(b[1]))
    .map(([id, name]) => {
      const chosen = sound.ears[id]?.item;
      const gone = chosen && !tokens.some((token) => token.id === chosen);
      return `
      <label class="field-row shape-row">
        <span>${escape(name || "—")}</span>
        <select data-ear="${escape(id)}" data-ear-name="${escape(name)}" ${isPremium() ? "" : "disabled"}>
          <option value="">${t("sound.ears.auto")}</option>
          ${gone ? `<option value="${escape(chosen!)}" selected>${t("sound.source.missing")}</option>` : ""}
          ${tokens.map((token) => `<option value="${token.id}"${token.id === chosen ? " selected" : ""}>${escape(token.name || "—")}</option>`).join("")}
        </select>
      </label>`;
    })
    .join("");
  return `
    <p class="label add-label">${t("sound.ears")}${isPremium() ? "" : ` · 🔒 ${t("premium.title")}`}</p>
    ${rows ? `<div class="sound-ears">${rows}</div>` : `<p class="hint flush">${t("sound.ears.none")}</p>`}
    <p class="hint flush">${t(isPremium() ? "sound.ears.help" : "premium.earsLocked")}</p>`;
}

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
  const set = setById(entry.set);
  const link = entry.set === LINK;
  const name = set ? set.name : linkTitle(entry);
  const title = set ? set.text : (entry.url ?? "");
  const thunder = !!set?.layers.some((layer) => "thunder" in layer && layer.thunder);
  const inZone = entry.zone !== SCENE_ZONE;
  const zone = zones.find((candidate) => candidate.id === entry.zone);
  const locked = (inZone || link) && !isPremium();
  const summary = locked ? `🔒 ${t("premium.sourceMuted")}` : inZone && !zone ? t("sound.zone.missing") : percent(entry.mix);
  // Le choix de la zone, dès que la scène en a (ou que l'ambiance en visait une).
  const zoneRow = zones.length || inZone ? `
        <label class="field-row shape-row">
          <span>${t("sound.zone")}</span>
          <select data-sound-zone="${id}">
            <option value="${SCENE_ZONE}">${t("zone.scene")}</option>
            ${inZone && !zone ? `<option value="${escape(entry.zone)}" selected>${t("sound.zone.missing")}</option>` : ""}
            ${zones.map((candidate) => `<option value="${escape(candidate.id)}"${candidate.id === entry.zone ? " selected" : ""} ${isPremium() || candidate.id === entry.zone ? "" : "disabled"}>${escape(candidate.name || "—")}${isPremium() ? "" : " 🔒"}</option>`).join("")}
          </select>
        </label>
        ${inZone ? `
        <label class="switch">
          <input type="checkbox" data-sound-cover="${id}" ${entry.cover ? "checked" : ""} />
          <span>${t("sound.cover")}</span>
        </label>
        <label class="field">
          <span class="field-row">${t("sound.spill")}<span class="value" data-value="sound:${id}:spill">${t("sound.source.cells", { n: entry.spill })}</span></span>
          <input type="range" data-range="sound:${id}:spill" min="0" max="${MAX_SPILL}" step="1" value="${entry.spill}" />
        </label>
        <p class="hint flush">${t(locked && !link ? "premium.zonesLocked" : "sound.zone.hint")}</p>` : ""}` : "";
  return `
    <div class="card ${entry.enabled && !locked ? "" : "off"}">
      <div class="card-head">
        <span class="card-title sound-title" title="${escape(title)}">${inZone || link ? `<span class="source-name">${escape(name)}<small>${escape([link ? t("sound.link") : "", inZone ? (zone ? zone.name || "—" : t("sound.zone.missing")) : ""].filter(Boolean).join(" · "))}</small></span>` : escape(name)}<span class="summary">${summary}</span></span>
        ${thunder ? `<button type="button" class="icon-button" data-sound-strike="${id}" title="${t("sound.strike")}" ${entry.enabled && sound.on ? "" : "disabled"}>${icon("burst-lightning")}</button>` : ""}
        <button type="button" class="icon-button" data-sound-toggle="${id}" aria-pressed="${!entry.enabled}" title="${t(entry.enabled ? "sound.mute" : "sound.unmute")}">${icon(entry.enabled ? "eye" : "eyeOff")}</button>
        <button type="button" class="icon-button danger" data-sound-delete="${id}" title="${t("sound.delete")}">${icon("trash")}</button>
      </div>
      <div class="card-body">
        ${zoneRow}
        ${range(`sound:${id}:mix`, entry.mix, 1.5, t("sound.mix"))}
        ${(set?.layers ?? []).map((layer) => range(`sound:${id}:${layer.key}`, entry.values[layer.key] ?? layer.value, 1, layer.label)).join("")}
        ${link && locked ? `<p class="hint flush">${t("premium.linksLocked")}</p>` : ""}
        ${"distance" in entry.values ? range(`sound:${id}:distance`, entry.values.distance, 1, t("sound.distance")) : ""}
      </div>
    </div>`;
}

function sourceCard(source: SoundSource) {
  const name = itemNames.get(source.item);
  const id = source.id;
  const cells = (n: number) => t("sound.source.cells", { n });
  const locked = !unlockedSources(sound, isPremium()).includes(source);
  const link = source.sound === LINK;
  const editing = link || linkEditing.has(source.id);
  const soundName = link ? linkTitle(source) : (soundOf(source)?.name ?? "");
  return `
    <div class="card ${source.enabled && !locked ? "" : "off"}" data-source-card="${id}">
      <div class="card-head">
        <button type="button" class="card-title sound-title" data-source-select="${source.item}" ${name === undefined ? "disabled" : ""}>
          ${icon("speaker")}<span class="source-name">${escape(soundName)}<small>${escape(name === undefined ? t("sound.source.missing") : name || "—")}</small></span>
          <span class="summary">${locked ? `🔒 ${t("premium.sourceMuted")}` : cells(source.radius)}</span>
        </button>
        <button type="button" class="icon-button" data-source-find="${source.item}" title="${t("sound.source.find")}" ${name === undefined ? "disabled" : ""}>${icon("target")}</button>
        <button type="button" class="icon-button" data-source-toggle="${id}" aria-pressed="${!source.enabled}" title="${t(source.enabled ? "sound.mute" : "sound.unmute")}">${icon(source.enabled ? "eye" : "eyeOff")}</button>
        <button type="button" class="icon-button danger" data-source-delete="${id}" title="${t("sound.delete")}">${icon("trash")}</button>
      </div>
      <div class="card-body">
        <label class="field-row shape-row">
          <span>${t("sound.source.sound")}</span>
          <select data-source-sound="${id}">
            ${SOURCE_SOUNDS.map((sound) => `<option value="${sound.id}"${sound.id === source.sound && !editing ? " selected" : ""}>${escape(sound.name)}</option>`).join("")}
            <option value="${LINK}"${editing ? " selected" : ""}>${t("sound.link.option")}${isPremium() ? "" : " 🔒"}</option>
          </select>
        </label>
        ${editing ? linkField(id, source.url ?? "", t("sound.link.use")) : ""}
        <label class="field">
          <span class="field-row">${t("sound.source.radius")}<span class="value" data-value="sound:source:${id}:radius">${cells(source.radius)}</span></span>
          <input type="range" data-range="sound:source:${id}:radius" min="1" max="40" step="1" value="${source.radius}" />
        </label>
        ${range(`sound:source:${id}:volume`, source.volume, 1.5, t("sound.source.volume"))}
      </div>
    </div>`;
}

export function soundTab() {
  if (reveal) setTimeout(revealNow);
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
    <p class="label add-label">${t("sound.sources")}</p>
    ${sound.sources.length ? `<div class="cards">${sound.sources.map(sourceCard).join("")}</div>` : ""}
    <p class="hint flush">${t("sound.sourcesHelp")}</p>
    ${sound.sources.length ? earsSection() : ""}
    ${sound.sources.length || sound.ambiences.some((ambience) => ambience.zone !== SCENE_ZONE) ? `
    <label class="switch">
      <input type="checkbox" id="sound-debug" ${isSoundDebug() ? "checked" : ""} />
      <span>${t("sound.debug")}</span>
    </label>
    <p class="hint flush">${t("sound.debug.hint")}</p>` : ""}
    <p class="label add-label">${t("sound.ambiences")}</p>
    ${sound.ambiences.length ? `<div class="cards">${sound.ambiences.map((ambience) => ambienceCard(ambience.id)).join("")}</div>` : `<p class="hint flush">${t("sound.empty")}</p>`}
    <p class="label add-label">${t("sound.add")}</p>
    <div class="add-row">
      ${SETS.map((set) => `<button type="button" class="stop" data-sound-add="${set.id}" title="${escape(set.text)}">${escape(set.name)}</button>`).join("")}
    </div>
    <p class="label add-label">${t("sound.link")}${isPremium() ? "" : ` · 🔒 ${t("premium.title")}`}</p>
    ${linkField("ambience", "", t("sound.link.add"))}
    <p class="hint flush">${t(isPremium() ? "sound.link.hint" : "premium.linksLocked")}</p>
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
  } else if (data.sourceToggle) change((draft) => {
    const source = draft.sources.find((candidate) => candidate.id === data.sourceToggle);
    if (source) source.enabled = !source.enabled;
  });
  else if (data.sourceDelete) {
    const item = sound.sources.find((source) => source.id === data.sourceDelete)?.item;
    change((draft) => (draft.sources = draft.sources.filter((source) => source.id !== data.sourceDelete)));
    if (item && itemNames.has(item)) OBR.scene.items.updateItems([item], (items) => items.forEach((one) => delete one.metadata[SOURCE_ITEM_KEY])).catch(console.error);
  } else if (data.sourceSelect || data.sourceFind) {
    const item = (data.sourceSelect ?? data.sourceFind)!;
    OBR.player.select([item]).catch(console.error);
    // Retrouver : la vue se cadre sur l'objet et sa portée.
    if (data.sourceFind) {
      const source = sound.sources.find((candidate) => candidate.item === item);
      OBR.scene.items
        .getItemBounds([item])
        .then(async (bounds) => {
          const reach = (source?.radius ?? 3) * (await OBR.scene.grid.getDpi());
          const { x, y } = bounds.center;
          return OBR.viewport.animateToBounds({ min: { x: x - reach, y: y - reach }, max: { x: x + reach, y: y + reach }, width: reach * 2, height: reach * 2, center: bounds.center });
        })
        .catch(console.error);
    }
  }
  else if (data.linkUse === "ambience") void tryLink("ambience", (url) => change((draft) => draft.ambiences.push(newLinkAmbience(url, linkName(url)))));
  else if (data.linkUse) {
    const id = data.linkUse;
    void tryLink(id, (url) => {
      linkEditing.delete(id);
      change((draft) => {
        const source = draft.sources.find((candidate) => candidate.id === id);
        if (source) Object.assign(source, { sound: LINK, url, name: linkName(url) });
      });
    });
  }
  else if (button.id === "sound-ask") ask();
  else return false;
  return true;
}

/** Interrupteur « Son pour tous » : vrai s'il était pour cet onglet. */
export function onSoundChangeInput(input: HTMLInputElement | HTMLSelectElement) {
  if (input instanceof HTMLInputElement && input.id === "sound-on") change((draft) => (draft.on = input.checked));
  else if (input instanceof HTMLInputElement && input.id === "sound-weather") change((draft) => (draft.weather = input.checked));
  else if (input instanceof HTMLInputElement && input.id === "sound-debug") setSoundDebug(input.checked);
  else if (input.dataset.soundZone || input.dataset.soundCover) {
    const id = (input.dataset.soundZone ?? input.dataset.soundCover)!;
    change((draft) => {
      const entry = draft.ambiences.find((ambience) => ambience.id === id);
      if (!entry) return;
      if (input.dataset.soundZone) entry.zone = input.value;
      else if (input instanceof HTMLInputElement) entry.cover = input.checked;
    });
  }
  else if (input.dataset.ear) {
    const player = input.dataset.ear, name = input.dataset.earName ?? "";
    change((draft) => {
      if (input.value) draft.ears[player] = { item: input.value, name };
      else delete draft.ears[player];
    });
  } else if (input.dataset.linkDraft) {
    linkDrafts.set(input.dataset.linkDraft, input.value);
  } else if (input.dataset.sourceSound) {
    const id = input.dataset.sourceSound;
    // « Lien direct… » : le champ apparaît, le son ne change qu'avec un lien vérifié.
    if (input.value === LINK) {
      linkEditing.add(id);
      redraw();
      return true;
    }
    linkEditing.delete(id);
    linkNotes.delete(id);
    const sound = sourceSoundById(input.value);
    change((draft) => {
      const source = draft.sources.find((candidate) => candidate.id === id);
      // Un autre son : sa portée proposée avec (le lien éventuel est oublié).
      if (source && sound) {
        Object.assign(source, { sound: sound.id, radius: sound.radius });
        delete source.url;
        delete source.name;
      }
    });
  } else return false;
  return true;
}

/** Un curseur `sound:…` : vrai s'il était pour cet onglet. */
export function onSoundRange(key: string, value: number) {
  if (!key.startsWith("sound:")) return false;
  if (key.startsWith("sound:source:")) {
    const [, , id, field] = key.split(":");
    change((draft) => {
      const source = draft.sources.find((candidate) => candidate.id === id);
      if (source && field === "radius") source.radius = value;
      if (source && field === "volume") source.volume = value;
    }, false);
    const shown = document.querySelector<HTMLElement>(`[data-value="${CSS.escape(key)}"]`);
    const text = field === "radius" ? t("sound.source.cells", { n: value }) : percent(value);
    if (shown) shown.textContent = text;
    if (field === "radius") {
      const summary = shown?.closest(".card")?.querySelector<HTMLElement>(".summary");
      if (summary) summary.textContent = text;
    }
    return true;
  }
  const [, id, field] = key.split(":");
  change((draft) => {
    if (id === "volume") draft.volume = value;
    if (id === "weatherVolume") draft.weatherVolume = value;
    const entry = draft.ambiences.find((ambience) => ambience.id === id);
    if (!entry) return;
    if (field === "mix") entry.mix = value;
    else if (field === "spill") entry.spill = value;
    else entry.values[field] = value;
  }, false);
  const shown = document.querySelector<HTMLElement>(`[data-value="${CSS.escape(key)}"]`);
  if (shown) shown.textContent = field === "spill" ? t("sound.source.cells", { n: value }) : percent(value);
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
    const nextZones = parseZones(metadata[ZONES_KEY]).zones;
    // Une zone créée, renommée ou supprimée : les choix de zone changent.
    const names = (list: Zone[]) => JSON.stringify(list.map((zone) => [zone.id, zone.name]));
    if (names(nextZones) !== names(zones)) {
      zones = nextZones;
      if (!isHolding()) redraw();
    }
    const next = parseSound(metadata[SOUND_KEY]);
    const text = JSON.stringify(next);
    if (written.includes(text) || isHolding() || timer || text === JSON.stringify(sound)) return;
    sound = next;
    redraw();
  });
  const load = async () => {
    if (!(await OBR.scene.isReady())) return;
    const metadata = await OBR.scene.getMetadata();
    sound = parseSound(metadata[SOUND_KEY]);
    zones = parseZones(metadata[ZONES_KEY]).zones;
    const items = await OBR.scene.items.getItems();
    itemNames = new Map(items.map((item) => [item.id, item.name]));
    tokens = tokensOf(items);
    redraw();
    ask();
  };
  // Noms des porteurs : seulement si l'un d'eux change (pas à chaque déplacement).
  OBR.scene.items.onChange((items) => {
    const next = new Map(items.map((item) => [item.id, item.name]));
    const nextTokens = tokensOf(items);
    const relevant = sound.sources.some((source) => next.get(source.item) !== itemNames.get(source.item)) || JSON.stringify(nextTokens) !== JSON.stringify(tokens);
    itemNames = next;
    tokens = nextTokens;
    if (relevant && !isHolding()) redraw();
  });
  const followParty = (players: { id: string; name: string; role: string }[]) => {
    party = players.filter((player) => player.role !== "GM").map((player) => ({ id: player.id, name: player.name }));
    if (!isHolding()) redraw();
  };
  OBR.party.onChange(followParty);
  followParty(await OBR.party.getPlayers());
  OBR.scene.onReadyChange(() => load().catch(console.error));
  await load();
}
