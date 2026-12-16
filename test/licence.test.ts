import { describe, expect, it } from "vitest";
import { checkLicence, signLicence, type LicencePayload } from "../src/licence";
import { parseSound, unlockedSources } from "../src/sound/state";

const pair = () => crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]) as Promise<CryptoKeyPair>;
const NOW = 1_800_000_000;
const payload = (change: Partial<LicencePayload> = {}): LicencePayload => ({ v: 1, room: "salle-1", exp: NOW + 3600, from: "essai", ...change });

describe("licence", () => {
  it("vaut pour sa salle, jusqu'à sa date", async () => {
    const keys = await pair();
    const licence = await signLicence(payload(), keys.privateKey);
    expect(await checkLicence(licence, "salle-1", [keys.publicKey], NOW)).toEqual(payload());
    expect(await checkLicence(licence, "salle-2", [keys.publicKey], NOW)).toBeNull();
    expect(await checkLicence(licence, "salle-1", [keys.publicKey], NOW + 3600)).toBeNull();
  });

  it("refuse une licence modifiée, ou signée par une autre clé", async () => {
    const [ours, theirs] = await Promise.all([pair(), pair()]);
    const licence = await signLicence(payload(), ours.privateKey);
    const [, signature] = licence.split(".");
    const forged = `${btoa(JSON.stringify(payload({ exp: NOW + 10 ** 9 }))).replace(/=+$/, "")}.${signature}`;
    expect(await checkLicence(forged, "salle-1", [ours.publicKey], NOW)).toBeNull();
    expect(await checkLicence(await signLicence(payload(), theirs.privateKey), "salle-1", [ours.publicKey], NOW)).toBeNull();
    expect(await checkLicence(licence, "salle-1", [theirs.publicKey, ours.publicKey], NOW)).not.toBeNull();
  });

  it("refuse sans bruit ce qui n'est pas une licence", async () => {
    const keys = await pair();
    for (const value of [undefined, 42, "", "abc", "a.b.c", "%%%.###"]) expect(await checkLicence(value, "salle-1", [keys.publicKey], NOW)).toBeNull();
  });
});

describe("sons posés sans abonnement", () => {
  it("garde seulement le premier posé", () => {
    const state = parseSound({ sources: [{ id: "a", item: "1", sound: "feu" }, { id: "b", item: "2", sound: "ruisseau" }] });
    expect(unlockedSources(state, false).map((source) => source.id)).toEqual(["a"]);
    expect(unlockedSources(state, true).map((source) => source.id)).toEqual(["a", "b"]);
  });
});
