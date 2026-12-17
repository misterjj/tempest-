// Onglet Sons du MJ (POC) : les ambiances sonores de la scène, leurs curseurs, et ce qu'en dit le
// navigateur de chaque joueur. Le panneau lui passe les clics et les curseurs qui le concernent.

import OBR from "@owlbear-rodeo/sdk";
import { SOUND_CHANNEL, type SoundMessage, type SoundStatus } from "../channels";
import { t } from "../i18n";
import { writeScene } from "../scene-state";
import { LINK, linkName, say, setById, soundName as nameOf, sourceSoundById } from "../sound/sets";
import { SOUND_PICK_CHANNEL, openSoundBrowser, type SoundPick } from "../sound-browser/browser-modal";
import { MAX_SPILL, SOUND_KEY, SOURCE_ITEM_KEY, emptySound, newAmbience, newLinkAmbience, parseSound, soundOf, unlockedSources, type SoundSource, type SoundState } from "../sound/state";
import { checkLink } from "../sound/link-check";
import { shortId } from "../compact";
import type { MoodSound } from "../presets";
import { isPremium } from "../premium";
import { setSoundDebug } from "../local";
import { SCENE_ZONE } from "../state";
import { ZONES_KEY, parseZones, zoneBounds, type Zone } from "../zones";
import { icon } from "./icons";
import { FREE_EFFECTS, effectById } from "../sound/effects";
import { onBoardChange, readBoard, writeBoard } from "../sound/board";
import { help } from "./help";
import { openPremium, type PremiumFeature } from "../premium-modal";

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

