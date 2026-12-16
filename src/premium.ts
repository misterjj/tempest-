// Abonnement de la salle : la licence que le MJ a écrite dans la salle, vérifiée chez chaque client.
// Gratuit : le son de toute la scène et un son posé par scène. Abonné : le son dans l'espace (tous
// les sons posés, l'écoute depuis un pion, les murs). Chaque page de l'extension suit la licence.

import OBR from "@owlbear-rodeo/sdk";
import { checkLicence, importPublicKey, type LicencePayload } from "./licence";
import { LICENCE_KEYS } from "./licence-keys";
import { PLUGIN_ID } from "./state";

export const LICENCE_KEY = `${PLUGIN_ID}/licence`;

let licence: LicencePayload | null = null;
let raw: unknown;
const listeners = new Set<() => void>();
let keys: Promise<CryptoKey[]> | undefined;

export const isPremium = () => licence !== null;
/** Fin de la licence, en secondes Unix, ou null. */
export const premiumUntil = () => licence?.exp ?? null;
export const premiumOrigin = () => licence?.from ?? null;

export function onPremiumChange(callback: () => void) {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

async function check(value: unknown) {
  raw = value;
  keys ??= Promise.all(LICENCE_KEYS.map(importPublicKey));
  const next = await checkLicence(value, OBR.room.id, await keys);
  // Une autre licence est arrivée pendant la vérification.
  if (value !== raw) return;
  if (JSON.stringify(next) === JSON.stringify(licence)) return;
  licence = next;
  listeners.forEach((callback) => callback());
}

/** Suit la licence de la salle ; une licence qui expire se referme seule. */
export async function startPremium() {
  OBR.room.onMetadataChange((metadata) => void check(metadata[LICENCE_KEY]));
  setInterval(() => void check(raw), 60_000);
  await check((await OBR.room.getMetadata())[LICENCE_KEY]);
}

/** Écrit (ou retire, avec null) la licence de la salle. MJ seulement. */
export const writeLicence = (text: string | null) => OBR.room.setMetadata({ [LICENCE_KEY]: text ?? undefined });
