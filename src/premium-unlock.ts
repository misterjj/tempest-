// Déblocage par Patreon, chez le MJ : une fenêtre Patreon s'ouvre, le serveur (src/server/patreon.ts)
// y vérifie le soutien et dépose la licence sous un ticket que le panneau vient chercher. Le jeton
// de renouvellement, chiffré par le serveur, reste dans ce navigateur : la licence se renouvelle
// seule, et se crée seule dans une autre salle, tant que le MJ soutient Tempest!.

import OBR from "@owlbear-rodeo/sdk";
import { isPremium, premiumUntil, writeLicence } from "./premium";

const RENEWAL_KEY = "tempest/renouvellement";
const LAST_TRY_KEY = "tempest/renouvellement-essai";
/** Adresse du serveur de licences : le site de l'extension, sauf en dev (VITE_LICENCE_URL). */
const BASE = import.meta.env.VITE_LICENCE_URL ?? "";
/** On renouvelle quand il reste moins de 3 jours ; au plus une tentative toutes les 6 heures. */
const RENEW_BEFORE = 3 * 86400;
const RETRY_MS = 6 * 3600 * 1000;

function store(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Navigation privée : pas de renouvellement automatique, le MJ se reconnectera.
  }
}

function read(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export type UnlockResult = "ok" | "pas-abonne" | "patreon" | "bloque" | "abandon";

/** Ouvre Patreon, et attend la licence (5 minutes au plus). */
export async function unlockWithPatreon(): Promise<UnlockResult> {
  const ticket = [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const url = `${BASE}/patreon/connexion?${new URLSearchParams({ salle: OBR.room.id, ticket })}`;
  const popup = window.open(url, "tempest-patreon", "popup,width=520,height=760");
  if (!popup) return "bloque";
  const end = Date.now() + 5 * 60 * 1000;
  /** Fenêtre fermée : le résultat peut arriver juste après, on interroge encore 3 fois. */
  let grace = 3;
  while (Date.now() < end && grace > 0) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    if (popup.closed) grace--;
    const response = await fetch(`${BASE}/patreon/ticket/${ticket}`).catch(() => null);
    if (!response?.ok) continue;
    const result = (await response.json()) as Outcome;
    if (!("pending" in result)) return finish(result);
  }
  return "abandon";
}

type Outcome = { pending: true } | { licence?: string; renewal?: string; error?: "pas-abonne" | "patreon" };

async function finish(result: { licence?: string; renewal?: string; error?: "pas-abonne" | "patreon" }): Promise<UnlockResult> {
  if (result.renewal) store(RENEWAL_KEY, result.renewal);
  if (!result.licence) return result.error ?? "patreon";
  await writeLicence(result.licence);
  return "ok";
}

/** Renouvelle la licence de la salle si elle manque ou finit bientôt, et si ce MJ s'est déjà connecté. */
export async function renewIfNeeded() {
  const renewal = read(RENEWAL_KEY);
  if (!renewal) return;
  const until = premiumUntil();
  if (isPremium() && until && until - Date.now() / 1000 > RENEW_BEFORE) return;
  if (Date.now() - Number(read(LAST_TRY_KEY) ?? 0) < RETRY_MS && isPremium()) return;
  store(LAST_TRY_KEY, String(Date.now()));
  const response = await fetch(`${BASE}/patreon/renouveler`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ salle: OBR.room.id, renouvellement: renewal }),
  }).catch(() => null);
  if (!response) return;
  const result = (await response.json().catch(() => ({}))) as { licence?: string; renewal?: string; error?: string };
  // Accès retiré chez Patreon : le jeton ne sert plus, il faudra se reconnecter.
  if (result.error === "reconnexion") store(RENEWAL_KEY, null);
  else if (result.renewal) store(RENEWAL_KEY, result.renewal);
  if (result.licence) await writeLicence(result.licence);
}
