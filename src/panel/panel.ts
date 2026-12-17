// Panneau de Tempest! : Ambiances, Météo, Heure et Filtres pour le MJ ; « Couper les effets »
// et la qualité pour les joueurs. Les curseurs agissent en direct : l'état part dans la scène
// pendant le glissement (au plus une écriture toutes les 120 ms).

import OBR, { type Item } from "@owlbear-rodeo/sdk";
import { carrierShapeOf } from "../carrier-shape";
import { LANGUAGES, chooseLanguage, currentLanguage, languageSetting, onLanguageChange, t, type Language, htmlLang } from "../i18n";
import { DEFAULT_LIMITS, LIMIT_RANGES, parseLimit, raisedLimits, type Limits } from "../limits";
import { QUALITIES, isMuted, isSoundDebug, isSoundMuted, qualitySetting, setMuted, setQuality, setSoundMuted, setSoundVolume, soundVolume, type Quality } from "../local";
import { lightAt } from "../render/daylight";
import {
  onFluidsChange,
  onLimitsChange,
  onStateChange,
  onZonesChange,
  readFluids,
  readLimits,
  readState,
  readZones,
  writeFluids,
  writeLimits,
  writeScene,
} from "../scene-state";
import { FLUID_KINDS, FLUID_OPTIONS, emptyFluids, fluidCost, isArea, reverseStroke, MAX_FLUIDS, MAX_SEGMENTS, type Fluid, type FluidKind, type FluidsData } from "../fluids";
import { FLUID_CHANNEL, traceFluid, type FluidToolMessage } from "../tool/fluid-tool";
import { planLampRemoval } from "../lamp-edit";
import { placeLamps } from "../tool/lamp-tool";
import { FLUID_COLOR_HINTS } from "../render/fluid";
import {
  BUILTIN_PRESETS,
  MAX_CUSTOM_PRESETS,
  applyPreset,
  capturePreset,
  matchesZone,
  lookIsActive,
  parseCustomPresets,
  restoreZone,
  snapshotZone,
  type Preset,
} from "../presets";
import { NATURAL_TINTS } from "../render/shaders";
import {
  SCENE_ZONE,
  STATE_KEY,
  LAMP_ANIMATIONS,
  LAMP_KEY,
  LAMP_SHAPES,
  LAMP_PRESETS,
  presetsOfShape,
  type Lamp,
  type LampAnimation,
  type LampShape,
  type LampPreset,
  TRANSITIONS,
  defaultLook,
  TIME_KEYS,
  TIME_PACES,
  hourNow,
  settleHour,
  WEATHER_KINDS,
  HIDDEN_FIELDS,
  LEAF_SHAPES,
  OPTION_KEYS,
  defaultEffect,
  optionsOf,
  type OptionKey,
  type Look,
  type TempestState,
  type LeafShape,
  type WeatherEffect,
  type WeatherKind,
} from "../state";
import { BURST_CHANNEL, BURST_KINDS, PANEL_CHANNEL, SOUNDS_TAB_CHANNEL, type BurstKind, type BurstMessage, type PanelMessage, type SoundsTabMessage } from "../channels";
import { TOOL_ID, setToolSettings } from "../tool/tool";
import { zoneBounds, type Zone } from "../zones";
import { frameView, frameZone } from "../view-frame";
import { GUIDE_URL, PATREON_URL } from "../links";
import { openNews } from "../news";
import { icon, weatherIcon, type IconName } from "./icons";
import { watchSteppers } from "./stepper";
import "./panel.css";
import { shortId } from "../compact";
import { unlockWithPatreon, type UnlockResult } from "../premium-unlock";
import { openPremium } from "../premium-modal";
import { isPremium, onPremiumChange, premiumOrigin, premiumUntil, startPremium, writeLicence } from "../premium";
import { help, startHelpTips } from "./help";
import { applyMoodSounds, currentAmbiences, flushSound, onSoundChangeInput, onSoundClick, onSoundRange, removeMoodSounds, revealSource, soundTab, startSoundTab } from "./sound-tab";

const TABS = ["presets", "weather", "time", "lamps", "filters", "fluids", "sounds", "settings"] as const;
type Tab = (typeof TABS)[number];
/**
 * Huit onglets dans 400 px : chacun n'est qu'un pictogramme, et l'onglet ouvert montre aussi son
 * nom. Le nom complet reste dans l'infobulle et pour les lecteurs d'écran.
 */
const TAB_ICONS: Record<Tab, IconName> = { presets: "moods", weather: "rain", time: "clock", lamps: "lamp", filters: "filters", fluids: "water", sounds: "speaker", settings: "sliders" };

const app = document.querySelector<HTMLDivElement>("#app")!;
watchSteppers(app);
const escape = (text: string) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

let tab: Tab = "presets";
let state: TempestState;
let zones: Zone[] = [];
let limits: Limits = DEFAULT_LIMITS;
/** Zone réglée dans les onglets Météo, Heure et Filtres. */
let zoneId = SCENE_ZONE;
/** Cartes d'effets dépliées, et leurs « Variations naturelles » ouvertes. */
const open = new Set<string>();
const variationsOpen = new Set<string>();

/** Moments clés et leur heure. */
const MOMENT_HOURS = { dawn: 6, day: 12, dusk: 19, night: 23 } as const;
/** Filtres dont 50 % est la valeur neutre : affichés de -100 à +100. */
const CENTERED = new Set(["brightness", "contrast", "saturation", "hue"]);

// --- Écriture de l'état ------------------------------------------------------------------------

let writeTimer: ReturnType<typeof setTimeout> | undefined;
let lastWrite = 0;
/**
 * Ce que le panneau a écrit récemment : ses propres échos ne doivent ni redessiner le panneau ni
 * le ramener en arrière. Un curseur tiré vite envoie plusieurs écritures, dont les échos arrivent
 * en retard et dans le désordre : il faut toutes les reconnaître, pas seulement la dernière.
 */
const written: string[] = [];
const WRITTEN_KEPT = 30;
let writing = Promise.resolve();

/** Une écriture refusée par Owlbear. */
function reportSaveError(error: unknown) {
  console.error("[Tempest!]", error);
  OBR.notification.show(t("panel.saveError"), "ERROR");
}
/** Un curseur est tenu : les changements venus de la scène attendent qu'il soit relâché. */
let holding = false;

function write() {
  clearTimeout(writeTimer);
  writeTimer = undefined;
  lastWrite = performance.now();
  state.rev = shortId();
  written.push(JSON.stringify(state));
  if (written.length > WRITTEN_KEPT) written.shift();
  // Les écritures partent dans l'ordre : chacune relit la place libre avant d'écrire.
  const snapshot = structuredClone(state);
  writing = writing.then(() => writeScene({ [STATE_KEY]: snapshot })).catch(reportSaveError);
}

/**
 * Applique un changement tout de suite à l'écran, et l'envoie à la scène sans l'inonder.
 * `smooth` : chez les joueurs, le changement se fait en douceur (durée de l'onglet Ambiances).
 */
function change(apply: (draft: TempestState) => void, redraw = true, smooth = false) {
  // Une autre modification rend l'annulation proposée trompeuse : elle l'effacerait aussi.
  dismissUndo();
  apply(state);
  if (smooth) state.smooth = shortId();
  if (redraw) render();
  const wait = 120 - (performance.now() - lastWrite);
  if (wait <= 0) write();
  else if (!writeTimer) writeTimer = setTimeout(write, wait);
}

// --- Morceaux d'interface ----------------------------------------------------------------------

const range = (id: string, value: number, min: number, max: number, step: number, label: string, shown: string) => `
  <label class="field">
    <span class="field-row">${label}<span class="value" data-value="${id}">${shown}</span></span>
    <input type="range" data-range="${id}" min="${min}" max="${max}" step="${step}" value="${value}" />
  </label>`;

const percent = (value: number) => `${Math.round(value * 100)} %`;
const degrees = (value: number) => `${Math.round(value)}°`;
/** « ×1,25 » en français, « ×1.25 » en anglais. */
const times = (value: number) => `×${Number(value.toFixed(2)).toLocaleString(currentLanguage())}`;
const signedPercent = (value: number) => {
  const n = Math.round((value - 0.5) * 200);
  return `${n > 0 ? "+" : ""}${n}`;
};

function zonePicker() {
  const options = [{ id: SCENE_ZONE, name: t("zone.scene"), color: "" }, ...zones.map((zone) => ({ id: zone.id, name: zone.name || "—", color: zone.color }))];
  const current = zones.find((zone) => zone.id === zoneId);
  return `
    <div class="zone-picker">
      <span class="dot" style="background:${current?.color ?? "transparent"}" ${current ? "" : "hidden"}></span>
      <label class="sr" for="zone">${t("zone.label")}</label>
      <select id="zone">${options
        .map((option) => `<option value="${option.id}"${option.id === zoneId ? " selected" : ""}>${escape(option.name)}</option>`)
        .join("")}</select>
      ${current ? `<button type="button" class="icon-button" id="zone-find" title="${t("zone.find")}" aria-label="${t("zone.find")}" ${zoneBounds(current) ? "" : "disabled"}>${icon("target")}</button>` : ""}
      <button type="button" class="stop with-icon" id="paint" title="${t("zone.paintTitle")}">${icon("pencil")}${t("zone.paint")}</button>
      <button type="button" class="stop icon-only" id="reset" aria-expanded="${resetting}" title="${t("reset.title")}" aria-label="${t("reset.confirm")}" ${
        hasSomething() ? "" : "disabled"
      }>${icon("reset")}</button>
    </div>
    ${
      resetting
        ? `<div class="undo-bar reset-bar"><span>${resetQuestion()}</span>
            <div class="reset-choices">${
              zoneId === SCENE_ZONE && paintedZonesHaveSomething()
                ? `<button type="button" class="stop" id="reset-scene">${t("reset.sceneOnly")}</button>
                   <button type="button" class="stop" id="reset-all">${t("reset.all")}</button>`
                : `<button type="button" class="stop" id="reset-scene">${t("reset.confirm")}</button>`
            }
              <button type="button" class="text-button" id="reset-cancel">${t("preset.cancel")}</button>
            </div></div>`
        : lastApplied && lastApplied.zone === zoneId
          ? `<div class="undo-bar"><span>${lastApplied.message}</span><span class="undo-actions"><button type="button" class="stop" id="undo-preset">${t("preset.undo")}</button><button type="button" class="icon-button" id="dismiss-undo" title="${t("preset.dismiss")}">${icon("close")}</button></span></div>`
          : ""
    }`;
}

