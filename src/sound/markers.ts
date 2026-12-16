// Repères des sons posés, chez le MJ seulement (objets locaux) : un haut-parleur sur chaque objet
// qui porte un son, et le cercle de sa portée quand l'objet est sélectionné, ou pour tous tant que
// l'onglet Sons est ouvert. Les repères suivent leur objet : ils y sont attachés.

import OBR, { buildBillboard, buildShape, type Item } from "@owlbear-rodeo/sdk";
import { SOUNDS_TAB_CHANNEL, type SoundsTabMessage } from "../channels";
import { PLUGIN_ID } from "../state";
import { centersOf } from "./centers";
import { SOUND_KEY, parseSound, unlockedSources, type SoundState } from "./state";
import { isPremium, onPremiumChange } from "../premium";

const PREFIX = `${PLUGIN_ID}/repere-son/`;
/** Taille du haut-parleur : une demi-case, quel que soit le zoom (billboard). */
const BADGE_CELLS = 0.5;

type Point = { x: number; y: number };
let sound: SoundState = parseSound(undefined);
let itemIds = new Set<string>();
let centers = new Map<string, Point>();
let selection: string[] = [];
let tabOpen = false;
let unit = 150;
/** Repères posés : identifiant → description, pour ne refaire que ceux qui changent. */
const placed = new Map<string, string>();

interface Wanted {
  id: string;
  spec: string;
  build: () => Item;
}

function wanted(): Wanted[] {
  const origin = location.origin;
  const out: Wanted[] = [];
  const unlocked = new Set(unlockedSources(sound, isPremium()).map((source) => source.id));
  for (const source of sound.sources) {
    const center = centers.get(source.item);
    if (!itemIds.has(source.item) || !center) continue;
    // Barré aussi quand il est muet faute d'abonnement.
    const off = !source.enabled || !sound.on || !unlocked.has(source.id);
    const size = 64;
    const badge = { kind: "badge", item: source.item, x: Math.round(center.x), y: Math.round(center.y), off, unit };
    out.push({
      id: `${PREFIX}${source.id}/badge`,
      spec: JSON.stringify(badge),
      build: () =>
        buildBillboard({ url: `${origin}/${off ? "son-badge-off" : "son-badge"}.svg`, width: size, height: size, mime: "image/svg+xml" }, { dpi: size / BADGE_CELLS, offset: { x: size / 2, y: size / 2 } })
          .id(`${PREFIX}${source.id}/badge`)
          .position(center)
          .attachedTo(source.item)
          .disableAttachmentBehavior(["SCALE", "ROTATION", "VISIBLE", "LOCKED", "COPY"])
          .layer("CONTROL")
          .locked(true)
          .disableHit(true)
          .build(),
    });
    if (!tabOpen && !selection.includes(source.item)) continue;
    const radius = source.radius * unit;
    const ring = { kind: "ring", item: source.item, x: Math.round(center.x), y: Math.round(center.y), radius, off };
    out.push({
      id: `${PREFIX}${source.id}/portee`,
      spec: JSON.stringify(ring),
      build: () =>
        buildShape()
          .id(`${PREFIX}${source.id}/portee`)
          .shapeType("CIRCLE")
          .width(radius * 2)
          .height(radius * 2)
          .position(center)
          .attachedTo(source.item)
          .disableAttachmentBehavior(["SCALE", "ROTATION", "VISIBLE", "LOCKED", "COPY"])
          .fillColor("#5b9bd5")
          .fillOpacity(off ? 0.02 : 0.07)
          .strokeColor(off ? "#9aa3ad" : "#8fc1ff")
          .strokeOpacity(0.9)
          .strokeWidth(Math.max(2, unit * 0.03))
          .strokeDash([unit * 0.15, unit * 0.1])
          .layer("CONTROL")
          .locked(true)
          .disableHit(true)
          .build(),
    });
  }
  return out;
}

let syncing = Promise.resolve();

function sync() {
  syncing = syncing
    .then(async () => {
      const list = wanted();
      const ids = new Set(list.map((entry) => entry.id));
      const stale = [...placed.entries()].filter(([id, spec]) => !ids.has(id) || list.find((entry) => entry.id === id)!.spec !== spec).map(([id]) => id);
      if (stale.length) await OBR.scene.local.deleteItems(stale);
      stale.forEach((id) => placed.delete(id));
      const fresh = list.filter((entry) => !placed.has(entry.id));
      if (fresh.length) await OBR.scene.local.addItems(fresh.map((entry) => entry.build()));
      fresh.forEach((entry) => placed.set(entry.id, entry.spec));
    })
    .catch((error) => console.error("[Tempest!] repères des sons", error));
}

async function refresh() {
  centers = await centersOf(sound.sources.filter((source) => itemIds.has(source.item)).map((source) => source.item));
  sync();
}

/** Lance les repères (MJ seulement). */
export async function startSoundMarkers() {
  const load = async () => {
    placed.clear();
    if (!(await OBR.scene.isReady())) return;
    // Repères laissés par une page rechargée : on repart de zéro.
    await OBR.scene.local.deleteItems((await OBR.scene.local.getItems((item) => item.id.startsWith(PREFIX))).map((item) => item.id));
    sound = parseSound((await OBR.scene.getMetadata())[SOUND_KEY]);
    itemIds = new Set((await OBR.scene.items.getItems()).map((item) => item.id));
    unit = await OBR.scene.grid.getDpi();
    await refresh();
  };
  OBR.scene.onReadyChange(() => load().catch(console.error));
  OBR.scene.onMetadataChange((metadata) => {
    const next = parseSound(metadata[SOUND_KEY]);
    if (JSON.stringify(next) === JSON.stringify(sound)) return;
    sound = next;
    refresh().catch(console.error);
  });
  // Un porteur déplacé : ses repères le suivent seuls ; on ne relit les centres qu'une fois lâché.
  let settle: ReturnType<typeof setTimeout> | undefined;
  OBR.scene.items.onChange((items) => {
    itemIds = new Set(items.map((item) => item.id));
    clearTimeout(settle);
    settle = setTimeout(() => refresh().catch(console.error), 300);
  });
  OBR.scene.grid.onChange(async () => {
    unit = await OBR.scene.grid.getDpi();
    sync();
  });
  selection = (await OBR.player.getSelection()) ?? [];
  OBR.player.onChange((player) => {
    const next = player.selection ?? [];
    if (next.join() === selection.join()) return;
    selection = next;
    sync();
  });
  onPremiumChange(sync);
  OBR.broadcast.onMessage(SOUNDS_TAB_CHANNEL, ({ data }) => {
    tabOpen = (data as SoundsTabMessage).open;
    sync();
  });
  await load();
}
