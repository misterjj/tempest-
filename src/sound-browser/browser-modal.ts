// Fenêtre « Bibliothèque de sons » d'Owlbear (sons.html) : le MJ y cherche, écoute et choisit un
// fond sonore, le son d'un objet, ou les bruitages de sa table. Elle ne touche pas à la scène : elle
// dit son choix au panneau (SOUND_PICK_CHANNEL), qui l'ajoute comme s'il venait de sa liste. Les
// bruitages, eux, vont droit sur la table, dans ce navigateur (board.ts).

import OBR from "@owlbear-rodeo/sdk";
import { PLUGIN_ID } from "../state";

export const SOUND_BROWSER_MODAL = `${PLUGIN_ID}/bibliotheque-sons`;
export const SOUND_PICK_CHANNEL = `${PLUGIN_ID}/son-choisi`;

/** Pour quoi la fenêtre est ouverte : ajouter un fond sonore ou des bruitages, ou changer le son d'un objet. */
export type BrowserTarget = { for: "ambience" } | { for: "effect" } | { for: "source"; source: string; current: string };
export type SoundPick = { for: "ambience"; set: string } | { for: "source"; source: string; sound: string };

export function browserUrl(target: BrowserTarget) {
  const query = new URLSearchParams(target.for === "source" ? { for: "source", source: target.source, current: target.current } : { for: target.for });
  return `/sons.html?${query}`;
}

export function openSoundBrowser(target: BrowserTarget) {
  return OBR.modal
    .open({ id: SOUND_BROWSER_MODAL, url: browserUrl(target), width: 760, height: 620 })
    .catch((error) => console.error("[Tempest!] bibliothèque de sons", error));
}

export const sendPick = (pick: SoundPick) => OBR.broadcast.sendMessage(SOUND_PICK_CHANNEL, pick, { destination: "LOCAL" });