/** La zone choisie a de la météo, ou une heure ou des filtres actifs. `others` : les zones peintes aussi. */
function zoneHasSomething(others = false) {
  const inZone = (zone: string) => zone === zoneId || (others && zone !== SCENE_ZONE);
  return state.weather.some((effect) => inZone(effect.zone)) || state.looks.some((look) => inZone(look.zone) && (look.zone !== SCENE_ZONE || lookIsActive(look)));
}
const hasSomething = () => zoneHasSomething(zoneId === SCENE_ZONE);
/** Des zones peintes ont leur propre météo ou leur propre ambiance. */
const paintedZonesHaveSomething = () => state.weather.some((effect) => effect.zone !== SCENE_ZONE) || state.looks.length > 1;

/** Ce que fera la remise à zéro, dit au MJ avant qu'il confirme. */
function resetQuestion() {
  if (zoneId !== SCENE_ZONE) return t("reset.askZone", { name: escape(zoneName(zoneId)) });
  return paintedZonesHaveSomething() ? t("reset.askSceneWithZones") : t("reset.askScene");
}

/** Durée pendant laquelle « Annuler » reste proposé. */
const UNDO_OFFER_MS = 8000;
let undoTimer: ReturnType<typeof setTimeout> | undefined;

/** Annulation proposée après une ambiance ou une remise à zéro, pour quelques secondes. */
function offerUndo(zone: string, message: string, restore: (draft: TempestState) => void) {
  lastApplied = { zone, message, restore };
  clearTimeout(undoTimer);
  undoTimer = setTimeout(dismissUndo, UNDO_OFFER_MS);
}

/** Retire l'annulation proposée, sans tout redessiner : un curseur peut être tenu. */
function dismissUndo() {
  clearTimeout(undoTimer);
  if (!lastApplied) return;
  lastApplied = undefined;
  app.querySelector(".undo-bar:not(.reset-bar)")?.remove();
}

/** Remet à zéro la zone choisie ; `all` : la scène et toutes ses zones. */
function resetZone(all = false) {
  resetting = false;
  if (all) {
    const before = { weather: structuredClone(state.weather), looks: structuredClone(state.looks) };
    change((draft) => {
      draft.weather = [];
      draft.looks = [defaultLook()];
    }, false, true);
    offerUndo(SCENE_ZONE, t("reset.doneAll"), (draft) => {
      draft.weather = structuredClone(before.weather);
      draft.looks = structuredClone(before.looks);
    });
  } else emptyZone(t("reset.done", { name: escape(zoneName(zoneId)) }));
  render();
}

/** Vide la zone choisie, avec « Annuler » : plus de météo, une heure et des filtres neutres (une zone peinte suit de nouveau la scène). */
function emptyZone(message: string, undoSound?: () => void) {
  const snapshot = snapshotZone(state, zoneId);
  change((draft) => restoreZone(draft, { zone: zoneId, weather: [], look: undefined }), false, true);
  offerUndo(zoneId, message, (draft) => {
    restoreZone(draft, snapshot);
    undoSound?.();
  });
}

function effectCard(effect: WeatherEffect, full: boolean) {
  const unfolded = open.has(effect.id);
  const head = `
    <div class="card-head">
      <button type="button" class="card-title" data-fold="${effect.id}" aria-expanded="${unfolded}" title="${t(unfolded ? "weather.fold" : "weather.unfold")}">
        ${icon("chevron", "chevron")}<span class="kind">${weatherIcon(effect.kind)}</span>${effect.shape ? t(`shape.${effect.shape}`) : t(`weather.${effect.kind}`)}
        <span class="summary">${percent(effect.intensity)}</span>
      </button>
      <button type="button" class="icon-button" data-toggle="${effect.id}" aria-pressed="${!effect.enabled}" title="${t(effect.enabled ? "weather.hide" : "weather.show")}">${icon(effect.enabled ? "eye" : "eyeOff")}</button>
      <button type="button" class="icon-button" data-duplicate="${effect.id}" title="${t(full ? "weather.duplicateFull" : "weather.duplicate")}" ${full ? "disabled" : ""}>${icon("copy")}</button>
      <button type="button" class="icon-button danger" data-delete="${effect.id}" title="${t("weather.delete")}">${icon("trash")}</button>
    </div>`;
  if (!unfolded) return `<div class="card ${effect.enabled ? "" : "off"}">${head}</div>`;
  const id = (field: string) => `${effect.id}:${field}`;
  return `
    <div class="card ${effect.enabled ? "" : "off"}">
      ${head}
      <div class="card-body">
        ${
          effect.shape
            ? `<label class="field-row shape-row">
          <span>${t("weather.shape")}</span>
          <select data-shape="${effect.id}">${LEAF_SHAPES.map((shape) => `<option value="${shape}"${shape === effect.shape ? " selected" : ""}>${t(`shape.${shape}`)}</option>`).join("")}</select>
        </label>`
            : ""
        }
        <label class="field" title="${t("weather.directionHelp")}">
          <span class="field-row">${t("weather.direction")}</span>
          <span class="direction-slider">
            <span class="direction-arrow" data-arrow="${effect.id}" style="transform: rotate(${effect.direction}deg)">${icon("arrow")}</span>
            <input type="range" data-range="${id("direction")}" min="0" max="355" step="5" value="${effect.direction}" />
            <output data-value="${id("direction")}">${effect.direction}°</output>
          </span>
        </label>
        ${range(id("speed"), effect.speed, 0.25, 3, 0.05, t("weather.speed"), times(effect.speed))}
        ${range(id("intensity"), effect.intensity, 0, 1, 0.01, t("weather.intensity"), percent(effect.intensity))}
        ${range(id("scale"), effect.scale, 0.25, 4, 0.05, t("weather.scale"), times(effect.scale))}
        ${HIDDEN_FIELDS[effect.kind]?.includes("color") ? "" : `<div class="field-row color-row">
          <span>${t("weather.color")}</span>
          <span>
            <input type="color" data-color="${effect.id}" value="${effect.color ?? "#ffffff"}" ${effect.color ? "" : 'class="natural"'} />
            <button type="button" class="text-button" data-natural="${effect.id}" ${effect.color ? "" : "disabled"}>${t("weather.natural")}</button>
          </span>
        </div>`}
        ${range(id("opacity"), effect.opacity, 0, 1, 0.01, t("weather.opacity"), percent(effect.opacity))}
        ${optionsOf(effect.kind)
          .map((key) => range(id(key), effect.options[key] ?? 0, 0, 1, 0.01, t(`option.${key}`), percent(effect.options[key] ?? 0)))
          .join("")}
        <details class="variations" data-variations="${effect.id}" ${variationsOpen.has(effect.id) ? "open" : ""}>
          <summary>${icon("chevron", "chevron")}${t("weather.variations")}</summary>
          <div class="variations-body">
            ${range(id("turbulence"), effect.turbulence, 0, 1, 0.01, t("weather.turbulence"), percent(effect.turbulence))}
            ${range(id("gusts"), effect.gusts, 0, 1, 0.01, t("weather.gusts"), percent(effect.gusts))}
            ${range(id("variety"), effect.variety, 0, 1, 0.01, t("weather.variety"), percent(effect.variety))}
            ${range(id("patches"), effect.patches, 0, 1, 0.01, t("weather.patches"), percent(effect.patches))}
          </div>
        </details>
      </div>
    </div>`;
}

function weatherTab() {
  const effects = state.weather.filter((effect) => effect.zone === zoneId);
  const full = effects.length >= limits.effects;
  return `
    ${zonePicker()}
    ${effects.length ? `<div class="cards">${effects.map((effect) => effectCard(effect, full)).join("")}</div>` : `<p class="soon">${t("weather.empty")}</p>`}
    <p class="label add-label">${t("weather.add")}</p>
    <div class="add-row">
      ${WEATHER_KINDS.map((kind) => `<button type="button" class="stop with-icon" data-add="${kind}" title="${t(`weather.${kind}Help`)}" ${full ? "disabled" : ""}>${weatherIcon(kind)}${t(`weather.${kind}`)}</button>`).join("")}
    </div>
    ${full ? `<p class="hint">${t("weather.limit", { limit: limits.effects })}</p>` : ""}`;
}

/** Réglages d'ambiance de la zone, ou rien si elle suit la scène. */
const ownLook = () => state.looks.find((look) => look.zone === zoneId);

function followsScene() {
  return `
    <div class="follows">
      <p class="soon">${t("look.follows")}</p>
      <button type="button" class="stop" id="own">${t("look.own")}</button>
    </div>`;
}

const followButton = () => (zoneId === SCENE_ZONE ? "" : `<button type="button" class="text-button" id="follow">${t("look.follow")}</button>`);

function hourText(hour: number) {
  const h = Math.floor(hour) % 24;
  const m = Math.round((hour - Math.floor(hour)) * 60);
  return currentLanguage() === "fr" ? `${h} h ${String(m).padStart(2, "0")}` : `${h}:${String(m).padStart(2, "0")}`;
}

/** Dégradé du curseur d'heure : la teinte réelle à chaque heure. */
function skyGradient(look: Look) {
  const stops = Array.from({ length: 25 }, (_, h) => {
    const light = lightAt(h, look.time.colors);
    const c = [light.tint.x, light.tint.y, light.tint.z].map((v) => Math.round(Math.min(1, v * light.bright) * 255));
    return `rgb(${c.join(",")}) ${(h / 24) * 100}%`;
  });
  return `linear-gradient(90deg, ${stops.join(", ")})`;
}

// --- Lumières --------------------------------------------------------------------------------

/** Nom des objets porteurs, lu dans la scène (un objet supprimé n'a plus de nom). */
let itemNames = new Map<string, string>();
/** Formes dessinées de la scène : une lumière ronde part de leur bord. */
let drawnShapes = new Set<string>();
const drawnShapesOf = (items: Item[]) => new Set(items.filter((item) => carrierShapeOf(item)).map((item) => item.id));
const lampOpen = new Set<string>();
const SHAPE_ICONS: Record<LampShape, IconName> = { circle: "lampAround", cone: "lampCone" };

