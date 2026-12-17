// Canaux de messages entre les pages de l'extension. Fichier sans effet de bord : l'importer ne
// lance rien (importer background.ts depuis une autre page y relancerait toute la page de fond).

import OBR from "@owlbear-rodeo/sdk";
import { PLUGIN_ID } from "./state";

export const PANEL_CHANNEL = `${PLUGIN_ID}/panel`;
/** Message au panneau : ouvrir l'onglet Météo sur cette zone, ou la carte de cette lumière. */
export type PanelMessage = { type: "zone"; zoneId: string } | { type: "lamp"; lampId: string } | { type: "sound"; sourceId: string };

/** Ouvre le panneau et lui envoie ce message. */
export async function showInPanel(message: PanelMessage) {
  const wasOpen = await OBR.action.isOpen();
  if (!wasOpen) await OBR.action.open();
  const send = () => OBR.broadcast.sendMessage(PANEL_CHANNEL, message, { destination: "LOCAL" }).catch(console.error);
  // Le panneau vient de s'ouvrir : on lui laisse le temps d'écouter.
  if (wasOpen) send();
  else setTimeout(send, 400);
}

/** Porteur de lumière que le MJ vient de sélectionner : les joueurs y accrochent leur après-rendu. */
export const CARRIER_FOCUS_CHANNEL = `${PLUGIN_ID}/porteur-choisi`;
export type CarrierFocusMessage = { item: string };

/** Effets ponctuels, envoyés par le MJ à tous les joueurs (lui compris). */
export const BURST_CHANNEL = `${PLUGIN_ID}/effet-ponctuel`;
export const BURST_KINDS = ["lightning", "gust", "quake"] as const;
export type BurstKind = (typeof BURST_KINDS)[number];
export type BurstMessage = { kind: BurstKind };

/**
 * Son : le MJ demande où en est le son chez chacun, et lance un coup de tonnerre. Chaque page de fond
 * répond avec l'état de son lecteur (le navigateur peut bloquer le son tant qu'on n'a pas cliqué).
 */
export const SOUND_CHANNEL = `${PLUGIN_ID}/son`;
export type SoundStatus = "playing" | "silent" | "blocked" | "loading";
export type SoundMessage =
  | { type: "ask" }
  | { type: "strike"; ambience: string }
  /** Bruitage lancé par le MJ (effects.ts) */
  | { type: "effect"; effect: string }
  | { type: "status"; player: string; name: string; role: string; status: SoundStatus };

/** Onglet Sons du panneau ouvert ou fermé : le MJ voit alors la portée de tous les sons posés. */
export const SOUNDS_TAB_CHANNEL = `${PLUGIN_ID}/onglet-sons`;
export type SoundsTabMessage = { open: boolean };
