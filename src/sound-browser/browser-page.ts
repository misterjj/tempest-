// Page de la fenêtre « Bibliothèque de sons » (voir browser-modal.ts) : chercher, filtrer par univers
// et catégorie, écouter chez soi, mettre en favori, puis ajouter un fond sonore, choisir le son
// d'un objet, ou garnir la table de bruitages. Favoris, récents et univers choisi restent dans ce navigateur.

import OBR from "@owlbear-rodeo/sdk";
import "./browser-page.css";
import { t, currentLanguage, htmlLang, onLanguageChange, type Key } from "../i18n";
import { icon } from "../panel/icons";
import { SOUNDS_URL, say, type Category, type Genre } from "../sound/sets";
import { byName, catalogue, categoriesOf, filterEntries, genresOf, inGenre, tracks, type Entry } from "../sound/catalogue";
import { SOUND_KEY, parseSound } from "../sound/state";
import { CATEGORIES, GENRES } from "../sound/sets";
import { SOUND_BROWSER_MODAL, sendPick } from "./browser-modal";
import { Engine } from "../sound/engine";
import { MAX_BOARD, effectById } from "../sound/effects";
import { boardFull, onBoardChange, readBoard, toggleOnBoard } from "../sound/board";

const params = new URLSearchParams(location.search);
const kind = params.get("for") === "source" ? "source" : params.get("for") === "effect" ? "effect" : "ambience";
const sourceId = params.get("source") ?? "";
const current = params.get("current") ?? "";
/** Les ambiances (ou les sons à poser), puis chaque piste seule. */
const main = catalogue(kind);
const trackList = tracks(kind);
const entries = [...main, ...trackList];
/** Vue affichée : les ambiances (ou sons à poser), ou les pistes à la carte. */
let view: "main" | "tracks" = "main";
const shownList = () => (view === "main" ? main : trackList);
/** Pistes montrées sous les ambiances qui répondent à une recherche, avant « voir tout ». */
const TRACK_PREVIEW = 6;

const escape = (text: string) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const k = (key: string, vars?: Record<string, string | number>) => t(key as Key, vars);

// --- Ce que le navigateur retient ---------------------------------------------------------------

const STORE = `tempest/bibliotheque/${kind}`;
const read = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(`${STORE}/${key}`);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
};
const write = (key: string, value: unknown) => {
  try {
    localStorage.setItem(`${STORE}/${key}`, JSON.stringify(value));
  } catch {
    /* stockage plein ou refusé : tant pis */
  }
};

/** L'univers de la campagne : choisi une fois, il reste. */
let genre = ((): Genre | undefined => {
  const saved = read<string | null>("univers", null);
  return GENRES.includes(saved as Genre) ? (saved as Genre) : undefined;
})();
let category: Category | "favourites" | undefined;
let query = "";
const favourites = new Set(read<string[]>("favoris", []).filter((id) => entries.some((entry) => entry.id === id)));
let recents = read<string[]>("recents", []).filter((id) => entries.some((entry) => entry.id === id));
/** Fonds sonores de la scène : combien de fois chaque ambiance y est. */
let inScene = new Map<string, number>();
/** Bouton « Ajouter » qui vient de servir : il dit « ✓ » un instant. */
let justAdded: string | undefined;

// --- Écoute -------------------------------------------------------------------------------------

let audio: HTMLAudioElement | undefined;
let playing: string | undefined;

function stop() {
  audio?.pause();
  audio = undefined;
  playing = undefined;
}

/** Écoute d'un bruitage : le moteur du jeu, pour entendre une variante comme les joueurs. */
let effectEngine: Engine | undefined;
function playEffect(entry: Entry) {
  const effect = effectById(entry.id);
  if (!effect) return;
  stop();
  if (!effectEngine) {
    effectEngine = new Engine(new AudioContext(), SOUNDS_URL);
    effectEngine.volume = 0.8;
  }
  void (effectEngine.ctx as AudioContext).resume();
  playing = entry.id;
  renderList();
  effectEngine.effect(effect, 1).catch((error) => console.error("[Tempest!] écoute", error)).finally(() => {
    // Le bouton redevient « écouter » : chaque clic joue une autre variante.
    setTimeout(() => {
      if (playing !== entry.id) return;
      playing = undefined;
      renderList();
    }, 600);
  });
}