function lampCard(lamp: Lamp) {
  const unfolded = lampOpen.has(lamp.id);
  const fromEdge = lamp.shape === "circle" && drawnShapes.has(lamp.item);
  const name = itemNames.get(lamp.item);
  const id = (field: string) => `lamp:${lamp.id}:${field}`;
  const bounded = zones.find((zone) => zone.id === lamp.zone);
  const zoneChoices = [{ id: SCENE_ZONE, name: t("zone.scene") }, ...zones.map((zone) => ({ id: zone.id, name: zone.name || "—" }))];
  const head = `
    <div class="card-head">
      <button type="button" class="card-title" data-lamp-fold="${lamp.id}" aria-expanded="${unfolded}">
        ${icon("chevron", "chevron")}${
          !lamp.item ? t("lamp.fixed") : name === undefined ? `<em>${t("lamp.missing")}</em>` : escape(name || t("lamp.unnamed"))
        }
        <span class="summary">${
          lamp.shape === "cone" ? `${t("lamp.shape.cone")} ${degrees(lamp.spread)} · ` : ""
        }${t("lamp.radiiShort", { bright: lamp.bright, dim: lamp.radius })}${bounded ? ` · ${escape(bounded.name || "—")}` : ""}</span>
      </button>
      <button type="button" class="icon-button" data-lamp-find="${lamp.id}" title="${t("lamp.find")}" ${lamp.item && name === undefined ? "disabled" : ""}>${icon("target")}</button>
      <input type="color" class="lamp-swatch" data-lamp-color="${lamp.id}" value="${lamp.color}" style="color:${lamp.color}" title="${t("lamp.color")}" aria-label="${t("lamp.color")}" />
      <button type="button" class="icon-button" data-lamp-toggle="${lamp.id}" aria-pressed="${!lamp.enabled}" title="${t(lamp.enabled ? "lamp.hide" : "lamp.show")}">${icon(lamp.enabled ? "eye" : "eyeOff")}</button>
      <button type="button" class="icon-button danger" data-lamp-delete="${lamp.id}" title="${t("lamp.remove")}">${icon("trash")}</button>
    </div>`;
  const off = lamp.enabled ? "" : "off";
  if (!unfolded) return `<div class="card ${off}">${head}</div>`;
  return `
    <div class="card ${off}">
      ${head}
      <div class="card-body">
        <div class="segmented lamp-shapes" role="group" aria-label="${t("lamp.shape")}">
          ${LAMP_SHAPES.map(
            (shape) =>
              `<button type="button" class="with-icon" data-lamp-shape="${lamp.id}:${shape}" aria-pressed="${lamp.shape === shape}">${icon(SHAPE_ICONS[shape])}${t(`lamp.shape.${shape}`)}</button>`,
          ).join("")}
        </div>
        <div class="lamp-presets">${presetsOfShape(lamp.shape)
          .map((preset) => `<button type="button" class="stop" data-lamp-preset="${lamp.id}:${preset}">${t(`lamp.preset.${preset}`)}</button>`)
          .join("")}</div>
        <div class="field-row color-row"><span>${t("lamp.color")}</span><input type="color" data-lamp-color="${lamp.id}" value="${lamp.color}" /></div>
        ${
          lamp.shape === "cone"
            ? `${range(id("spread"), lamp.spread, 10, 180, 5, t("lamp.spread"), degrees(lamp.spread))}
        ${range(id("aim"), lamp.aim, -180, 180, 5, t("lamp.aim"), degrees(lamp.aim))}`
            : ""
        }
        ${range(id("bright"), lamp.bright, 0, 30, 0.5, t(fromEdge ? "lamp.brightEdge" : "lamp.bright"), t("lamp.radiusShort", { n: lamp.bright }))}
        ${range(id("radius"), lamp.radius, 0.5, 30, 0.5, t(fromEdge ? "lamp.radiusEdge" : "lamp.radius"), t("lamp.radiusShort", { n: lamp.radius }))}
        ${range(id("intensity"), lamp.intensity, 0, 1, 0.01, t("lamp.intensity"), percent(lamp.intensity))}
        <div class="segmented" role="group" aria-label="${t("lamp.animation")}">
          ${LAMP_ANIMATIONS.map(
            (animation) =>
              `<button type="button" data-lamp-animation="${lamp.id}:${animation}" aria-pressed="${lamp.animation === animation}">${t(`lamp.animation.${animation}`)}</button>`,
          ).join("")}
        </div>
        ${range(id("flicker"), lamp.flicker, 0, 1, 0.01, t("lamp.motion"), percent(lamp.flicker))}
        ${range(id("speed"), lamp.speed, 0.25, 3, 0.05, t("lamp.speed"), times(lamp.speed))}
        <div class="lamp-when">
          <span class="label with-help">${t("lamp.when")}${help(t(lamp.day ? "lamp.when.alwaysHelp" : "lamp.when.nightHelp"))}</span>
          <div class="segmented" role="group" aria-label="${t("lamp.when")}">
            <button type="button" data-lamp-when="${lamp.id}:night" aria-pressed="${!lamp.day}">${t("lamp.when.night")}</button>
            <button type="button" data-lamp-when="${lamp.id}:always" aria-pressed="${lamp.day}">${t("lamp.when.always")}</button>
          </div>
        </div>
        <div class="field-row lamp-zone-row">
          <span class="with-help">${t("lamp.zone")}${help(t(bounded ? "lamp.zone.boundedHelp" : "lamp.zone.sceneHelp"))}</span>
          <select data-lamp-zone="${lamp.id}" aria-label="${t("lamp.zone")}">${zoneChoices
            .map((choice) => `<option value="${choice.id}"${choice.id === (bounded?.id ?? SCENE_ZONE) ? " selected" : ""}>${escape(choice.name)}</option>`)
            .join("")}</select>
        </div>
        <div class="with-help">
          <label class="switch"><input type="checkbox" data-lamp-walls="${lamp.id}" ${lamp.walls ? "checked" : ""} /><span>${t("lamp.walls")}</span></label>
          ${help(t("lamp.walls.help"))}
        </div>
      </div>
    </div>`;
}

/**
 * Retrouver une lumière : la vue se cadre sur elle et sa portée. Son porteur n'est pas sélectionné :
 * l'après-rendu s'accrocherait à lui, ce qui le recompile chez le MJ et chez les joueurs (voir
 * pickAnchor dans render/index.ts).
 */
function findLamp(lampId: string) {
  const lamp = state.lamps.find((candidate) => candidate.id === lampId);
  if (!lamp) return;
  const item = lamp.item;
  (async () => {
    const reach = Math.max(lamp.radius, 1) * (await OBR.scene.grid.getDpi());
    const center = item ? (await OBR.scene.items.getItemBounds([item])).center : { x: lamp.x, y: lamp.y };
    await frameView(center, center, reach);
  })().catch(console.error);
}

/** Retrouver la zone choisie : la vue se cadre sur ce qui y est peint. */
function findZone() {
  const zone = zones.find((candidate) => candidate.id === zoneId);
  if (zone) frameZone(zone).catch(console.error);
}

function lampsTab() {
  // Les lumières percent la nuit : sans heure active nulle part, seules celles visibles de jour se voient.
  const night = state.looks.some((look) => look.time.enabled);
  const unseen = !night && !(state.lamps.length && state.lamps.every((lamp) => lamp.day));
  return `
    <div class="with-help">
      <button type="button" class="stop with-icon" id="place-lamp">${icon("lamp")}${t("lamp.place")}</button>
      ${help(t("lamp.help"))}
    </div>
    ${unseen ? `<p class="warning">${t("lamp.needsNight")}</p>` : ""}
    ${state.lamps.length ? `<div class="cards">${state.lamps.map(lampCard).join("")}</div>` : ""}`;
}

/** Retire des lumières (voir planLampRemoval). */
function removeLamps(ids: string[]) {
  const { markers, dropped, freed } = planLampRemoval(state.lamps, ids, new Set(itemNames.keys()));
  if (markers.length) OBR.scene.items.deleteItems(markers).catch(console.error);
  if (dropped.length) change((draft) => (draft.lamps = draft.lamps.filter((lamp) => !dropped.includes(lamp.id))));
  if (freed.length) OBR.scene.items.updateItems(freed, (list) => list.forEach((item) => delete item.metadata[LAMP_KEY])).catch(console.error);
}

function onLampRange(key: string, value: number) {
  const [, id, field] = key.split(":") as [string, string, "radius" | "bright" | "intensity" | "flicker" | "speed" | "spread" | "aim"];
  /** Affiche une valeur sur place : redessiner interromprait le curseur qu'on tient. */
  const show = (name: string, shown: number) => {
    const at = `lamp:${id}:${name}`;
    const label = app.querySelector<HTMLElement>(`[data-value="${CSS.escape(at)}"]`);
    if (label)
      label.textContent =
        name === "radius" || name === "bright"
          ? t("lamp.radiusShort", { n: shown })
          : name === "speed"
            ? times(shown)
            : name === "spread" || name === "aim"
              ? degrees(shown)
              : percent(shown);
    const input = app.querySelector<HTMLInputElement>(`[data-range="${CSS.escape(at)}"]`);
    if (input && Number(input.value) !== shown) input.value = String(shown);
  };
  change((draft) => {
    const lamp = draft.lamps.find((candidate) => candidate.id === id);
    if (!lamp) return;
    lamp[field] = value;
    // La lumière vive tient dans la portée : l'un pousse ou tire l'autre.
    if (field === "bright" && lamp.radius < value) lamp.radius = value;
    if (field === "radius" && lamp.bright > value) lamp.bright = value;
    show("radius", lamp.radius);
    show("bright", lamp.bright);
  }, false);
  show(field, value);
}

function timeTab() {
  const look = ownLook();
  if (!look) return `${zonePicker()}${followsScene()}`;
  const time = look.time;
  return `
    ${zonePicker()}
    <label class="switch big"><input type="checkbox" id="time-on" ${time.enabled ? "checked" : ""} /><span>${t("time.enable")}</span>${followButton()}</label>
    <div class="clock ${time.enabled ? "" : "muted"}">
      <p class="hour" data-value="hour">${hourText(hourNow(time, Date.now()))}</p>
      <input type="range" class="sky" data-range="hour" min="0" max="24" step="0.25" value="${hourNow(time, Date.now())}" style="background:${skyGradient(look)}" />
      <div class="ticks"><span>0 h</span><span>6 h</span><span>12 h</span><span>18 h</span><span>24 h</span></div>
      <div class="moments">
        ${TIME_KEYS.map((key) => `<button type="button" class="stop" data-moment="${key}">${t(`time.${key}`)}</button>`).join("")}
      </div>
      <div class="transition-row pace-row">
        <span class="label" title="${t("time.paceHelp")}">${t("time.pace")}</span>
        <div class="segmented" role="group" aria-label="${t("time.pace")}">
          ${TIME_PACES.map(
            (pace) => `<button type="button" data-pace="${pace}" aria-pressed="${time.pace === pace}">${pace ? t("time.paceValue", { n: pace }) : t("time.paceOff")}</button>`,
          ).join("")}
        </div>
      </div>
      <p class="label">${t("time.colors")}</p>
      <div class="moment-colors">
        ${TIME_KEYS.map((key) => `<label><input type="color" data-moment-color="${key}" value="${time.colors[key]}" />${t(`time.${key}`)} <small>${MOMENT_HOURS[key]} h</small></label>`).join("")}
      </div>
    </div>`;
}

