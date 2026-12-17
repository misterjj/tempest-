// Page de fond : dessine les effets chez chaque client, et ajoute l'outil et le menu du MJ.

import OBR from "@owlbear-rodeo/sdk";
import { t } from "./i18n";
import { focusCarrierForPlayers, moveCarrierPreview, startRenderer } from "./render";
import { readLimits, readSound, updateSound, updateState, updateZones } from "./scene-state";
import { FREE_SOURCES, MAX_SOURCES, SOURCE_ITEM_KEY, newSource } from "./sound/state";
import { isPremium, onPremiumChange, startPremium } from "./premium";
import { renewIfNeeded } from "./premium-unlock";
import { openPremium } from "./premium-modal";
import { showInPanel } from "./channels";
import { LAMP_KEY, LAMP_MARKER_KEY, PLUGIN_ID, STATE_KEY, firstPresetFor, newLamp } from "./state";
import { showNewsOnce } from "./news";
import { setupFluidTool } from "./tool/fluid-tool";
import { setupLampTool } from "./tool/lamp-tool";
import { setupTool } from "./tool/tool";
import { startSound } from "./sound/player";
import { startSoundMarkers } from "./sound/markers";
import { TooManyZonesError, addZone, newZone } from "./zones";

/** Zone rectangulaire de la taille d'une carte : plus simple que de la peindre. */
async function zoneFromMap(itemId: string, name: string) {
  const [bounds, limits] = await Promise.all([OBR.scene.items.getItemBounds([itemId]), readLimits()]);
  let created = "";
  await updateZones((data) => {
    const zone = newZone(name || t("tool.defaultName", { n: data.zones.length + 1 }), data.zones);
    zone.feather = 0;
    zone.shapes.push({ t: "r", x: Math.round(bounds.min.x), y: Math.round(bounds.min.y), w: Math.round(bounds.width), h: Math.round(bounds.height) });
    addZone(data, zone, limits);
    created = zone.id;
  });
  return created;
}

/** Lumières : une torche sur chaque objet choisi, ou les retire. */
function setupLampMenu() {
  OBR.contextMenu.create({
    id: `${PLUGIN_ID}/ajouter-lumiere`,
    icons: [
      {
        icon: "/lumiere.svg",
        label: t("lamp.add"),
        filter: {
          roles: ["GM"],
          every: [
            { key: "layer", value: "MAP", operator: "!=" },
            { key: ["metadata", LAMP_KEY], value: undefined },
            // Une icône de lumière porte déjà la sienne.
            { key: ["metadata", LAMP_MARKER_KEY], value: undefined },
          ],
        },
      },
    ],
    async onClick(context) {
      // Chaque objet est marqué de l'identifiant de sa lumière : une copie collée la retrouve.
      let lampIds = new Map<string, string>();
      const { lamps: limit } = await readLimits();
      await updateState((state) => {
        const room = limit - state.lamps.length;
        const lamps = context.items.slice(0, Math.max(0, room)).map((item) => newLamp(item.id, firstPresetFor(item)));
        lampIds = new Map(lamps.map((lamp) => [lamp.item, lamp.id]));
        state.lamps.push(...lamps);
      });
      if (lampIds.size < context.items.length) OBR.notification.show(t("lamp.full", { limit }), "WARNING");
      if (lampIds.size) await OBR.scene.items.updateItems([...lampIds.keys()], (items) => items.forEach((item) => (item.metadata[LAMP_KEY] = lampIds.get(item.id))));
    },
  });
  OBR.contextMenu.create({
    id: `${PLUGIN_ID}/retirer-lumiere`,
    icons: [
      {
        icon: "/lumiere-off.svg",
        label: t("lamp.remove"),
        filter: { roles: ["GM"], every: [{ key: ["metadata", LAMP_KEY], value: undefined, operator: "!=" }] },
      },
    ],
    async onClick(context) {
      const ids = new Set(context.items.map((item) => item.id));
      await updateState((state) => (state.lamps = state.lamps.filter((lamp) => !ids.has(lamp.item))));
      await OBR.scene.items.updateItems([...ids], (items) => items.forEach((item) => delete item.metadata[LAMP_KEY]));
    },
  });
}

/** Le MJ se servait-il déjà de Tempest! ? Un réglage de ce navigateur, ou la scène ouverte en garde la trace. */
async function usedBefore() {
  try {
    for (let i = 0; i < localStorage.length; i++) if (localStorage.key(i)?.startsWith("tempest/")) return true;
  } catch {
    // Sans stockage, la scène tranche.
  }
  return STATE_KEY in (await OBR.scene.getMetadata());
}

/** Chez le MJ, une fois la scène prête : les nouveautés de la version, s'il ne les a pas vues. */
async function newsForGM() {
  if ((await OBR.player.getRole()) !== "GM") return;
  const go = async () => showNewsOnce(await usedBefore());
  if (await OBR.scene.isReady()) return go();
  const stop = OBR.scene.onReadyChange((ready) => {
    if (!ready) return;
    stop();
    void go().catch((error) => console.error("[Tempest!] nouveautés", error));
  });
}