function play(entry: Entry) {
  if (kind === "effect") return playEffect(entry);
  const again = playing === entry.id;
  stop();
  if (again || !entry.preview) return renderList();
  audio = new Audio(SOUNDS_URL + entry.preview);
  audio.loop = true;
  audio.volume = Math.min(1, 0.55 * 10 ** (entry.gain / 20));
  playing = entry.id;
  audio.play().catch((error) => {
    console.error("[Tempest!] écoute", error);
    if (playing === entry.id) stop();
    renderList();
  });
  renderList();
}

// --- Affichage ----------------------------------------------------------------------------------

const app = document.querySelector<HTMLDivElement>("#app")!;

function chip(attr: string, value: string, label: string, on: boolean, extra = "") {
  return `<button type="button" class="chip" ${attr}="${value}" aria-pressed="${on}">${extra}${escape(label)}</button>`;
}

function renderShell() {
  document.documentElement.lang = htmlLang(currentLanguage());
  app.innerHTML = `
    <main>
      <header>
        <div class="top">
          <div class="hero-icon">${icon("speaker")}</div>
          <div class="titles"><h1>${t("browser.title")}</h1></div>
          <button type="button" class="close" data-close title="${t("browser.close")}" aria-label="${t("browser.close")}">${icon("close")}</button>
        </div>
        <div class="views" role="tablist">
          ${kind === "effect" ? `<span class="views-hint">${t("browser.forEffect")}</span>` : `<button type="button" role="tab" data-view="main" aria-selected="${view === "main"}">${t(kind === "source" ? "browser.view.source" : "browser.view.ambience")} <span>${main.length}</span></button>
          <button type="button" role="tab" data-view="tracks" aria-selected="${view === "tracks"}">${t("browser.view.tracks")} <span>${trackList.length}</span></button>
          <span class="views-hint">${t(view === "tracks" ? "browser.tracksHint" : kind === "source" ? "browser.forSource" : "browser.forAmbience")}</span>`}
        </div>
        <label class="search">${icon("search")}<input id="query" type="search" placeholder="${escape(t("browser.search"))}" value="${escape(query)}" autocomplete="off" /></label>
        <div class="chips" id="genres"></div>
        <div class="chips" id="categories"></div>
      </header>
      <section id="list" aria-live="polite"></section>
    </main>`;
  renderFilters();
  renderList();
  app.querySelector<HTMLInputElement>("#query")!.focus();
}

function renderFilters() {
  const genres = genresOf(shownList());
  app.querySelector("#genres")!.innerHTML = genres.length
    ? [chip("data-genre", "", t("browser.allGenres"), !genre), chip("data-genre", "universal", k("genre.universal"), genre === "universal"),
       ...genres.map((one) => chip("data-genre", one, k(`genre.${one}`), genre === one))].join("")
    : "";
  const shown = shownList().filter((entry) => inGenre(entry, genre));
  app.querySelector("#categories")!.innerHTML = [
    chip("data-category", "", t("browser.allCategories"), !category),
    chip("data-category", "favourites", t("browser.favourites"), category === "favourites", icon("star")),
    ...categoriesOf(shown).map((one) => chip("data-category", one, k(`category.${one}`), category === one)),
  ].join("");
}