function filtersTab() {
  const look = ownLook();
  if (!look) return `${zonePicker()}${followsScene()}`;
  return `
    ${zonePicker()}
    <div class="filters-head"><span class="with-help label">${t("filters.title")}${help(t("filters.order"))}</span>${followButton()}</div>
    <div class="filters">
      ${look.filters
        .map(
          (filter) => `
        <div class="filter ${filter.enabled ? "" : "muted"}">
          <label class="switch"><input type="checkbox" data-filter="${filter.kind}" ${filter.enabled ? "checked" : ""} /><span>${t(`filter.${filter.kind}`)}</span></label>
          <span class="value" data-value="filter:${filter.kind}">${CENTERED.has(filter.kind) ? signedPercent(filter.amount) : percent(filter.amount)}</span>
          <input type="range" data-range="filter:${filter.kind}" min="0" max="1" step="0.01" value="${filter.amount}" ${filter.enabled ? "" : "disabled"} />
        </div>`,
        )
        .join("")}
    </div>`;
}

// --- Rendu et événements -----------------------------------------------------------------------

/** Redessin reporté pendant qu'un sélecteur de couleur est ouvert. */
let renderLater = false;
const colorPickerOpen = () => document.activeElement instanceof HTMLInputElement && document.activeElement.type === "color";

/** Redessine le panneau sans perdre la position de défilement. */
function renderGM() {
  // Un sélecteur de couleur ouvert se ferme si son champ est remplacé : on attend qu'il le quitte.
  if (colorPickerOpen()) {
    renderLater = true;
    return;
  }
  renderLater = false;
  const scrolled = app.querySelector<HTMLElement>(".content")?.scrollTop ?? 0;
  drawGM();
  const content = app.querySelector<HTMLElement>(".content");
  if (content) content.scrollTop = scrolled;
}

/** Dernier état « onglet Sons ouvert » envoyé à la page de fond (portée des sons sur la carte). */
let soundsTabSent = false;
function tellSoundsTab(open: boolean) {
  if (open === soundsTabSent) return;
  soundsTabSent = open;
  const message: SoundsTabMessage = { open };
  OBR.broadcast.sendMessage(SOUNDS_TAB_CHANNEL, message, { destination: "LOCAL" }).catch(console.error);
}
// Panneau fermé : la portée des sons disparaît de la carte.
window.addEventListener("pagehide", () => tellSoundsTab(false));

function drawGM() {
  tellSoundsTab(tab === "sounds");
  // La zone choisie a pu être supprimée.
  if (zoneId !== SCENE_ZONE && !zones.some((zone) => zone.id === zoneId)) zoneId = SCENE_ZONE;
  app.innerHTML = `
    <header class="bar">
      <strong>${t("app.name")}</strong>
      <span class="bursts">${BURST_KINDS.map(
        (kind) => `<button type="button" class="icon-button burst" data-burst="${kind}" title="${t(`burst.${kind}`)}" aria-label="${t(`burst.${kind}`)}">${icon(`burst-${kind}`)}</button>`,
      ).join("")}</span>
      <button type="button" class="stop with-icon" id="stop" aria-pressed="${state.paused}">${state.paused ? `${icon("play")}${t("app.resume")}` : `${icon("stop")}${t("app.stopAll")}`}</button>
    </header>
    <nav class="tabs" role="tablist">
      ${TABS.map(
        (name) =>
          `<button type="button" role="tab" data-tab="${name}" aria-selected="${name === tab}" title="${t(`tab.${name}`)}" aria-label="${t(`tab.${name}`)}">${icon(TAB_ICONS[name])}${name === tab && name !== "settings" ? `<span>${t(`tab.${name}`)}</span>` : ""}</button>`,
      ).join("")}
    </nav>
    <main class="content" role="tabpanel">
      ${{ presets: presetsTab, weather: weatherTab, time: timeTab, lamps: lampsTab, filters: filtersTab, fluids: fluidsTab, sounds: soundTab, settings: settingsTab }[tab]()}
    </main>`;
}

// --- Ambiances ---------------------------------------------------------------------------------

const CUSTOM_KEY = "tempest/presets";

/** Ambiances du MJ, gardées dans son navigateur (navigation privée : rien n'est gardé). */
function customPresets(): Preset[] {
  try {
    return parseCustomPresets(localStorage.getItem(CUSTOM_KEY));
  } catch {
    return [];
  }
}

function storeCustomPresets(presets: Preset[]) {
  try {
    localStorage.setItem(CUSTOM_KEY, JSON.stringify(presets));
    return true;
  } catch {
    OBR.notification.show(t("preset.storeError"), "ERROR");
    return false;
  }
}

/** Dernière ambiance appliquée, pour « Annuler ». */
/** Dernière ambiance appliquée ou remise à zéro, et de quoi l'annuler. */
let lastApplied: { zone: string; message: string; restore: (draft: TempestState) => void } | undefined;
/** Choix « la scène seulement / la scène et ses zones » ouvert. */
let resetting = false;
/** Formulaire « Enregistrer cette zone » ouvert. */
let saving = false;
/** Ambiance du MJ dont la suppression attend confirmation. */
let confirmDelete: string | undefined;

const presetName = (preset: Preset) => preset.name ?? t(`preset.${preset.id}` as Parameters<typeof t>[0]);
const zoneName = (id: string) => (id === SCENE_ZONE ? t("zone.scene") : zones.find((zone) => zone.id === id)?.name || "—");

const mix = (a: number[], b: number[], k: number) => a.map((value, i) => value + (b[i] - value) * k);
const css = (c: number[]) => `rgb(${c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255)).join(" ")})`;

/** Vignette dessinée : un ciel sur une prairie, éclairé à l'heure de l'ambiance, avec ses filtres. */
function thumb(preset: Preset) {
  let top = [0.55, 0.75, 0.95];
  let bottom = [0.4, 0.58, 0.32];
  const { time, filters } = preset.look;
  if (time.enabled) {
    const light = lightAt(time.hour, time.colors);
    const lit = (c: number[]) => {
      const grey = c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114;
      return mix([grey, grey, grey], c, light.sat).map((v, i) => v * [light.tint.x, light.tint.y, light.tint.z][i] * light.bright);
    };
    top = lit(top);
    bottom = lit(bottom);
  }
  const on = (kind: string) => filters.find((filter) => filter.kind === kind && filter.enabled)?.amount;
  const cssFilters = [
    on("blur") !== undefined && `blur(${(on("blur")! * 2).toFixed(1)}px)`,
    on("grayscale") !== undefined && `grayscale(${on("grayscale")})`,
    on("sepia") !== undefined && `sepia(${on("sepia")})`,
    on("brightness") !== undefined && `brightness(${on("brightness")! * 2})`,
    on("contrast") !== undefined && `contrast(${on("contrast")! * 2})`,
    on("saturation") !== undefined && `saturate(${on("saturation")! * 2})`,
    on("hue") !== undefined && `hue-rotate(${Math.round((on("hue")! - 0.5) * 360)}deg)`,
  ].filter(Boolean);
  const vignette = on("vignette");
  // La météo teinte la vignette : brume blanche, sable doré, ombres de nuages…
  const veils = preset.weather
    .filter((effect) => effect.enabled && !["heat", "embers", "fireflies", "leaves", "wind"].includes(effect.kind))
    .map((effect) => {
      const tint = effect.color ? effect.color : css([NATURAL_TINTS[effect.kind].x, NATURAL_TINTS[effect.kind].y, NATURAL_TINTS[effect.kind].z]);
      if (effect.kind === "sunrays")
        return `<span class="veil rays" style="--tint:${tint};opacity:${(0.35 + effect.intensity * 0.5).toFixed(2)}"></span>`;
      // Le vide des étoiles assombrit, quelle que soit leur couleur.
      if (effect.kind === "stars")
        return `<span class="veil" style="background:#03040b;opacity:${((effect.options.deepSpace ?? 0) * effect.opacity * 0.85).toFixed(2)}"></span>`;
      return `<span class="veil" style="background:${tint};opacity:${(effect.intensity * effect.opacity * 0.4).toFixed(2)}"></span>`;
    })
    .join("");
  const kinds = [...new Set(preset.weather.map((effect) => effect.kind))].slice(0, 4);
  return `
    <span class="thumb">
      <span class="thumb-sky" style="background:linear-gradient(${css(top)}, ${css(bottom)});${cssFilters.length ? `filter:${cssFilters.join(" ")};` : ""}${
        vignette ? `box-shadow:inset 0 0 ${Math.round(8 + vignette * 18)}px rgb(0 0 0 / ${(0.3 + vignette * 0.5).toFixed(2)});` : ""
      }"></span>
      ${veils}
      <span class="thumb-icons">${kinds.map((kind) => weatherIcon(kind)).join("")}</span>
    </span>`;
}

/** Carte d'ambiance ; celle qui est appliquée à la zone est enfoncée, et un clic la retire. */
function presetCard(preset: Preset, custom: boolean, applied: boolean) {
  const button = `<button type="button" class="preset" data-${custom ? "custom" : "preset"}="${preset.id}" aria-pressed="${applied}" ${
    applied ? `title="${t("preset.remove")}"` : ""
  }>${thumb(preset)}<span class="preset-name">${escape(presetName(preset))}</span>${applied ? `<span class="preset-applied">${icon("check")}</span>` : ""}${
    preset.sounds?.length ? `<span class="preset-sound" title="${t("preset.withSound")}">${icon("speaker")}</span>` : ""
  }</button>`;
  if (!custom) return button;
  const confirming = confirmDelete === preset.id;
  return `
    <div class="preset-wrap">
      ${button}
      <button type="button" class="preset-delete ${confirming ? "confirm" : ""}" data-delete-preset="${preset.id}" title="${t("preset.delete")}">${
        confirming ? t("preset.confirmDelete") : icon("trash")
      }</button>
    </div>`;
}

