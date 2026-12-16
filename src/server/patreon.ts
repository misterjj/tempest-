// Serveur de licences (fonctions Cloudflare Pages, dossier functions/patreon) : le MJ se connecte à
// Patreon, on vérifie qu'il soutient Tempest!, et on lui signe une licence pour sa salle.
// Sans base de données : l'aller-retour vers Patreon porte un « état » signé, et le jeton de
// renouvellement que garde le MJ est chiffré (seul ce serveur peut le relire).
// Fichier sans Cloudflare : `fetch` et le stockage des tickets sont passés en paramètres (tests).

import { importPrivateKey, signLicence } from "../licence";

export interface Env {
  /** Les valeurs Patreon qui ne sont pas secrètes ont leur valeur par défaut (PUBLIC) ; les variables du projet passent devant. */
  PATREON_CLIENT_ID?: string;
  PATREON_CLIENT_SECRET: string;
  /** Campagne Patreon de Tempest! */
  PATREON_CAMPAIGN_ID?: string;
  /** Paliers qui débloquent, séparés par des virgules ; vide : tout soutien payant actif */
  PATREON_TIER_IDS?: string;
  /** Compte Patreon du créateur : toujours débloqué (il ne soutient pas sa propre campagne) */
  PATREON_CREATOR_ID?: string;
  /** Clé privée JWK (JSON) qui signe les licences */
  LICENCE_PRIVATE_KEY: string;
  /** Secret du serveur : signe l'état des allers-retours, chiffre les jetons de renouvellement */
  TEMPEST_SECRET: string;
  /** Tickets : la licence attend là que le panneau vienne la chercher */
  TICKETS: TicketStore;
}

export interface TicketStore {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

type Fetch = typeof fetch;

/**
 * Client « Tempest! » du Patreon misterjj_obr, et paliers qui débloquent : tous les payants
 * (Supporter, Supporter+, Champion ; pas Free). Rien de secret ici.
 */
const PUBLIC = {
  PATREON_CLIENT_ID: "DSND8XkLIejIF5Rxwd3QbmcYxb4R5n61aqTZKf2cb5Q7GSf8PvqufA4GxFeBgkeN",
  PATREON_CAMPAIGN_ID: "17091340",
  PATREON_TIER_IDS: "30007059,30007062,30007063",
  PATREON_CREATOR_ID: "6399180",
};

/** Variables du projet, complétées par les valeurs publiques. */
const settings = (env: Env) => ({
  clientId: env.PATREON_CLIENT_ID || PUBLIC.PATREON_CLIENT_ID,
  campaign: env.PATREON_CAMPAIGN_ID || PUBLIC.PATREON_CAMPAIGN_ID,
  tiers: (env.PATREON_TIER_IDS ?? PUBLIC.PATREON_TIER_IDS).split(",").map((id) => id.trim()).filter(Boolean),
  creator: env.PATREON_CREATOR_ID ?? PUBLIC.PATREON_CREATOR_ID,
});

/** Une licence vaut 7 jours ; le MJ la renouvelle seul avant la fin (premium-unlock.ts). */
export const LICENCE_DAYS = 7;
const STATE_SECONDS = 15 * 60;
const TICKET_SECONDS = 5 * 60;
const PATREON = "https://www.patreon.com";

// --- Petits outils -----------------------------------------------------------------------------

const encoder = new TextEncoder();

function toBase64Url(bytes: Uint8Array) {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string) {
  const plain = atob(text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4));
  return Uint8Array.from(plain, (char) => char.charCodeAt(0));
}

// Le secret est nettoyé de ses blancs : collé à la main ou lu d'un fichier, il donne la même clé.
const hmacKey = (secret: string) => crypto.subtle.importKey("raw", encoder.encode(`etat:${secret.trim()}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

async function aesKey(secret: string) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(`renouvellement:${secret.trim()}`));
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

/** Identifiants fournis par le navigateur : courts et sans caractères spéciaux. */
const safeId = (value: string | null, max = 80) => (value && value.length <= max && /^[\w-]+$/.test(value) ? value : null);

// --- État de l'aller-retour vers Patreon --------------------------------------------------------

interface Trip {
  room: string;
  ticket: string;
  /** Heure de départ, en secondes */
  t: number;
}

export async function makeState(trip: Trip, secret: string) {
  const body = toBase64Url(encoder.encode(JSON.stringify(trip)));
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret), encoder.encode(body)));
  return `${body}.${toBase64Url(signature)}`;
}

export async function readState(state: string | null, secret: string, now = Date.now() / 1000): Promise<Trip | null> {
  const [body, signature] = (state ?? "").split(".");
  if (!body || !signature) return null;
  try {
    if (!(await crypto.subtle.verify("HMAC", await hmacKey(secret), fromBase64Url(signature), encoder.encode(body)))) return null;
    const trip = JSON.parse(new TextDecoder().decode(fromBase64Url(body))) as Trip;
    return now - trip.t < STATE_SECONDS ? trip : null;
  } catch {
    return null;
  }
}

// --- Jeton de renouvellement (gardé par le MJ, illisible pour lui) --------------------------------

interface Renewal {
  /** Jeton de rafraîchissement Patreon */
  refresh: string;
  user: string;
}

export async function sealRenewal(renewal: Renewal, secret: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(secret), encoder.encode(JSON.stringify(renewal))));
  const out = new Uint8Array(iv.length + sealed.length);
  out.set(iv);
  out.set(sealed, iv.length);
  return toBase64Url(out);
}

export async function openRenewal(token: unknown, secret: string): Promise<Renewal | null> {
  if (typeof token !== "string" || token.length > 4000) return null;
  try {
    const bytes = fromBase64Url(token);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12) }, await aesKey(secret), bytes.slice(12));
    return JSON.parse(new TextDecoder().decode(plain)) as Renewal;
  } catch {
    return null;
  }
}

// --- Patreon -------------------------------------------------------------------------------------

interface Tokens {
  access_token: string;
  refresh_token: string;
}

async function tokens(fetcher: Fetch, env: Env, fields: Record<string, string>): Promise<Tokens | null> {
  const response = await fetcher(`${PATREON}/api/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ ...fields, client_id: settings(env).clientId, client_secret: env.PATREON_CLIENT_SECRET.trim() }),
  });
  if (!response.ok) return null;
  const data = (await response.json()) as Partial<Tokens>;
  return data.access_token && data.refresh_token ? (data as Tokens) : null;
}