function card(entry: Entry) {
  const name = say(entry.name);
  const isCurrent = kind === "source" && entry.id === current;
  const count = inScene.get(entry.id) ?? 0;
  const onBoard = kind === "effect" && readBoard().includes(entry.id);
  const meta = [
    entry.from ? k("sound.trackOf", { set: say(entry.from) }) : "",
    k(`category.${entry.category}`),
    entry.layers.length ? k("browser.layers", { n: entry.layers.length }) : "",
    entry.radius ? k("sound.source.cells", { n: entry.radius }) : "",
    ...entry.genres.filter((one) => one !== "universal").map((one) => k(`genre.${one}`)),
  ].filter(Boolean);
  const description = entry.text ? say(entry.text) : "";
  const added = justAdded === entry.id;
  return `
    <article class="sound ${playing === entry.id ? "playing" : ""} ${isCurrent ? "current" : ""}">
      <button type="button" class="play" data-play="${entry.id}" ${entry.preview ? "" : "disabled"} title="${t(playing === entry.id ? "browser.stop" : "browser.preview")}" aria-label="${t(playing === entry.id ? "browser.stop" : "browser.preview")}">${icon(playing === entry.id ? "stop" : "play")}</button>
      <div class="info">
        <strong>${escape(name)}${isCurrent ? `<span class="badge">${t("browser.current")}</span>` : ""}${count ? `<span class="badge">${k("browser.inScene", { n: count })}</span>` : ""}${onBoard ? `<span class="badge">${t("browser.onBoard")}</span>` : ""}</strong>
        ${description ? `<p class="text" title="${escape(description)}">${escape(description)}</p>` : ""}
        <p class="meta">${meta.map(escape).join(" · ")}</p>
      </div>
      <button type="button" class="star" data-star="${entry.id}" aria-pressed="${favourites.has(entry.id)}" title="${t(favourites.has(entry.id) ? "browser.unfavourite" : "browser.favourite")}">${icon("star")}</button>
      ${kind === "effect" ? effectPick(entry, onBoard) : `<button type="button" class="pick ${added ? "done" : ""}" data-pick="${entry.id}" ${isCurrent ? "disabled" : ""}>${added ? icon("check") : t(kind === "source" ? "browser.choose" : "browser.add")}</button>`}
    </article>`;
}

/** Bouton d'un bruitage : sur la table ou retiré ; la table pleine n'accepte plus rien. */
function effectPick(entry: Entry, onBoard: boolean) {
  const full = !onBoard && boardFull();
  const title = full ? ` title="${escape(k("browser.boardFull", { n: MAX_BOARD }))}"` : "";
  return `<button type="button" class="pick ${onBoard ? "done" : ""}" data-pick="${entry.id}" ${full ? "disabled" : ""}${title}>${t(onBoard ? "browser.removeFromBoard" : "browser.addToBoard")}</button>`;
}

const ordered = (list: Entry[]) => [...list].sort((a, b) => CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category) || byName(a, b));

function renderList() {
  const list = app.querySelector("#list");
  if (!list) return;
  const found = ordered(filterEntries(shownList(), { genre, category, query, favourites }));
  // Une recherche dans les ambiances montre aussi les premières pistes qui y répondent.
  const extra = view === "main" && query.trim() ? ordered(filterEntries(trackList, { genre, category, query, favourites })) : [];
  const extraSection = extra.length
    ? `<h2>${t("browser.view.tracks")} <span>${extra.length}</span></h2><div class="grid">${extra.slice(0, TRACK_PREVIEW).map(card).join("")}</div>${
        extra.length > TRACK_PREVIEW ? `<button type="button" class="more" data-view="tracks">${k("browser.moreTracks", { n: extra.length })}</button>` : ""
      }`
    : "";
  if (!found.length && extraSection) {
    list.innerHTML = extraSection;
    return;
  }
  if (!found.length) {
    list.innerHTML = `<p class="empty">${t(category === "favourites" && !query ? "browser.noFavourites" : "browser.none")}</p>`;
    return;
  }
  // Sans recherche ni catégorie : les récents d'abord, puis tout, rangé par catégorie.
  if (!query.trim() && !category) {
    const recent = recents.map((id) => found.find((entry) => entry.id === id)).filter((entry): entry is Entry => !!entry).slice(0, 4);
    const groups = CATEGORIES.map((one) => [one, found.filter((entry) => entry.category === one)] as const).filter(([, group]) => group.length);
    list.innerHTML = `
      ${recent.length ? `<h2>${t("browser.recents")}</h2><div class="grid">${recent.map(card).join("")}</div>` : ""}
      ${groups.map(([one, group]) => `<h2>${k(`category.${one}`)} <span>${group.length}</span></h2><div class="grid">${group.map(card).join("")}</div>`).join("")}`;
    return;
  }
  list.innerHTML = `<h2>${k("browser.count", { n: found.length })}</h2><div class="grid">${found.map(card).join("")}</div>${extraSection}`;
}