function presetsTab() {
  const custom = customPresets();
  const applied = matchesZone(state, zoneId, limits.effects);
  const own = state.weather.some((effect) => effect.zone === zoneId) || lookIsActive(state.looks.find((look) => look.zone === zoneId) ?? state.looks[0]);
  const defaultName = zoneId === SCENE_ZONE ? t("preset.defaultName") : zoneName(zoneId);
  return `
    ${zonePicker()}
    <div class="transition-row">
      <span class="label with-help">${t("transition.label")}${help(t("transition.help"))}</span>
      <div class="segmented" role="group" aria-label="${t("transition.label")}">
        ${TRANSITIONS.map(
          (seconds) =>
            `<button type="button" data-transition="${seconds}" aria-pressed="${state.transition === seconds}">${seconds ? t("transition.seconds", { n: seconds }) : t("transition.none")}</button>`,
        ).join("")}
      </div>
    </div>
    <p class="label section-label with-help">${t("preset.builtin")}${help(t("preset.help"))}</p>
    <div class="presets">${BUILTIN_PRESETS.map((preset) => presetCard(preset, false, applied(preset))).join("")}</div>
    <p class="label section-label">${t("preset.mine")}</p>
    ${custom.length ? `<div class="presets">${custom.map((preset) => presetCard(preset, true, applied(preset))).join("")}</div>` : `<p class="hint flush">${t("preset.mineEmpty")}</p>`}
    ${
      saving
        ? `<div class="save-form">
            <label class="sr" for="preset-name">${t("preset.name")}</label>
            <input id="preset-name" maxlength="40" value="${escape(defaultName)}" />
            <button type="button" class="stop" id="save-preset">${t("preset.save")}</button>
            <button type="button" class="text-button" id="cancel-save">${t("preset.cancel")}</button>
          </div>`
        : `<button type="button" class="stop with-icon save-button" id="new-preset" ${own && custom.length < MAX_CUSTOM_PRESETS ? "" : "disabled"}>${icon("plus")}${t("preset.saveZone")}</button>
          ${custom.length >= MAX_CUSTOM_PRESETS ? `<p class="hint flush">${t("preset.full", { limit: MAX_CUSTOM_PRESETS })}</p>` : ""}`
    }`;
}

/** Un clic sur une ambiance l'applique à la zone choisie ; sur celle qui y est appliquée, il la retire. */
function togglePreset(preset: Preset) {
  if (matchesZone(state, zoneId, limits.effects)(preset)) {
    // Ses ambiances sonores s'en vont avec lui.
    emptyZone(t("preset.removed", { name: escape(presetName(preset)) }), removeMoodSounds(zoneId, preset.id));
    render();
  } else usePreset(preset);
}

function usePreset(preset: Preset) {
  const snapshot = snapshotZone(state, zoneId);
  let skipped = 0;
  change((draft) => (skipped = applyPreset(draft, zoneId, preset, limits.effects)), false, true);
  // Un mood fourni (sans nom donné par le MJ) ne lance son ambiance que si la scène utilise le son.
  const undoSound = applyMoodSounds(zoneId, preset.id, preset.sounds, preset.name === undefined);
  offerUndo(
    zoneId,
    `${t("preset.applied", { name: escape(presetName(preset)) })}${skipped ? ` ${t("preset.skipped", { count: skipped })}` : ""}`,
    (draft) => {
      restoreZone(draft, snapshot);
      undoSound?.();
    },
  );
  render();
}

function savePreset() {
  const input = app.querySelector<HTMLInputElement>("#preset-name");
  const presets = customPresets();
  if (!input || presets.length >= MAX_CUSTOM_PRESETS) return;
  if (storeCustomPresets([...presets, capturePreset(state, zoneId, input.value, currentAmbiences())])) saving = false;
  render();
}

// --- Fluides -----------------------------------------------------------------------------------

let fluids: FluidsData = emptyFluids();
/** Cartes de coulées dépliées, et coulée dont la suppression attend confirmation. */
const fluidOpen = new Set<string>();
let confirmFluidDelete: string | undefined;
let fluidTimer: ReturnType<typeof setTimeout> | undefined;
let lastFluidWrite = 0;
/** Échos des écritures du panneau, à ignorer (voir `written`). */
const fluidWritten: string[] = [];

function writeFluidsNow() {
  clearTimeout(fluidTimer);
  fluidTimer = undefined;
  lastFluidWrite = performance.now();
  const rev = shortId();
  fluids.rev = rev;
  fluidWritten.push(JSON.stringify(fluids));
  if (fluidWritten.length > WRITTEN_KEPT) fluidWritten.shift();
  return writeFluids(fluids, rev).catch(reportSaveError);
}

/**
 * Supprime un fluide par l'outil Fluides, pour que Ctrl+Z l'annule. Un réglage encore en attente
 * part d'abord : l'outil relit les fluides, il ne doit pas en écraser un.
 */
async function deleteFluid(id: string) {
  if (fluidTimer) await writeFluidsNow();
  const message: FluidToolMessage = { type: "delete", fluid: id };
  await OBR.broadcast.sendMessage(FLUID_CHANNEL, message, { destination: "LOCAL" });
}

/** Comme `change`, pour les coulées (gardées sous leur propre clé). */
function changeFluids(apply: (data: FluidsData) => void, redraw = true) {
  apply(fluids);
  if (redraw) render();
  const wait = 120 - (performance.now() - lastFluidWrite);
  if (wait <= 0) writeFluidsNow();
  else if (!fluidTimer) fluidTimer = setTimeout(writeFluidsNow, wait);
}

const fluidById = (id: string) => fluids.fluids.find((fluid) => fluid.id === id);

function fluidCard(fluid: Fluid) {
  const unfolded = fluidOpen.has(fluid.id);
  const confirming = confirmFluidDelete === fluid.id;
  const head = `
    <div class="card-head">
      <button type="button" class="card-title" data-fluid-fold="${fluid.id}" aria-expanded="${unfolded}">
        ${icon("chevron", "chevron")}<span class="kind ${fluid.kind}">${icon(fluid.kind)}</span>${escape(fluid.name || t(`fluid.kind.${fluid.kind}`))}
      </button>
      <button type="button" class="icon-button" data-fluid-trace="${fluid.id}" title="${t("fluid.traceTitle")}">${icon("pencil")}</button>
      <button type="button" class="icon-button" data-fluid-toggle="${fluid.id}" aria-pressed="${!fluid.enabled}" title="${t(fluid.enabled ? "fluid.hide" : "fluid.show")}">${icon(fluid.enabled ? "eye" : "eyeOff")}</button>
      <button type="button" class="icon-button danger ${confirming ? "confirm-text" : ""}" data-fluid-delete="${fluid.id}" title="${t("fluid.delete")}">${
        confirming ? t("fluid.confirmDelete") : icon("trash")
      }</button>
    </div>`;
  if (!unfolded) return `<div class="card ${fluid.enabled ? "" : "off"}">${head}</div>`;
  const id = (field: string) => `fluid:${fluid.id}:${field}`;
  return `
    <div class="card ${fluid.enabled ? "" : "off"}">
      ${head}
      <div class="card-body">
        <label class="field-row name-row"><span>${t("fluid.name")}</span><input class="text-field" data-fluid-name="${fluid.id}" maxlength="40" value="${escape(fluid.name)}" /></label>
        <div class="fluid-actions">
          <button type="button" class="stop with-icon" data-fluid-trace="${fluid.id}">${icon("pencil")}${t("fluid.trace")}</button>
          ${
            // Une étendue n'a pas de courant : rien à inverser.
            isArea(fluid.kind)
              ? ""
              : `<button type="button" class="stop with-icon" data-fluid-reverse="${fluid.id}" ${fluid.strokes.length ? "" : "disabled"}>${icon("swap")}${t("fluid.reverse")}</button>`
          }
          ${help(t(`fluid.how.${fluid.kind}`))}
        </div>
        ${range(id("speed"), fluid.speed, 0.25, 3, 0.05, t(isArea(fluid.kind) ? "fluid.agitation" : "fluid.speed"), times(fluid.speed))}
        ${Object.keys(FLUID_OPTIONS[fluid.kind])
          .map((key) => range(id(key), fluid.options[key] ?? 0, 0, 1, 0.01, t(`fluid.option.${key}` as Parameters<typeof t>[0]), percent(fluid.options[key] ?? 0)))
          .join("")}
        <div class="field-row color-row">
          <span>${t("fluid.color")}</span>
          <span>
            <input type="color" data-fluid-color="${fluid.id}" value="${fluid.color ?? FLUID_COLOR_HINTS[fluid.kind]}" ${fluid.color ? "" : 'class="natural"'} />
            <button type="button" class="text-button" data-fluid-natural="${fluid.id}" ${fluid.color ? "" : "disabled"}>${t("fluid.natural")}</button>
          </span>
        </div>
        ${range(id("opacity"), fluid.opacity, 0, 1, 0.01, t("fluid.opacity"), percent(fluid.opacity))}
        <p class="hint flush">${t("fluid.stats", { strokes: fluid.strokes.length, rocks: fluid.rocks.length, segments: fluidCost(fluid), max: MAX_SEGMENTS })}${
          fluid.sources.length ? t("fluid.statsSources", { sources: fluid.sources.length }) : ""
        }${fluid.masks.length ? t("fluid.statsMasks", { masks: fluid.masks.length }) : ""}${fluid.shapes.length ? t("fluid.statsShapes", { shapes: fluid.shapes.length }) : ""}</p>
      </div>
    </div>`;
}

function fluidsTab() {
  return `
    <p class="label with-help">${t("fluid.addTitle")}${help(`${t("fluid.help")} ${t("fluid.directionHelp")}`)}</p>
    <div class="add-row fluid-add">
      ${FLUID_KINDS
        .map((kind) => `<button type="button" class="stop with-icon" data-add-fluid="${kind}" title="${t(`fluid.how.${kind}`)}">${icon(kind)}${t(`fluid.add.${kind}`)}</button>`)
        .join("")}
    </div>
    ${fluids.fluids.length ? `<div class="cards">${fluids.fluids.map(fluidCard).join("")}</div>` : `<p class="hint flush">${t("fluid.empty")}</p>`}`;
}

