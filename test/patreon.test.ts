import { beforeAll, describe, expect, it } from "vitest";
import { checkLicence } from "../src/licence";
import { callback, connect, entitled, makeState, openRenewal, pickUp, readState, renew, sealRenewal, type Env, type TicketStore } from "../src/server/patreon";

const SITE = "https://tempest.example";
let env: Env;
let publicKey: CryptoKey;

function memoryStore(): TicketStore {
  const map = new Map<string, string>();
  return { get: async (key) => map.get(key) ?? null, put: async (key, value) => void map.set(key, value), delete: async (key) => void map.delete(key) };
}

beforeAll(async () => {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  publicKey = pair.publicKey;
  env = {
    PATREON_CLIENT_ID: "client",
    PATREON_CLIENT_SECRET: "secret",
    PATREON_CAMPAIGN_ID: "camp-1",
    PATREON_TIER_IDS: "tier-son",
    PATREON_CREATOR_ID: "createur",
    LICENCE_PRIVATE_KEY: JSON.stringify(await crypto.subtle.exportKey("jwk", pair.privateKey)),
    TEMPEST_SECRET: "un-secret-de-test",
    TICKETS: memoryStore(),
  };
});

/** Identité Patreon d'un membre de la campagne, à tel statut et tels paliers. */
const member = (user: string, status: string, tiers: string[], campaign = "camp-1") => ({
  data: { id: user },
  included: [
    { type: "member", id: "m", attributes: { patron_status: status, currently_entitled_amount_cents: tiers.length ? 300 : 0 }, relationships: { campaign: { data: { id: campaign, type: "campaign" } }, currently_entitled_tiers: { data: tiers.map((id) => ({ id, type: "tier" })) } } },
  ],
});

/** Faux Patreon : jetons tournants, et l'identité donnée. */
function fakePatreon(identity: unknown, tokenOk = true) {
  let n = 0;
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith("/api/oauth2/token")) return tokenOk ? Response.json({ access_token: `acces-${++n}`, refresh_token: `rafraichir-${n}` }) : new Response("no", { status: 401 });
    if (url.includes("/api/oauth2/v2/identity")) return Response.json(identity);
    return new Response("?", { status: 404 });
  }) as typeof fetch;
}

describe("droits Patreon", () => {
  it("débloque un soutien actif au bon palier, et le créateur", () => {
    expect(entitled(member("a", "active_patron", ["tier-son"]), env).ok).toBe(true);
    expect(entitled(member("a", "active_patron", ["autre"]), env).ok).toBe(false);
    expect(entitled(member("a", "former_patron", ["tier-son"]), env).ok).toBe(false);
    expect(entitled(member("a", "active_patron", ["tier-son"], "autre-campagne"), env).ok).toBe(false);
    expect(entitled({ data: { id: "createur" } }, env).ok).toBe(true);
  });

  it("sans palier précis, accepte tout soutien payant actif", () => {
    const loose = { ...env, PATREON_TIER_IDS: "" };
    expect(entitled(member("a", "active_patron", ["x"]), loose).ok).toBe(true);
    expect(entitled(member("a", "active_patron", []), loose).ok).toBe(false);
  });
});

describe("aller-retour et renouvellement", () => {
  it("refuse un état modifié ou trop vieux", async () => {
    const state = await makeState({ room: "r", ticket: "t", t: 1000 }, env.TEMPEST_SECRET);
    expect(await readState(state, env.TEMPEST_SECRET, 1100)).toEqual({ room: "r", ticket: "t", t: 1000 });
    expect(await readState(state, env.TEMPEST_SECRET, 1000 + 16 * 60)).toBeNull();
    expect(await readState(state, "autre-secret", 1100)).toBeNull();
    expect(await readState(state.replace(/^./, "x"), env.TEMPEST_SECRET, 1100)).toBeNull();
  });

  it("chiffre le jeton de renouvellement : illisible sans le secret", async () => {
    const sealed = await sealRenewal({ refresh: "jeton-patreon", user: "a" }, env.TEMPEST_SECRET);
    expect(sealed).not.toContain("jeton-patreon");
    expect(await openRenewal(sealed, env.TEMPEST_SECRET)).toEqual({ refresh: "jeton-patreon", user: "a" });
    expect(await openRenewal(sealed, "autre-secret")).toBeNull();
  });
});