// --- Gestes -------------------------------------------------------------------------------------

function pick(entry: Entry) {
  recents = [entry.id, ...recents.filter((id) => id !== entry.id)].slice(0, 8);
  write("recents", recents);
  if (kind === "effect") {
    toggleOnBoard(entry.id);
    renderList();
    return;
  }
  if (kind === "source") {
    stop();
    void sendPick({ for: "source", source: sourceId, sound: entry.id }).then(() => OBR.modal.close(SOUND_BROWSER_MODAL));
    return;
  }
  void sendPick({ for: "ambience", set: entry.id });
  justAdded = entry.id;
  renderList();
  setTimeout(() => {
    if (justAdded !== entry.id) return;
    justAdded = undefined;
    renderList();
  }, 1200);
}

app.addEventListener("click", (event) => {
  const target = (event.target as Element).closest<HTMLElement>("button");
  if (!target) return;
  const data = target.dataset;
  const entry = (id?: string) => entries.find((candidate) => candidate.id === id);
  if ("close" in data) {
    stop();
    void OBR.modal.close(SOUND_BROWSER_MODAL);
  } else if (data.view) {
    view = data.view === "tracks" ? "tracks" : "main";
    renderShell();
  } else if (data.genre !== undefined) {
    genre = (data.genre || undefined) as Genre | undefined;
    write("univers", genre ?? null);
    // Une catégorie absente de cet univers ne filtre plus rien : on la quitte.
    if (category && category !== "favourites" && !shownList().some((one) => inGenre(one, genre) && one.category === category)) category = undefined;
    renderFilters();
    renderList();
  } else if (data.category !== undefined) {
    category = (data.category || undefined) as Category | "favourites" | undefined;
    renderFilters();
    renderList();
  } else if (data.play && entry(data.play)) play(entry(data.play)!);
  else if (data.star) {
    if (favourites.has(data.star)) favourites.delete(data.star);
    else favourites.add(data.star);
    write("favoris", [...favourites]);
    renderList();
  } else if (data.pick && entry(data.pick)) pick(entry(data.pick)!);
});
app.addEventListener("input", (event) => {
  const input = event.target as HTMLInputElement;
  if (input.id !== "query") return;
  query = input.value;
  renderList();
});
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  // Échap vide d'abord la recherche, puis ferme.
  const input = app.querySelector<HTMLInputElement>("#query");
  if (input && input.value) {
    input.value = query = "";
    renderList();
    return;
  }
  stop();
  void OBR.modal.close(SOUND_BROWSER_MODAL);
});

OBR.onReady(async () => {
  const theme = await OBR.theme.getTheme();
  document.documentElement.dataset.theme = theme.mode === "LIGHT" ? "light" : "dark";
  OBR.theme.onChange((next) => (document.documentElement.dataset.theme = next.mode === "LIGHT" ? "light" : "dark"));
  onLanguageChange(renderShell);
  onBoardChange(renderList);
  renderShell();
  if (kind !== "ambience") return;
  const count = (metadata: Record<string, unknown>) => {
    const next = new Map<string, number>();
    for (const ambience of parseSound(metadata[SOUND_KEY]).ambiences) next.set(ambience.set, (next.get(ambience.set) ?? 0) + 1);
    const changed = JSON.stringify([...next]) !== JSON.stringify([...inScene]);
    inScene = next;
    if (changed) renderList();
  };
  OBR.scene.onMetadataChange(count);
  if (await OBR.scene.isReady()) count(await OBR.scene.getMetadata());
});