/**
 * Nouvelle coulée : l'outil s'ouvre sur ce type, et la coulée naît au premier trait, dans
 * l'historique de l'outil (Ctrl+Z la retire). Sa carte se déplie quand l'outil la choisit.
 */
async function addFluidOf(kind: FluidKind) {
  if (fluids.fluids.length >= MAX_FLUIDS) {
    OBR.notification.show(t("fluid.tooMany"), "WARNING");
    return;
  }
  await traceFluid(null, kind);
}

function onFluidRange(key: string, value: number) {
  const [, id, field] = key.split(":");
  changeFluids((data) => {
    const fluid = data.fluids.find((candidate) => candidate.id === id);
    if (!fluid) return;
    if (field === "speed" || field === "opacity") fluid[field] = value;
    else fluid.options[field] = value;
  }, false);
  const target = app.querySelector<HTMLElement>(`[data-value="${CSS.escape(key)}"]`);
  if (target) target.textContent = field === "speed" ? times(value) : percent(value);
}

// --- Réglages ----------------------------------------------------------------------------------

const LIMIT_KEYS = ["zones", "shapes", "effects", "lamps"] as const;

/** Choix de la langue, pour le MJ comme pour les joueurs. */
function languageSection() {
  const setting = languageSetting();
  return `
    <section class="settings">
      <p class="label with-help">${t("settings.language")}${help(t("settings.languageHelp"))}</p>
      <div class="segmented" role="group" aria-label="${t("settings.language")}">
        ${(["auto", ...LANGUAGES] as const)
          .map((value) => `<button type="button" data-language="${value}" aria-pressed="${value === setting}" ${value === "auto" ? "" : `lang="${value}"`}>${t(`language.${value}`)}</button>`)
          .join("")}
      </div>
    </section>`;
}


/** Soutien, guide et confidentialité, pour le MJ comme pour les joueurs. */
function aboutSection() {
  const language = currentLanguage();
  const guide = language === "en" ? GUIDE_URL : `${GUIDE_URL}${language}/`;
  return `
    <section class="settings about">
      <p class="label">${t("settings.about")}</p>
      <p class="hint flush">${t("settings.support")}</p>
      <p><a class="patreon" href="${PATREON_URL}" target="_blank" rel="noopener">${t("settings.patreon")}</a></p>
      <p class="hint flush"><button type="button" class="link-button" id="open-news">${t("news.open")}</button> · <a href="${guide}" target="_blank" rel="noopener">${t("settings.guide")}</a></p>
      <p class="hint flush">${t("settings.privacy")}</p>
    </section>`;
}

/** Son sur cet écran seulement (joueur, ou MJ dans ses réglages), en plus du volume général. */
const mySoundSection = () => `
  <section class="settings">
    <p class="label with-help">${t("player.sound")}${help(t("player.soundHint"))}</p>
    <label class="switch">
      <input type="checkbox" id="sound-mute" ${isSoundMuted() ? "checked" : ""} />
      <span>${t("player.soundMute")}</span>
    </label>
    <label class="field">
      <span class="field-row">${t("player.soundVolume")}<span class="value" data-value="sound-volume">${percent(soundVolume())}</span></span>
      <input type="range" id="sound-volume" min="0" max="1" step="0.01" value="${soundVolume()}" />
    </label>
  </section>`;

function onMySoundVolume(input: HTMLInputElement) {
  setSoundVolume(Number(input.value));
  const shown = app.querySelector<HTMLElement>('[data-value="sound-volume"]');
  if (shown) shown.textContent = percent(Number(input.value));
}

/** Abonnement de la salle : ce qu'il débloque, et comment l'obtenir. */
function premiumSection() {
  const until = premiumUntil();
  const date = until ? new Date(until * 1000).toLocaleDateString(currentLanguage(), { day: "numeric", month: "long", year: "numeric" }) : "";
  const status = until ? t(premiumOrigin() === "essai" ? "premium.trialActive" : "premium.active", { date }) : t("premium.inactive");
  return `
    <section class="settings">
      <p class="label">${t("premium.title")}</p>
      <p class="hint flush">${status}</p>
      <div class="add-row">
        ${isPremium() ? "" : `<button type="button" class="stop" id="premium-more">${t("premium.modal.open")}</button><button type="button" class="text-button" id="premium-unlock">${t("premium.modal.link", { name: "Patreon" })}</button>`}
        ${import.meta.env.DEV ? `<button type="button" class="stop" id="premium-trial">${t("premium.trial")}</button>` : ""}
        ${import.meta.env.DEV && isPremium() ? `<button type="button" class="stop" id="premium-remove">${t("premium.remove")}</button>` : ""}
      </div>
    </section>`;
}

/** Débloquer : la connexion Patreon s'ouvre dans une fenêtre ; le panneau attend la licence. */
async function unlock(button: HTMLButtonElement) {
  button.disabled = true;
  OBR.notification.show(t("premium.opening"), "INFO");
  const result: UnlockResult = await unlockWithPatreon().catch((error) => {
    console.error("[Tempest!]", error);
    return "patreon" as const;
  });
  button.disabled = false;
  const messages: Record<UnlockResult, [string, "SUCCESS" | "WARNING" | "ERROR" | null]> = {
    ok: [t("premium.unlocked"), "SUCCESS"],
    "pas-abonne": [t("premium.notMember"), "WARNING"],
    patreon: [t("premium.patreonError"), "ERROR"],
    bloque: [t("premium.popupBlocked"), "WARNING"],
    abandon: ["", null],
  };
  const [text, kind] = messages[result];
  if (kind) OBR.notification.show(text, kind);
}

/** Dev seulement : licence d'essai signée par le serveur de vite (vite.config.ts). */
async function trialLicence() {
  const response = await fetch(`/licence-essai?salle=${encodeURIComponent(OBR.room.id)}&jours=7`);
  const { licence } = (await response.json()) as { licence?: string };
  if (!licence) throw new Error(`licence d'essai : ${response.status}`);
  await writeLicence(licence);
}

function settingsTab() {
  const quality = qualitySetting();
  const raised = raisedLimits(limits);
  return `
    <section class="settings">
      <p class="label with-help">${t("settings.limits")}${help(t("settings.limitsHelp", { zones: DEFAULT_LIMITS.zones, shapes: DEFAULT_LIMITS.shapes, effects: DEFAULT_LIMITS.effects, lamps: DEFAULT_LIMITS.lamps }))}</p>
      ${LIMIT_KEYS.map(
        (key) => `
        <label class="limit">
          <span>${t(`settings.limit.${key}`)}</span>
          <input type="number" data-limit="${key}" min="${LIMIT_RANGES[key][0]}" max="${LIMIT_RANGES[key][1]}" step="1" value="${limits[key]}" />
        </label>`,
      ).join("")}
      ${raised.map((key) => `<p class="warning">⚠ ${t(`settings.warn.${key}`)}</p>`).join("")}
    </section>
    <section class="settings">
      <p class="label with-help">${t("settings.style")}${help(t("settings.styleHelp"))}</p>
      <div class="segmented" role="group" aria-label="${t("settings.style")}">
        ${(["realistic", "cartoon"] as const)
          .map((style) => `<button type="button" data-style="${style}" aria-pressed="${state.style === style}">${t(`settings.style.${style}`)}</button>`)
          .join("")}
      </div>
    </section>
    <section class="settings">
      <p class="label with-help">${t("settings.display")}${help(t("settings.displayHelp"))}</p>
      <div class="segmented" role="group" aria-label="${t("player.quality")}">
        ${(["auto", ...QUALITIES] as const)
          .map((value) => `<button type="button" data-quality="${value}" aria-pressed="${value === quality}">${t(`quality.${value}`)}</button>`)
          .join("")}
      </div>
    </section>
    ${premiumSection()}
    ${mySoundSection()}
    <section class="settings">
      <p class="label">${t("settings.debug")}</p>
      <div class="with-help">
        <label class="switch">
          <input type="checkbox" id="sound-debug" ${isSoundDebug() ? "checked" : ""} />
          <span>${t("sound.debug")}</span>
        </label>
        ${help(t("sound.debug.hint"))}
      </div>
    </section>
    ${languageSection()}
    ${aboutSection()}`;
}

let render = renderGM;

const effectById = (id: string) => state.weather.find((effect) => effect.id === id);

/** Valeur d'un curseur appliquée à l'état, et son affichage mis à jour sans tout redessiner. */
function onRange(key: string, value: number) {
  if (key.startsWith("lamp:")) {
    onLampRange(key, value);
    return;
  }
  if (key.startsWith("fluid:")) {
    onFluidRange(key, value);
    return;
  }
  const shown = (text: string) => {
    const target = app.querySelector<HTMLElement>(`[data-value="${CSS.escape(key)}"]`);
    if (target) target.textContent = text;
  };
  if (key === "hour") {
    change((draft) => {
      const time = ownLookOf(draft).time;
      time.hour = value;
      if (time.pace) time.since = Date.now();
    }, false);
    shown(hourText(value));
    return;
  }
  if (key.startsWith("filter:")) {
    const kind = key.slice(7);
    change((draft) => (ownLookOf(draft).filters.find((filter) => filter.kind === kind)!.amount = value), false);
    shown(CENTERED.has(kind) ? signedPercent(value) : percent(value));
    return;
  }
  type Field = "direction" | "speed" | "intensity" | "scale" | "opacity" | "turbulence" | "gusts" | "variety" | "patches" | OptionKey;
  const [id, field] = key.split(":") as [string, Field];
  change((draft) => {
    const effect = draft.weather.find((candidate) => candidate.id === id);
    if (!effect) return;
    if ((OPTION_KEYS as readonly string[]).includes(field)) effect.options[field as OptionKey] = value;
    else effect[field as Exclude<Field, OptionKey>] = value;
  }, false);
  shown(field === "direction" ? `${value}°` : field === "scale" || field === "speed" ? times(value) : percent(value));
  if (field === "direction") {
    const arrow = app.querySelector<HTMLElement>(`[data-arrow="${CSS.escape(id)}"]`);
    if (arrow) arrow.style.transform = `rotate(${value}deg)`;
  }
  if (field === "intensity") {
    const summary = app.querySelector<HTMLElement>(`[data-fold="${CSS.escape(id)}"] .summary`);
    if (summary) summary.textContent = percent(value);
  }
}

