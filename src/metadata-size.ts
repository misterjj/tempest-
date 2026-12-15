// Dev seulement : `tempestMetadataSize()` montre dans la console ce que pèsent les métadonnées de la
// scène et de la salle, clé par clé, en octets de JSON compact (Owlbear limite chacune à 16 Ko).
// `tempestCompact()` réécrit l'état, les zones et les fluides de la scène sous leur forme compacte.

import OBR from "@owlbear-rodeo/sdk";
import { FLUIDS_KEY } from "./fluids";
import { writeScene } from "./scene-state";
import { PLUGIN_ID, STATE_KEY } from "./state";
import { ZONES_KEY } from "./zones";

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

async function metadataSize() {
  const [scene, room] = await Promise.all([OBR.scene.getMetadata(), OBR.room.getMetadata()]);
  for (const [where, metadata] of [["scène", scene], ["salle", room]] as const) {
    const rows = Object.fromEntries(
      Object.entries(metadata)
        .map(([key, value]) => [key, bytes(value)] as const)
        .sort((a, b) => b[1] - a[1])
        .map(([key, size]) => [key, { octets: size, tempest: key.startsWith(PLUGIN_ID) ? "oui" : "" }]),
    );
    const total = bytes(metadata);
    const ours = Object.entries(metadata).reduce((sum, [key, value]) => sum + (key.startsWith(PLUGIN_ID) ? bytes(value) : 0), 0);
    console.log(`[Tempest!] ${where} : ${total} octets sur 16384 (${Math.round((total / 16384) * 100)} %), dont Tempest! ${ours}`);
    console.table(rows);
  }
}

/** Réécrit telles quelles les clés de Tempest! présentes : elles repartent sous leur forme compacte. */
async function rewriteCompact() {
  const metadata = await OBR.scene.getMetadata();
  const keys = [STATE_KEY, ZONES_KEY, FLUIDS_KEY].filter((key) => metadata[key] !== undefined);
  await writeScene(Object.fromEntries(keys.map((key) => [key, metadata[key]])), metadata);
  await metadataSize();
}

export function exposeMetadataSize() {
  Object.assign(globalThis, { tempestMetadataSize: metadataSize, tempestCompact: rewriteCompact });
}