const IDENTITY = `${PATREON}/api/oauth2/v2/identity?${new URLSearchParams({
  include: "memberships.campaign,memberships.currently_entitled_tiers",
  "fields[member]": "patron_status,currently_entitled_amount_cents",
})}`;

interface JsonApiRef {
  id: string;
  type: string;
}
interface Identity {
  data?: { id?: string };
  included?: { id: string; type: string; attributes?: Record<string, unknown>; relationships?: Record<string, { data?: JsonApiRef | JsonApiRef[] | null }> }[];
}

/** Ce compte débloque-t-il ? Soutien actif de la campagne, au bon palier ; ou le créateur lui-même. */
export function entitled(identity: Identity, env: Env): { user: string; ok: boolean } {
  const user = identity.data?.id ?? "";
  const { campaign: campaignId, tiers, creator } = settings(env);
  if (user && creator && user === creator) return { user, ok: true };
  const ok = (identity.included ?? []).some((entry) => {
    if (entry.type !== "member") return false;
    const campaign = entry.relationships?.campaign?.data;
    if (!campaign || Array.isArray(campaign) || campaign.id !== campaignId) return false;
    if (entry.attributes?.patron_status !== "active_patron") return false;
    if (!tiers.length) return Number(entry.attributes?.currently_entitled_amount_cents ?? 0) > 0;
    const held = entry.relationships?.currently_entitled_tiers?.data;
    return Array.isArray(held) && held.some((tier) => tiers.includes(tier.id));
  });
  return { user, ok };
}

async function identityOf(fetcher: Fetch, access: string): Promise<Identity | null> {
  const response = await fetcher(IDENTITY, { headers: { Authorization: `Bearer ${access}` } });
  return response.ok ? ((await response.json()) as Identity) : null;
}

async function licenceFor(env: Env, room: string, now = Date.now() / 1000) {
  const key = await importPrivateKey(JSON.parse(env.LICENCE_PRIVATE_KEY) as JsonWebKey);
  return signLicence({ v: 1, room, exp: Math.round(now + LICENCE_DAYS * 86400), from: "patreon" }, key);
}

/** Résultat déposé pour le panneau : la licence et le jeton de renouvellement, ou la raison du refus. */
export type Outcome = { licence: string; renewal: string } | { error: "pas-abonne" | "patreon" };

// --- Points d'entrée ------------------------------------------------------------------------------

/** Secrets absents du projet (leur nom seulement) : la fonction le dit au lieu de planter. */
function missing(env: Env) {
  const names = (["PATREON_CLIENT_SECRET", "LICENCE_PRIVATE_KEY", "TEMPEST_SECRET"] as const).filter((name) => !env[name]);
  if (names.length) console.error(`[Tempest!] secrets manquants : ${names.join(", ")}`);
  return names.length > 0;
}

const redirectUri = (request: Request) => `${new URL(request.url).origin}/patreon/retour`;

/** GET /patreon/connexion?salle=…&ticket=… : part vers Patreon. */
export async function connect(request: Request, env: Env) {
  const query = new URL(request.url).searchParams;
  const room = safeId(query.get("salle"), 120), ticket = safeId(query.get("ticket"));
  if (!room || !ticket) return new Response("Bad request", { status: 400 });
  if (missing(env)) return page(false, "patreon");
  const state = await makeState({ room, ticket, t: Math.round(Date.now() / 1000) }, env.TEMPEST_SECRET);
  const target = new URL(`${PATREON}/oauth2/authorize`);
  target.search = new URLSearchParams({ response_type: "code", client_id: settings(env).clientId, redirect_uri: redirectUri(request), scope: "identity identity.memberships", state }).toString();
  return Response.redirect(target.toString(), 302);
}