const ownLookOf = (draft: TempestState) => draft.looks.find((look) => look.zone === zoneId)!;

function wireGM() {
  app.addEventListener("click", async (event) => {
    const target = event.target as HTMLElement;
    const button = target.closest<HTMLButtonElement>("button");
    if (!button) return;
    const data = button.dataset;
    if (onSoundClick(button)) return;
    if (button.id === "premium-unlock") return void unlock(button);
    if (button.id === "premium-more") return void openPremium();
    if (button.id === "premium-trial")
      return void trialLicence().catch((error) => {
        console.error("[Tempest!]", error);
        OBR.notification.show(t("premium.trialError"), "ERROR");
      });
    if (button.id === "premium-remove") return void writeLicence(null).catch(console.error);
    if (data.burst) {
      const message: BurstMessage = { kind: data.burst as BurstKind };
      OBR.broadcast.sendMessage(BURST_CHANNEL, message, { destination: "ALL" }).catch(console.error);
      return;
    }
    if (button.id === "stop") change((draft) => (draft.paused = !draft.paused), true, true);
    else if (data.preset) togglePreset(BUILTIN_PRESETS.find((preset) => preset.id === data.preset)!);
    else if (data.custom) {
      const preset = customPresets().find((candidate) => candidate.id === data.custom);
      if (preset) togglePreset(preset);
    } else if (button.id === "undo-preset" && lastApplied) {
      const { restore } = lastApplied;
      dismissUndo();
      change(restore, true, true);
    } else if (button.id === "dismiss-undo") dismissUndo();
    else if (button.id === "place-lamp") placeLamps().catch(console.error);
    else if (button.id === "reset") {
      // On dit d'abord ce qui sera retiré ; la remise à zéro attend la confirmation.
      dismissUndo();
      resetting = !resetting;
      render();
    } else if (button.id === "reset-scene") resetZone();
    else if (button.id === "reset-all") resetZone(true);
    else if (button.id === "reset-cancel") {
      resetting = false;
      render();
    } else if (data.transition) {
      change((draft) => (draft.transition = Number(data.transition)));
    } else if (button.id === "new-preset") {
      saving = true;
      render();
      const input = app.querySelector<HTMLInputElement>("#preset-name");
      input?.focus();
      input?.select();
    } else if (button.id === "save-preset") savePreset();
    else if (button.id === "cancel-save") {
      saving = false;
      render();
    } else if (data.deletePreset) {
      if (confirmDelete === data.deletePreset) {
        confirmDelete = undefined;
        storeCustomPresets(customPresets().filter((preset) => preset.id !== data.deletePreset));
      } else confirmDelete = data.deletePreset;
      render();
    } else if (data.lampFold) {
      if (lampOpen.has(data.lampFold)) lampOpen.delete(data.lampFold);
      else lampOpen.add(data.lampFold);
      render();
    } else if (data.lampDelete) removeLamps([data.lampDelete]);
    else if (data.lampFind) findLamp(data.lampFind);
    else if (button.id === "open-news") void openNews();
    else if (button.id === "zone-find") findZone();
    else if (data.lampToggle) {
      const lampId = data.lampToggle;
      change((draft) => {
        const lamp = draft.lamps.find((candidate) => candidate.id === lampId);
        if (lamp) lamp.enabled = !lamp.enabled;
      });
    }
    else if (data.lampShape) {
      const [id, shape] = data.lampShape.split(":") as [string, LampShape];
      change((draft) => {
        const lamp = draft.lamps.find((candidate) => candidate.id === id);
        if (lamp && LAMP_SHAPES.includes(shape)) lamp.shape = shape;
      });
    } else if (data.lampAnimation) {
      const [id, animation] = data.lampAnimation.split(":") as [string, LampAnimation];
      change((draft) => {
        const lamp = draft.lamps.find((candidate) => candidate.id === id);
        if (lamp && LAMP_ANIMATIONS.includes(animation)) lamp.animation = animation;
      });
    } else if (data.lampWhen) {
      const [id, when] = data.lampWhen.split(":");
      change((draft) => {
        const lamp = draft.lamps.find((candidate) => candidate.id === id);
        if (lamp) lamp.day = when === "always";
      });
    } else if (data.lampPreset) {
      const [id, preset] = data.lampPreset.split(":") as [string, LampPreset];
      change((draft) => {
        const lamp = draft.lamps.find((candidate) => candidate.id === id);
        if (lamp) Object.assign(lamp, LAMP_PRESETS[preset]);
      });
    } else if (data.addFluid) addFluidOf(data.addFluid as FluidKind).catch(console.error);
    else if (data.fluidFold) {
      if (fluidOpen.has(data.fluidFold)) fluidOpen.delete(data.fluidFold);
      else fluidOpen.add(data.fluidFold);
      render();
    } else if (data.fluidTrace) traceFluid(data.fluidTrace).catch(console.error);
    else if (data.fluidToggle) changeFluids(() => (fluidById(data.fluidToggle!)!.enabled = !fluidById(data.fluidToggle!)!.enabled));
    else if (data.fluidReverse) changeFluids(() => fluidById(data.fluidReverse!)?.strokes.forEach(reverseStroke));
    else if (data.fluidNatural) changeFluids(() => (fluidById(data.fluidNatural!)!.color = null));
    else if (data.fluidDelete) {
      if (confirmFluidDelete === data.fluidDelete) {
        confirmFluidDelete = undefined;
        deleteFluid(data.fluidDelete).catch(console.error);
        render();
      } else {
        confirmFluidDelete = data.fluidDelete;
        render();
      }
    } else if (data.style) change((draft) => (draft.style = data.style === "cartoon" ? "cartoon" : "realistic"));
    else if (data.quality) {
      setQuality(data.quality as Quality | "auto");
      render();
    } else if (data.language) {
      chooseLanguage(data.language as Language | "auto");
      render();
    }
    else if (data.tab) {
      tab = data.tab as Tab;
      saving = false;
      confirmDelete = undefined;
      resetting = false;
      render();
      // Nouvel onglet : on repart du haut.
      app.querySelector<HTMLElement>(".content")?.scrollTo(0, 0);
    } else if (button.id === "paint") {
      // L'outil s'ouvre sur la zone choisie ; depuis « Toute la scène », la première forme en crée une.
      await setToolSettings({ zone: zoneId === SCENE_ZONE ? null : zoneId });
      await OBR.tool.activateTool(TOOL_ID);
    } else if (data.add) {
      const effect = defaultEffect(data.add as WeatherKind, zoneId);
      open.add(effect.id);
      change((draft) => draft.weather.push(effect), true, true);
    } else if (data.duplicate) {
      // La copie se place juste sous l'original, dépliée pour être réglée aussitôt.
      const original = effectById(data.duplicate)!;
      const copy = { ...structuredClone(original), id: shortId() };
      if (state.weather.filter((effect) => effect.zone === copy.zone).length < limits.effects) {
        open.add(copy.id);
        change((draft) => draft.weather.splice(draft.weather.findIndex((effect) => effect.id === original.id) + 1, 0, copy), true, true);
      }
    } else if (data.fold) {
      if (open.has(data.fold)) open.delete(data.fold);
      else open.add(data.fold);
      render();
    } else if (data.toggle) change(() => (effectById(data.toggle!)!.enabled = !effectById(data.toggle!)!.enabled), true, true);
    else if (data.delete) change((draft) => (draft.weather = draft.weather.filter((effect) => effect.id !== data.delete)), true, true);
    else if (data.natural) change(() => (effectById(data.natural!)!.color = null));
    else if (button.id === "own") change((draft) => draft.looks.push({ ...structuredClone(draft.looks[0]), zone: zoneId }), true, true);
    else if (button.id === "follow") change((draft) => (draft.looks = draft.looks.filter((look) => look.zone !== zoneId)), true, true);
    else if (data.moment)
      change(
        (draft) => {
          const time = ownLookOf(draft).time;
          time.hour = MOMENT_HOURS[data.moment as keyof typeof MOMENT_HOURS];
          if (time.pace) time.since = Date.now();
        },
        true,
        true,
      );
    else if (data.pace)
      change((draft) => {
        const time = ownLookOf(draft).time;
        settleHour(time, Date.now());
        time.pace = Number(data.pace);
        time.since = time.pace ? Date.now() : 0;
      });
  });

  app.addEventListener("input", (event) => {
    const input = event.target as HTMLInputElement;
    if (input.id === "sound-volume") return onMySoundVolume(input);
    if (input.dataset.range && onSoundRange(input.dataset.range, Number(input.value))) return;
    if (input.dataset.range) onRange(input.dataset.range, Number(input.value));
    else if (input.dataset.color) {
      change(() => (effectById(input.dataset.color!)!.color = input.value.toLowerCase()), false);
      // Mis à jour sur place : redessiner fermerait le sélecteur.
      input.classList.remove("natural");
      const natural = app.querySelector<HTMLButtonElement>(`[data-natural="${CSS.escape(input.dataset.color)}"]`);
      if (natural) natural.disabled = false;
    }
    else if (input.dataset.lampColor) {
      const lampId = input.dataset.lampColor;
      change(() => (state.lamps.find((lamp) => lamp.id === lampId)!.color = input.value.toLowerCase()), false);
      // Sans redessiner (le sélecteur se fermerait) : l'autre sélecteur de la carte, et la lueur de la pastille, suivent.
      app.querySelectorAll<HTMLInputElement>(`[data-lamp-color="${CSS.escape(lampId)}"]`).forEach((other) => {
        other.value = input.value;
        other.style.color = input.value;
      });
    }
    else if (input.dataset.fluidColor) {
      changeFluids(() => (fluidById(input.dataset.fluidColor!)!.color = input.value.toLowerCase()), false);
      input.classList.remove("natural");
      const natural = app.querySelector<HTMLButtonElement>(`[data-fluid-natural="${CSS.escape(input.dataset.fluidColor)}"]`);
      if (natural) natural.disabled = false;
    }
    else if (input.dataset.momentColor) {
      change((draft) => (ownLookOf(draft).time.colors[input.dataset.momentColor as keyof Look["time"]["colors"]] = input.value.toLowerCase()), false);
      const sky = app.querySelector<HTMLInputElement>(".sky");
      if (sky) sky.style.background = skyGradient(ownLookOf(state));
    }
  });

  app.addEventListener("change", (event) => {
    const input = event.target as HTMLInputElement | HTMLSelectElement;
    if (onSoundChangeInput(input)) return;
    if (input.id === "sound-mute") return setSoundMuted((input as HTMLInputElement).checked);
    if (input.id === "zone") {
      zoneId = input.value;
      saving = false;
      resetting = false;
      render();
    } else if ((input as HTMLInputElement).dataset.limit) {
      const key = (input as HTMLInputElement).dataset.limit as keyof Limits;
      limits = { ...limits, [key]: parseLimit(key, input.value, limits[key]) };
      writeLimits(limits).catch((error) => {
        console.error("[Tempest!]", error);
        OBR.notification.show(t("panel.saveError"), "ERROR");
      });
      render();
    } else if (input.dataset.lampZone) {
      const lampId = input.dataset.lampZone;
      const zone = input.value === SCENE_ZONE || zones.some((candidate) => candidate.id === input.value) ? input.value : SCENE_ZONE;
      change((draft) => {
        const lamp = draft.lamps.find((candidate) => candidate.id === lampId);
        if (lamp) lamp.zone = zone;
      });
    } else if (input.dataset.lampWalls) {
      const lampId = input.dataset.lampWalls;
      const blocked = (input as HTMLInputElement).checked;
      change((draft) => {
        const lamp = draft.lamps.find((candidate) => candidate.id === lampId);
        if (lamp) lamp.walls = blocked;
      });
    } else if (input.dataset.shape) {
      const shape = input.value as LeafShape;
      if (LEAF_SHAPES.includes(shape)) change(() => (effectById(input.dataset.shape!)!.shape = shape));
    } else if ((input as HTMLInputElement).dataset.fluidName) {
      const fluid = fluidById((input as HTMLInputElement).dataset.fluidName!);
      if (fluid) changeFluids(() => (fluid.name = input.value.trim().slice(0, 40)));
    } else if (input.id === "time-on") change((draft) => (ownLookOf(draft).time.enabled = (input as HTMLInputElement).checked), true, true);
    else if ((input as HTMLInputElement).dataset.filter) {
      const kind = (input as HTMLInputElement).dataset.filter;
      change((draft) => (ownLookOf(draft).filters.find((filter) => filter.kind === kind)!.enabled = (input as HTMLInputElement).checked), true, true);
    }
  });

  // Sections « Variations naturelles » : leur état ouvert ou fermé survit aux redessins.
  app.addEventListener(
    "toggle",
    (event) => {
      const id = (event.target as HTMLDetailsElement).dataset?.variations;
      if (!id) return;
      if ((event.target as HTMLDetailsElement).open) variationsOpen.add(id);
      else variationsOpen.delete(id);
    },
    true,
  );

  // Nom d'ambiance : Entrée enregistre, Échap renonce.
  app.addEventListener("keydown", (event) => {
    if ((event.target as HTMLElement).id !== "preset-name") return;
    if (event.key === "Enter") savePreset();
    else if (event.key === "Escape") {
      saving = false;
      render();
    }
  });

  // Sélecteur de couleur quitté : le redessin attendu peut se faire.
  app.addEventListener("focusout", (event) => {
    const input = event.target as HTMLInputElement;
    if (input.type === "color" && renderLater) setTimeout(() => renderLater && render(), 0);
  });

  // Pendant qu'un curseur est tenu, la scène ne redessine pas le panneau sous le doigt.
  app.addEventListener("pointerdown", (event) => {
    if ((event.target as HTMLElement).matches("input[type=range]")) holding = true;
  });
  window.addEventListener("pointerup", () => {
    if (!holding) return;
    holding = false;
    if (writeTimer) write();
    if (fluidTimer) writeFluidsNow();
    flushSound();
  });
}