/** Ligne dépliée (une seule à la fois) : fond sonore ou son posé. */
let openCard: string | undefined;
/** Section « Joueurs » dépliée. */
let playersOpen = false;
/** Champ « Lien direct » de l'ajout d'un fond sonore affiché. */
let linkAdding = false;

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
  openCard = id;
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
        <select data-ear="${escape(id)}" data-ear-name="${escape(name)}">
          <option value="">${t("sound.ears.auto")}</option>
          ${gone ? `<option value="${escape(chosen!)}" selected>${t("sound.source.missing")}</option>` : ""}
          ${tokens.map((token) => `<option value="${token.id}"${token.id === chosen ? " selected" : ""}>${escape(token.name || "—")}</option>`).join("")}
        </select>
      </label>`;
    })
    .join("");
  return `
    <p class="label add-label with-help">${t("sound.ears")}${isPremium() ? help(t("sound.ears.help")) : lockChip("ears")}</p>
    ${rows ? `<div class="sound-ears">${rows}</div>` : `<p class="hint flush">${t("sound.ears.none")}</p>`}`;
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

/** Cadenas d'une action réservée aux abonnés : un clic ouvre la fenêtre d'abonnement. */
const lockChip = (feature: PremiumFeature) =>
  `<button type="button" class="lock-chip" data-premium="${feature}" title="${t("premium.modal.open")}">${icon("lock")}${t("premium.title")}</button>`;

/** Le volume d'une ligne, directement sur la ligne : le geste le plus courant, sans rien déplier. */
const rowRange = (id: string, value: number, max: number, label: string) => `
  <input type="range" class="row-range" data-range="${id}" min="0" max="${max}" step="0.01" value="${value}" aria-label="${escape(label)}" />
  <span class="value row-value" data-value="${id}">${percent(value)}</span>`;

/** Flèche qui déplie les réglages d'une ligne. */
const foldButton = (id: string, open: boolean) =>
  `<button type="button" class="icon-button fold" data-sound-fold="${id}" aria-expanded="${open}" title="${t(open ? "sound.fold" : "sound.unfold")}">${icon("chevron", "chevron")}</button>`;

/** Un fond sonore de la liste a l'éclair : les autres lignes lui gardent sa place. */
const anyThunder = () => sound.ambiences.some((entry) => setById(entry.set)?.layers.some((layer) => "thunder" in layer && layer.thunder));

function ambienceCard(id: string) {
  const entry = sound.ambiences.find((ambience) => ambience.id === id)!;
  const set = setById(entry.set);
  const link = entry.set === LINK;
  const name = set ? say(set.name) : linkTitle(entry);
  const title = set ? say(set.text) : (entry.url ?? "");
  const thunder = !!set?.layers.some((layer) => "thunder" in layer && layer.thunder);
  const inZone = entry.zone !== SCENE_ZONE;
  const zone = zones.find((candidate) => candidate.id === entry.zone);
  const locked = (inZone || link) && !isPremium();
  const open = openCard === id;
  // Une piste ajoutée seule dit de quelle ambiance elle vient.
  const parent = set?.parent ? setById(set.parent) : undefined;
  const where = [link ? t("sound.link") : "", parent ? t("sound.trackOf", { set: say(parent.name) }) : "", inZone ? (zone ? zone.name || "—" : t("sound.zone.missing")) : ""]
    .filter(Boolean)
    .join(" · ");
  const sub = locked ? t("premium.sourceMuted") : where;
  // Le choix de la zone, dès que la scène en a (ou que le fond sonore en visait une).
  const zoneRow = zones.length || inZone ? `
        <div class="field-row shape-row">
          <span class="with-help">${t("sound.zone")}${help(t("sound.zone.hint"))}</span>
          <select data-sound-zone="${id}" aria-label="${t("sound.zone")}">
            <option value="${SCENE_ZONE}">${t("zone.scene")}</option>
            ${inZone && !zone ? `<option value="${escape(entry.zone)}" selected>${t("sound.zone.missing")}</option>` : ""}
            ${zones.map((candidate) => `<option value="${escape(candidate.id)}"${candidate.id === entry.zone ? " selected" : ""}>${escape(candidate.name || "—")}${isPremium() ? "" : " 🔒"}</option>`).join("")}
          </select>
        </div>
        ${inZone ? `
        <label class="switch">
          <input type="checkbox" data-sound-cover="${id}" ${entry.cover ? "checked" : ""} />
          <span>${t("sound.cover")}</span>
        </label>
        <label class="field">
          <span class="field-row">${t("sound.spill")}<span class="value" data-value="sound:${id}:spill">${t("sound.source.cells", { n: entry.spill })}</span></span>
          <input type="range" data-range="sound:${id}:spill" min="0" max="${MAX_SPILL}" step="1" value="${entry.spill}" />
        </label>
        ` : ""}` : "";
  return `
    <div class="card sound-card ${entry.enabled && !locked ? "" : "off"} ${open ? "open" : ""}" data-ambience-card="${id}">
      <div class="sound-row">
        <button type="button" class="icon-button" data-sound-toggle="${id}" aria-pressed="${!entry.enabled}" title="${t(entry.enabled ? "sound.mute" : "sound.unmute")}">${icon(entry.enabled ? "speaker" : "speakerOff")}</button>
        <button type="button" class="sound-name" data-sound-fold="${id}" title="${escape(title)}">${escape(name)}${sub ? `<small>${escape(sub)}</small>` : ""}</button>
        ${locked ? lockChip(link ? "links" : "zones") : ""}
        ${rowRange(`sound:${id}:mix`, entry.mix, 1.5, t("sound.mix"))}
        ${
          thunder
            ? `<button type="button" class="icon-button" data-sound-strike="${id}" title="${t("sound.strike")}" ${entry.enabled && sound.on ? "" : "disabled"}>${icon("burst-lightning")}</button>`
            : anyThunder()
              ? `<span class="icon-slot" aria-hidden="true"></span>`
              : ""
        }
        ${
          // Retrouver la zone sur la carte ; une place vide pour toute la scène, et les lignes restent alignées.
          inZone
            ? `<button type="button" class="icon-button" data-zone-find="${escape(entry.zone)}" title="${t("sound.zone.find")}" ${zone && zoneBounds(zone) ? "" : "disabled"}>${icon("target")}</button>`
            : `<span class="icon-slot" aria-hidden="true"></span>`
        }
        ${foldButton(id, open)}
      </div>
      ${open ? `
      <div class="card-body">
        ${zoneRow}
        ${(set?.layers ?? []).map((layer) => range(`sound:${id}:${layer.key}`, entry.values[layer.key] ?? layer.value, 1, say(layer.label))).join("")}
        ${"distance" in entry.values ? range(`sound:${id}:distance`, entry.values.distance, 1, t("sound.distance")) : ""}
        ${link ? `<p class="hint flush link-url" title="${escape(entry.url ?? "")}">${escape(entry.url ?? "")}</p>` : ""}
        <button type="button" class="text-button danger-text" data-sound-delete="${id}">${icon("trash")}${t("sound.delete")}</button>
      </div>` : ""}
    </div>`;
}

function sourceCard(source: SoundSource) {
  const name = itemNames.get(source.item);
  const id = source.id;
  const cells = (n: number) => t("sound.source.cells", { n });
  const locked = !unlockedSources(sound, isPremium()).includes(source);
  const link = source.sound === LINK;
  const editing = link || linkEditing.has(source.id);
  const soundName = link ? linkTitle(source) : (soundOf(source) ? nameOf(soundOf(source)!) : "");
  const open = openCard === id;
  const sub = locked ? t("premium.sourceMuted") : `${name === undefined ? t("sound.source.missing") : name || "—"} · ${cells(source.radius)}`;
  return `
    <div class="card sound-card ${source.enabled && !locked ? "" : "off"} ${open ? "open" : ""}" data-source-card="${id}">
      <div class="sound-row">
        <button type="button" class="icon-button" data-source-toggle="${id}" aria-pressed="${!source.enabled}" title="${t(source.enabled ? "sound.mute" : "sound.unmute")}">${icon(source.enabled ? "speaker" : "speakerOff")}</button>
        <button type="button" class="sound-name" data-sound-fold="${id}">${escape(soundName)}<small>${escape(sub)}</small></button>
        ${locked ? lockChip(link ? "links" : "sources") : ""}
        ${rowRange(`sound:source:${id}:volume`, source.volume, 1.5, t("sound.source.volume"))}
        <button type="button" class="icon-button" data-source-find="${source.item}" title="${t("sound.source.find")}" ${name === undefined ? "disabled" : ""}>${icon("target")}</button>
        ${foldButton(id, open)}
      </div>
      ${open ? `
      <div class="card-body">
        <div class="field-row shape-row">
          <span>${t("sound.source.sound")}</span>
          <span class="sound-choice">
            <button type="button" class="stop" data-source-browse="${id}">${t("sound.source.change")}</button>
            <button type="button" class="text-button" data-source-link="${id}" ${editing ? "disabled" : ""}>${t("sound.link.option")}${isPremium() ? "" : " 🔒"}</button>
          </span>
        </div>
        ${editing ? linkField(id, source.url ?? "", t("sound.link.use")) : ""}
        <label class="field">
          <span class="field-row">${t("sound.source.radius")}<span class="value" data-value="sound:source:${id}:radius">${cells(source.radius)}</span></span>
          <input type="range" data-range="sound:source:${id}:radius" min="1" max="40" step="1" value="${source.radius}" />
        </label>
        <button type="button" class="text-button danger-text" data-source-delete="${id}">${icon("trash")}${t("sound.delete")}</button>
      </div>` : ""}
    </div>`;
}

/** Une ligne interrupteur + volume (son pour tous, météo), avec son aide. */
function switchRow(id: string, on: boolean, label: string, rangeId: string, value: number, helpText?: string, big = false) {
  return `
    <div class="sound-master">
      <label class="switch ${big ? "big" : ""}">
        <input type="checkbox" id="${id}" ${on ? "checked" : ""} />
        <span>${escape(label)}</span>
      </label>
      ${helpText ? help(helpText) : ""}
      ${on ? rowRange(rangeId, value, 1.5, label) : ""}
    </div>`;
}

/** Table de bruitages en mode « Modifier » : chaque bouton se retire au lieu de jouer. */
let boardEditing = false;

function effectsSection() {
  const board = readBoard().map((id) => effectById(id)!).filter(Boolean);
  // Sans abonnement, seuls les premiers boutons jouent ; les suivants ouvrent l'abonnement.
  const locked = (index: number) => !isPremium() && index >= FREE_EFFECTS;
  const buttons = board.map((effect, index) => {
    const name = escape(say(effect.name));
    if (boardEditing)
      return `<button type="button" class="effect editing" data-effect-remove="${effect.id}" title="${escape(t("effects.remove", { name: say(effect.name) }))}">${icon("close")}<span>${name}</span></button>`;
    if (locked(index)) return `<button type="button" class="effect locked" data-premium="effects" title="${t("premium.modal.open")}">${icon("lock")}<span>${name}</span></button>`;
    return `<button type="button" class="effect" data-effect="${effect.id}" title="${name}"><span>${name}</span></button>`;
  });
  return `
    <div class="label add-label with-help effects-head">
      <span>${t("effects.title")}</span>${help(t("effects.help"))}
      ${board.length ? `<button type="button" class="text-button" id="effects-edit" aria-pressed="${boardEditing}">${t(boardEditing ? "effects.done" : "effects.edit")}</button>` : ""}
    </div>
    ${sound.on ? "" : `<p class="hint flush">${t("effects.soundOff")}</p>`}
    ${board.length ? `<div class="effect-board">${buttons.join("")}</div>` : `<p class="hint flush">${t("effects.empty")}</p>`}
    ${board.some((_, index) => locked(index)) ? `<p class="hint flush">${t("effects.locked")}</p>` : ""}
    <div class="sound-master effects-volume"><span class="hint flush">${t("effects.volume")}</span>${rowRange("sound:effectVolume", sound.effectVolume, 1.5, t("effects.volume"))}</div>
    <div class="sound-add-row">
      <button type="button" class="stop with-icon sound-add" id="effects-browse">${icon("plus")}${t("effects.add")}</button>
    </div>`;
}

export function soundTab() {
  if (reveal) setTimeout(revealNow);
  const playersSection = playersOpen ? `
    <div class="sound-players-section">
      ${sound.sources.length ? earsSection() : ""}
      ${playersList()}
    </div>` : "";
  return `
    ${switchRow("sound-on", sound.on, t("sound.forAll"), "sound:volume", sound.volume, undefined, true)}
    ${switchRow("sound-weather", sound.weather, t("sound.weather"), "sound:weatherVolume", sound.weatherVolume, t("sound.weatherHint"))}

    <p class="label add-label">${t("sound.ambiences")}</p>
    ${sound.ambiences.length ? `<div class="cards sound-list">${sound.ambiences.map((ambience) => ambienceCard(ambience.id)).join("")}</div>` : `<p class="hint flush">${t("sound.empty")}</p>`}
    <div class="sound-add-row">
      <button type="button" class="stop with-icon sound-add" id="sound-browse" title="${t("sound.browse")}">${icon("plus")}${t("sound.add")}</button>
      <button type="button" class="text-button" id="sound-add-link" aria-expanded="${linkAdding}">${t("sound.link.option")}${isPremium() ? "" : " 🔒"}</button>
    </div>
    ${linkAdding ? `
    <div class="with-help">${help(t("sound.link.hint"))}<span class="hint flush">${t("sound.link")}</span></div>
    ${linkField("ambience", "", t("sound.link.add"))}
    ${isPremium() ? "" : `<p class="hint flush">${t("premium.linksLocked")}</p>`}` : ""}

    ${effectsSection()}

    <p class="label add-label with-help">${t("sound.sources")}${help(t("sound.sourcesHelp"))}</p>
    ${sound.sources.length ? `<div class="cards sound-list">${sound.sources.map(sourceCard).join("")}</div>` : `<p class="hint flush">${t("sound.sourcesEmpty")}</p>`}

    <button type="button" class="section-toggle" data-sound-section="players" aria-expanded="${playersOpen}">${icon("chevron", "chevron")}${t("sound.playersSection")}</button>
    ${playersSection}`;
}

// --- Gestes ------------------------------------------------------------------------------------

/** Un clic du panneau : vrai s'il était pour cet onglet. */
export function onSoundClick(button: HTMLButtonElement) {
  const data = button.dataset;
  if (data.premium) void openPremium(data.premium as PremiumFeature);
  else if (data.soundFold) {
    openCard = openCard === data.soundFold ? undefined : data.soundFold;
    redraw();
  } else if (data.soundSection === "players") {
    playersOpen = !playersOpen;
    redraw();
  } else if (data.soundToggle) change((draft) => {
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
  else if (data.zoneFind) {
    const zone = zones.find((candidate) => candidate.id === data.zoneFind);
    const bounds = zone && zoneBounds(zone);
    if (bounds) {
      // Un peu de marge autour de la zone.
      const pad = Math.max(bounds.max.x - bounds.min.x, bounds.max.y - bounds.min.y) * 0.15;
      const min = { x: bounds.min.x - pad, y: bounds.min.y - pad }, max = { x: bounds.max.x + pad, y: bounds.max.y + pad };
      OBR.viewport
        .animateToBounds({ min, max, width: max.x - min.x, height: max.y - min.y, center: { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2 } })
        .catch(console.error);
    }
  } else if (data.linkUse === "ambience")
    void tryLink("ambience", (url) => {
      const entry = newLinkAmbience(url, linkName(url));
      linkAdding = false;
      openCard = entry.id;
      change((draft) => draft.ambiences.push(entry));
    });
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
  else if (data.effect) {
    const message: SoundMessage = { type: "effect", effect: data.effect };
    OBR.broadcast.sendMessage(SOUND_CHANNEL, message, { destination: "ALL" }).catch(console.error);
    // Le bouton s'allume un instant : le clic est parti.
    button.classList.remove("fired");
    void button.offsetWidth;
    button.classList.add("fired");
  } else if (data.effectRemove) {
    const id = data.effectRemove;
    writeBoard(readBoard().filter((one) => one !== id));
    if (!readBoard().length) boardEditing = false;
  } else if (button.id === "effects-edit") {
    boardEditing = !boardEditing;
    redraw();
  } else if (button.id === "effects-browse") void openSoundBrowser({ for: "effect" });
  else if (button.id === "sound-browse") void openSoundBrowser({ for: "ambience" });
  else if (button.id === "sound-add-link") {
    if (!isPremium()) void openPremium("links");
    else {
      linkAdding = !linkAdding;
      redraw();
    }
  } else if (data.sourceBrowse) {
    const source = sound.sources.find((candidate) => candidate.id === data.sourceBrowse);
    if (source) void openSoundBrowser({ for: "source", source: source.id, current: source.sound });
  } else if (data.sourceLink) {
    if (!isPremium()) void openPremium("links");
    else {
      linkEditing.add(data.sourceLink);
      redraw();
    }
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
  else if (input.dataset.soundZone && input.value !== SCENE_ZONE && !isPremium()) {
    // Réservé aux abonnés : le choix revient, la fenêtre d'abonnement s'ouvre.
    redraw();
    void openPremium("zones");
  } else if (input.dataset.soundZone || input.dataset.soundCover) {
    const id = (input.dataset.soundZone ?? input.dataset.soundCover)!;
    change((draft) => {
      const entry = draft.ambiences.find((ambience) => ambience.id === id);
      if (!entry) return;
      if (input.dataset.soundZone) entry.zone = input.value;
      else if (input instanceof HTMLInputElement) entry.cover = input.checked;
    });
  }
  else if (input.dataset.ear && !isPremium()) {
    redraw();
    void openPremium("ears");
  } else if (input.dataset.ear) {
    const player = input.dataset.ear, name = input.dataset.earName ?? "";
    change((draft) => {
      if (input.value) draft.ears[player] = { item: input.value, name };
      else delete draft.ears[player];
    });
  } else if (input.dataset.linkDraft) {
    linkDrafts.set(input.dataset.linkDraft, input.value);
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
    if (id === "effectVolume") draft.effectVolume = value;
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

// --- Moods : leurs ambiances sonores ------------------------------------------------------------

/** Ambiances sonores de la scène, pour enregistrer un mood. */
export const currentAmbiences = () => sound.ambiences;

/** La scène utilise le son : « Son pour tous » allumé, et au moins une ambiance. */
const soundInUse = () => sound.on && sound.ambiences.length > 0;

/** Le mood touche-t-il au son ? Un mood fourni seulement si la scène utilise déjà le son. */
const moodTouchesSound = (sounds: MoodSound[] | undefined, builtin: boolean): sounds is MoodSound[] => !!sounds?.length && (!builtin || soundInUse());

/** De quoi remettre les ambiances telles qu'avant un geste. */
function undoAmbiences() {
  const before = structuredClone(sound.ambiences);
  return () => change((draft) => (draft.ambiences = structuredClone(before)));
}

/** Même fond sonore : le même set (et le même lien). */
const sameSound = (a: { set: string; url?: string }, b: { set: string; url?: string }) => a.set === b.set && a.url === b.url;

/**
 * Fonds sonores ajoutés par chaque mood appliqué, par zone : retirer le mood ne retire qu'eux (pas
 * ceux que le MJ avait déjà). Clé : zone, puis identifiant du mood.
 */
const addedByMood = new Map<string, string[]>();

/**
 * Ajoute les fonds sonores d'un mood à ceux de la zone, sauf ceux qui y sont déjà (`builtin` : un
 * mood fourni, voir moodTouchesSound). Renvoie de quoi annuler, ou rien si le son ne change pas.
 */
export function applyMoodSounds(zone: string, moodId: string, sounds: MoodSound[] | undefined, builtin: boolean) {
  if (!moodTouchesSound(sounds, builtin)) return undefined;
  const fresh = sounds
    .filter((entry) => !sound.ambiences.some((ambience) => ambience.zone === zone && sameSound(ambience, entry)))
    .map((entry) => ({ ...structuredClone(entry), id: shortId(), zone }));
  if (!fresh.length) return undefined;
  const undo = undoAmbiences();
  change((draft) => draft.ambiences.push(...fresh));
  addedByMood.set(`${zone}/${moodId}`, fresh.map((ambience) => ambience.id));
  return undo;
}

/** Le mood est retiré de la zone : les fonds sonores qu'il avait ajoutés s'en vont. Renvoie de quoi annuler. */
export function removeMoodSounds(zone: string, moodId: string) {
  const ids = addedByMood.get(`${zone}/${moodId}`);
  addedByMood.delete(`${zone}/${moodId}`);
  if (!ids || !sound.ambiences.some((ambience) => ids.includes(ambience.id))) return undefined;
  const undo = undoAmbiences();
  change((draft) => (draft.ambiences = draft.ambiences.filter((ambience) => !ids.includes(ambience.id))));
  return undo;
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
/** Un choix de la bibliothèque de sons : un fond sonore de plus, ou un autre son pour un objet. */
function onPick(pick: SoundPick) {
  if (pick.for === "ambience") {
    if (!setById(pick.set)) return;
    const entry = newAmbience(pick.set);
    openCard = entry.id;
    change((draft) => draft.ambiences.push(entry));
    return;
  }
  const chosen = sourceSoundById(pick.sound);
  if (!chosen) return;
  linkEditing.delete(pick.source);
  linkNotes.delete(pick.source);
  change((draft) => {
    const source = draft.sources.find((candidate) => candidate.id === pick.source);
    // Un autre son : sa portée proposée avec (le lien éventuel est oublié).
    if (!source) return;
    Object.assign(source, { sound: chosen.id, radius: chosen.radius });
    delete source.url;
    delete source.name;
  });
}

export async function startSoundTab(rerender: () => void, isHolding: () => boolean) {
  redraw = rerender;
  OBR.broadcast.onMessage(SOUND_PICK_CHANNEL, ({ data }) => onPick(data as SoundPick));
  onBoardChange(() => {
    if (!isHolding()) redraw();
  });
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