/** Sons posés sur la carte : un feu de camp sur l'objet choisi, ou le retire. */
function setupSoundMenu() {
  OBR.contextMenu.create({
    id: `${PLUGIN_ID}/ajouter-son`,
    icons: [
      {
        icon: "/son.svg",
        label: t("sound.source.add"),
        filter: { roles: ["GM"], max: 1, every: [{ key: "layer", value: "MAP", operator: "!=" }, { key: ["metadata", SOURCE_ITEM_KEY], value: undefined }] },
      },
    ],
    async onClick(context) {
      const [item] = context.items;
      if (!item) return;
      if (!isPremium() && (await readSound()).sources.length >= FREE_SOURCES) {
        void openPremium("sources");
        return;
      }
      let created: string | undefined;
      await updateSound((data) => {
        if (data.sources.length >= MAX_SOURCES) return;
        const source = newSource(item.id);
        data.sources.push(source);
        created = source.id;
      });
      if (!created) {
        OBR.notification.show(t("sound.source.full", { limit: MAX_SOURCES }), "WARNING");
        return;
      }
      await OBR.scene.items.updateItems([item.id], (items) => items.forEach((one) => (one.metadata[SOURCE_ITEM_KEY] = created)));
      // Sans sélection, le menu se ferme (sinon il se redessine, avec « Retirer le son »).
      await OBR.player.deselect();
      await showInPanel({ type: "sound", sourceId: created });
    },
  });
  OBR.contextMenu.create({
    id: `${PLUGIN_ID}/regler-son`,
    icons: [
      {
        icon: "/son.svg",
        label: t("sound.source.edit"),
        filter: { roles: ["GM"], max: 1, every: [{ key: ["metadata", SOURCE_ITEM_KEY], value: undefined, operator: "!=" }] },
      },
    ],
    async onClick(context) {
      const [item] = context.items;
      const source = (await readSound()).sources.find((candidate) => candidate.item === item?.id);
      if (!source) return;
      await OBR.player.deselect();
      await showInPanel({ type: "sound", sourceId: source.id });
    },
  });
  OBR.contextMenu.create({
    id: `${PLUGIN_ID}/retirer-son`,
    icons: [
      {
        icon: "/son-off.svg",
        label: t("sound.source.remove"),
        filter: { roles: ["GM"], every: [{ key: ["metadata", SOURCE_ITEM_KEY], value: undefined, operator: "!=" }] },
      },
    ],
    async onClick(context) {
      const ids = new Set(context.items.map((item) => item.id));
      await updateSound((data) => (data.sources = data.sources.filter((source) => !ids.has(source.item))));
      await OBR.scene.items.updateItems([...ids], (items) => items.forEach((item) => delete item.metadata[SOURCE_ITEM_KEY]));
    },
  });
}

OBR.onReady(async () => {
  // L'outil se crée pour tous, mais ses icônes ne s'affichent que pour le MJ.
  setupTool();
  setupFluidTool();
  setupLampMenu();
  setupSoundMenu();
  setupLampTool({ onCarrierMove: moveCarrierPreview, onCarrierFocus: focusCarrierForPlayers });
  await startRenderer();
  void newsForGM().catch((error) => console.error("[Tempest!] nouveautés", error));
  await startPremium();
  // Le MJ renouvelle la licence de la salle avant sa fin (et l'obtient dans une nouvelle salle).
  if ((await OBR.player.getRole()) === "GM") {
    const renew = () => renewIfNeeded().catch((error) => console.error("[Tempest!] licence", error));
    renew();
    setInterval(renew, 6 * 3600 * 1000);
    onPremiumChange(() => !isPremium() && renew());
  }
  await startSound();
  if ((await OBR.player.getRole()) === "GM") await startSoundMarkers();
  // Poids des métadonnées dans la console, absent du build publié.
  if (import.meta.env.DEV) void import("./metadata-size").then(({ exposeMetadataSize }) => exposeMetadataSize());
  OBR.contextMenu.create({
    id: `${PLUGIN_ID}/ajouter-meteo`,
    icons: [
      {
        icon: "/icon.svg",
        label: t("menu.addWeather"),
        filter: { roles: ["GM"], max: 1, every: [{ key: "layer", value: "MAP" }] },
      },
    ],
    async onClick(context) {
      const [item] = context.items;
      if (!item) return;
      try {
        const zoneId = await zoneFromMap(item.id, item.name);
        await OBR.player.deselect();
        await showInPanel({ type: "zone", zoneId });
      } catch (error) {
        if (error instanceof TooManyZonesError) OBR.notification.show(t("tool.tooManyZones", { limit: (await readLimits()).zones }), "WARNING");
        else console.error("[Tempest!]", error);
      }
    },
  });
});