// --- Joueurs ---------------------------------------------------------------------------------

function renderPlayer() {
  const quality = qualitySetting();
  app.innerHTML = `
    <header class="bar"><strong>${t("player.title")}</strong></header>
    <main class="content">
      <div class="with-help">
        <label class="switch">
          <input type="checkbox" id="mute" ${isMuted() ? "checked" : ""} />
          <span>${t("player.mute")}</span>
        </label>
        ${help(t("player.muteHint"))}
      </div>
      ${mySoundSection()}
      <p class="label">${t("player.quality")}</p>
      <div class="segmented" role="group" aria-label="${t("player.quality")}">
        ${(["auto", ...QUALITIES] as const)
          .map((value) => `<button type="button" data-quality="${value}" aria-pressed="${value === quality}">${t(`quality.${value}`)}</button>`)
          .join("")}
      </div>
      ${languageSection()}
      ${aboutSection()}
    </main>`;
  app.querySelector<HTMLInputElement>("#mute")!.onchange = (event) => setMuted((event.target as HTMLInputElement).checked);
  app.querySelector<HTMLButtonElement>("#open-news")!.onclick = () => void openNews();
  app.querySelector<HTMLInputElement>("#sound-mute")!.onchange = (event) => setSoundMuted((event.target as HTMLInputElement).checked);
  app.querySelector<HTMLInputElement>("#sound-volume")!.oninput = (event) => onMySoundVolume(event.target as HTMLInputElement);
  app.querySelectorAll<HTMLButtonElement>("[data-quality]").forEach((button) => {
    button.onclick = () => {
      setQuality(button.dataset.quality as Quality | "auto");
      renderPlayer();
    };
  });
  app.querySelectorAll<HTMLButtonElement>("[data-language]").forEach((button) => {
    button.onclick = () => {
      chooseLanguage(button.dataset.language as Language | "auto");
      renderPlayer();
    };
  });
}

// --- Démarrage ---------------------------------------------------------------------------------

async function applyTheme() {
  const theme = await OBR.theme.getTheme();
  document.documentElement.dataset.theme = theme.mode === "LIGHT" ? "light" : "dark";
}

function renderNoScene() {
  app.innerHTML = `<header class="bar"><strong>${t("app.name")}</strong></header><main class="content"><p class="soon">${t("app.noScene")}</p></main>`;
}

async function loadScene() {
  if (!(await OBR.scene.isReady())) {
    renderNoScene();
    return;
  }
  [state, zones, limits, fluids] = await Promise.all([readState(), readZones().then((data) => data.zones), readLimits(), readFluids()]);
  const items = await OBR.scene.items.getItems();
  itemNames = new Map(items.map((item) => [item.id, item.name]));
  drawnShapes = drawnShapesOf(items);
  renderGM();
}

/** L'heure avance seule : le panneau suit, sans redessiner (on peut être en train de glisser). */
setInterval(() => {
  if (tab !== "time" || holding || !state) return;
  const look = state.looks.find((candidate) => candidate.zone === zoneId);
  if (!look?.time.enabled || !look.time.pace) return;
  const hour = hourNow(look.time, Date.now());
  const shown = app.querySelector<HTMLElement>('[data-value="hour"]');
  const slider = app.querySelector<HTMLInputElement>('[data-range="hour"]');
  if (shown) shown.textContent = hourText(hour);
  if (slider) slider.value = String(hour);
}, 1000);

OBR.onReady(async () => {
  document.documentElement.lang = htmlLang();
  await applyTheme();
  OBR.theme.onChange(applyTheme);
  startHelpTips(app);
  // Langue changée ailleurs (un autre panneau de l'extension) : le panneau suit.
  onLanguageChange(() => {
    if (render === renderPlayer) renderPlayer();
    else if (state && !holding) renderGM();
  });
  if ((await OBR.player.getRole()) !== "GM") {
    render = renderPlayer;
    renderPlayer();
    return;
  }
  wireGM();
  await startPremium();
  onPremiumChange(() => {
    if (state && !holding) renderGM();
  });
  // Au rechargement, le panneau peut s'ouvrir avant la scène : il attend qu'elle soit prête.
  OBR.scene.onReadyChange(() => loadScene().catch(console.error));
  onStateChange((next) => {
    // Son propre écho, ou un curseur tenu : rien à redessiner.
    if (written.includes(JSON.stringify(next)) || holding || writeTimer) return;
    // Changé ailleurs : l'instantané d'« Annuler » ne correspond plus.
    dismissUndo();
    state = next;
    if (state) renderGM();
  });
  onZonesChange((data) => {
    zones = data.zones;
    if (!holding && state) renderGM();
  });
  // Noms des porteurs de lumière : seulement si l'un d'eux change (pas à chaque déplacement).
  OBR.scene.items.onChange((items) => {
    const next = new Map(items.map((item) => [item.id, item.name]));
    const relevant = state?.lamps.some((lamp) => next.get(lamp.item) !== itemNames.get(lamp.item));
    itemNames = next;
    drawnShapes = drawnShapesOf(items);
    if (relevant && !holding && tab === "lamps") renderGM();
  });
  onFluidsChange((data) => {
    // Son propre écho, ou un curseur tenu : rien à redessiner.
    if (fluidWritten.includes(JSON.stringify(data)) || holding || fluidTimer) return;
    fluids = data;
    if (state) renderGM();
  });
  // Coulée choisie dans l'outil (ou tout juste créée par un trait) : sa carte se déplie.
  OBR.broadcast.onMessage(FLUID_CHANNEL, ({ data }) => {
    const message = data as FluidToolMessage;
    if (message.type !== "selection" || !message.fluid || fluidOpen.has(message.fluid)) return;
    fluidOpen.add(message.fluid);
    if (tab === "fluids" && !holding && state) renderGM();
  });
  onLimitsChange((value) => {
    limits = value;
    if (!holding && state) renderGM();
  });
  // « Ajouter de la météo » sur une carte : le panneau s'ouvre sur sa zone. Une lumière choisie
  // dans l'outil Lumières : il s'ouvre sur sa carte, dépliée.
  const showLamp = (lampId: string) => {
    tab = "lamps";
    lampOpen.add(lampId);
    if (!state) return;
    renderGM();
    app.querySelector(`[data-lamp-fold="${CSS.escape(lampId)}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" });
  };
  OBR.broadcast.onMessage(PANEL_CHANNEL, async ({ data }) => {
    const message = data as PanelMessage;
    if (message.type === "lamp") return showLamp(message.lampId);
    if (message.type === "sound") {
      tab = "sounds";
      revealSource(message.sourceId);
      if (state) renderGM();
      return;
    }
    zoneId = message.zoneId;
    tab = "weather";
    zones = (await readZones()).zones;
    if (state) renderGM();
  });
  await loadScene();
  await startSoundTab(() => {
    if (tab === "sounds" && state) renderGM();
  }, () => holding);
});