describe("parcours complet", () => {
  it("connexion, retour de Patreon, licence récupérée par le panneau, puis renouvelée", async () => {
    const start = await connect(new Request(`${SITE}/patreon/connexion?salle=salle-9&ticket=abc123`), env);
    expect(start.status).toBe(302);
    const authorize = new URL(start.headers.get("Location")!);
    expect(authorize.origin + authorize.pathname).toBe("https://www.patreon.com/oauth2/authorize");
    expect(authorize.searchParams.get("redirect_uri")).toBe(`${SITE}/patreon/retour`);

    const back = await callback(new Request(`${SITE}/patreon/retour?code=c&state=${authorize.searchParams.get("state")}`), env, fakePatreon(member("a", "active_patron", ["tier-son"])));
    expect(await back.text()).toContain("Unlocked");

    const picked = (await (await pickUp("abc123", env)).json()) as { licence: string; renewal: string };
    expect(await checkLicence(picked.licence, "salle-9", [publicKey])).toMatchObject({ room: "salle-9", from: "patreon" });
    // Une seule fois : le ticket est effacé.
    expect(await (await pickUp("abc123", env)).json()).toEqual({ pending: true });

    const renewRequest = (room: string, renewal: string) => new Request(`${SITE}/patreon/renouveler`, { method: "POST", body: JSON.stringify({ salle: room, renouvellement: renewal }) });
    const renewed = (await (await renew(renewRequest("autre-salle", picked.renewal), env, fakePatreon(member("a", "active_patron", ["tier-son"])))).json()) as { licence: string; renewal: string };
    expect(await checkLicence(renewed.licence, "autre-salle", [publicKey])).not.toBeNull();
    expect(renewed.renewal).not.toBe(picked.renewal);

    const lapsed = await renew(renewRequest("autre-salle", renewed.renewal), env, fakePatreon(member("a", "former_patron", ["tier-son"])));
    expect(lapsed.status).toBe(403);
    const revoked = await renew(renewRequest("autre-salle", renewed.renewal), env, fakePatreon({}, false));
    expect(await revoked.json()).toEqual({ error: "reconnexion" });
  });

  it("ne donne pas de licence à qui ne soutient pas", async () => {
    const start = await connect(new Request(`${SITE}/patreon/connexion?salle=s&ticket=t2`), env);
    const state = new URL(start.headers.get("Location")!).searchParams.get("state");
    await callback(new Request(`${SITE}/patreon/retour?code=c&state=${state}`, { headers: { "Accept-Language": "fr-FR" } }), env, fakePatreon(member("b", "active_patron", [])));
    expect(await (await pickUp("t2", env)).json()).toEqual({ error: "pas-abonne" });
  });

  it("refuse les demandes mal formées", async () => {
    expect((await connect(new Request(`${SITE}/patreon/connexion?salle=s`), env)).status).toBe(400);
    expect((await connect(new Request(`${SITE}/patreon/connexion?salle=<x>&ticket=t`), env)).status).toBe(400);
    expect((await pickUp("../x", env)).status).toBe(400);
    expect((await renew(new Request(`${SITE}/patreon/renouveler`, { method: "POST", body: "{}" }), env)).status).toBe(400);
  });
});

describe("configuration incomplète", () => {
  it("répond sans planter quand un secret manque", async () => {
    const broken = { ...env, PATREON_CLIENT_SECRET: undefined as unknown as string };
    const start = await connect(new Request(`${SITE}/patreon/connexion?salle=s&ticket=t3`), broken);
    expect(start.status).toBe(200);
    expect(await start.text()).toContain("Patreon");
    expect((await renew(new Request(`${SITE}/patreon/renouveler`, { method: "POST", body: "{}" }), broken)).status).toBe(503);
  });
});