/** GET /patreon/retour?code=…&state=… : Patreon revient ; on vérifie et on dépose le résultat. */
export async function callback(request: Request, env: Env, fetcher: Fetch = fetch) {
  const query = new URL(request.url).searchParams;
  const trip = await readState(query.get("state"), env.TEMPEST_SECRET);
  const french = (request.headers.get("Accept-Language") ?? "").toLowerCase().startsWith("fr");
  if (missing(env)) return page(french, "patreon");
  if (!trip) return page(french, "expired");
  const code = query.get("code");
  const got = code ? await tokens(fetcher, env, { grant_type: "authorization_code", code, redirect_uri: redirectUri(request) }) : null;
  const identity = got ? await identityOf(fetcher, got.access_token) : null;
  let outcome: Outcome;
  if (!got || !identity) outcome = { error: "patreon" };
  else {
    const { user, ok } = entitled(identity, env);
    outcome = ok ? { licence: await licenceFor(env, trip.room), renewal: await sealRenewal({ refresh: got.refresh_token, user }, env.TEMPEST_SECRET) } : { error: "pas-abonne" };
  }
  await env.TICKETS.put(`ticket:${trip.ticket}`, JSON.stringify(outcome), { expirationTtl: TICKET_SECONDS });
  return page(french, "licence" in outcome ? "ok" : outcome.error);
}

/** GET /patreon/ticket/<id> : le panneau vient chercher son résultat (une seule fois). */
export async function pickUp(id: string | undefined, env: Env) {
  const ticket = safeId(id ?? null);
  if (!ticket) return json({ error: "ticket" }, 400);
  const stored = await env.TICKETS.get(`ticket:${ticket}`);
  if (!stored) return json({ pending: true });
  await env.TICKETS.delete(`ticket:${ticket}`);
  return json(JSON.parse(stored));
}

/** POST /patreon/renouveler {salle, renouvellement} : nouvelle licence, sans repasser par Patreon. */
export async function renew(request: Request, env: Env, fetcher: Fetch = fetch) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (missing(env)) return json({ error: "patreon" }, 503);
  const body = (await request.json().catch(() => ({}))) as { salle?: unknown; renouvellement?: unknown };
  const room = safeId(typeof body.salle === "string" ? body.salle : null, 120);
  const renewal = await openRenewal(body.renouvellement, env.TEMPEST_SECRET);
  if (!room || !renewal) return json({ error: "renouvellement" }, 400);
  const got = await tokens(fetcher, env, { grant_type: "refresh_token", refresh_token: renewal.refresh });
  // Jeton refusé par Patreon (accès retiré, trop ancien) : il faut se reconnecter.
  if (!got) return json({ error: "reconnexion" }, 401);
  const identity = await identityOf(fetcher, got.access_token);
  if (!identity) return json({ error: "patreon" }, 502);
  const { user, ok } = entitled(identity, env);
  // Patreon fait tourner ses jetons : le nouveau remplace l'ancien.
  const sealed = await sealRenewal({ refresh: got.refresh_token, user }, env.TEMPEST_SECRET);
  if (!ok) return json({ error: "pas-abonne", renewal: sealed }, 403);
  return json({ licence: await licenceFor(env, room), renewal: sealed });
}

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type" };

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS } });

/** Page affichée dans la fenêtre Patreon, à la fin. */
function page(french: boolean, result: "ok" | "pas-abonne" | "patreon" | "expired") {
  const text = {
    ok: french ? ["C'est débloqué !", "Tu peux fermer cette fenêtre et revenir dans Owlbear."] : ["Unlocked!", "You can close this window and go back to Owlbear."],
    "pas-abonne": french
      ? ["Pas encore abonné", "Ton compte Patreon ne soutient pas Tempest! au palier qui débloque le son dans l'espace."]
      : ["Not a member yet", "Your Patreon account doesn't support Tempest! at the tier that unlocks spatial sound."],
    patreon: french ? ["Patreon n'a pas répondu", "Réessaie dans un moment depuis les Réglages de Tempest!."] : ["Patreon didn't answer", "Try again in a moment from Tempest!'s Settings."],
    expired: french ? ["Lien expiré", "Recommence depuis les Réglages de Tempest!."] : ["Link expired", "Start again from Tempest!'s Settings."],
  }[result];
  const html = `<!doctype html><html lang="${french ? "fr" : "en"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Tempest!</title>
<style>body{font:16px system-ui,sans-serif;background:#1e2129;color:#e8eaf0;display:grid;place-items:center;min-height:90vh;margin:0;text-align:center}main{max-width:26em;padding:1em}h1{font-size:1.4em}a{color:#8fc1ff}</style></head>
<body><main><h1>${text[0]}</h1><p>${text[1]}</p>${result === "pas-abonne" ? `<p><a href="${PATREON}/misterjj_obr">patreon.com/misterjj_obr</a></p>` : ""}</main>
${result === "ok" ? "<script>setTimeout(() => window.close(), 2500)</script>" : ""}</body></html>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}
