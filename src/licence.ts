// Licence d'abonné : un petit texte signé par le serveur de Tempest! (ECDSA P-256), lié à une salle
// Owlbear et valable jusqu'à une date. Le MJ l'écrit dans la salle ; chaque joueur vérifie la
// signature avec une clé publique intégrée, sans rien demander à personne. Copier la licence d'une
// autre salle ne sert à rien ; une licence expirée ne débloque plus rien.
// Fichier sans Owlbear : il sert aussi au serveur de dev (licence d'essai) et aux tests.

export interface LicencePayload {
  v: 1;
  /** Identifiant de la salle Owlbear (OBR.room.id) */
  room: string;
  /** Fin de validité, en secondes Unix */
  exp: number;
  /** Origine : "essai" (licence de développement) ou "patreon" */
  from: string;
}

const ALGORITHM = { name: "ECDSA", namedCurve: "P-256" } as const;
const SIGNATURE = { name: "ECDSA", hash: "SHA-256" } as const;

function toBase64Url(bytes: Uint8Array) {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string) {
  const plain = atob(text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4));
  return Uint8Array.from(plain, (char) => char.charCodeAt(0));
}

export const importPublicKey = (jwk: JsonWebKey) => crypto.subtle.importKey("jwk", jwk, ALGORITHM, false, ["verify"]);
export const importPrivateKey = (jwk: JsonWebKey) => crypto.subtle.importKey("jwk", jwk, ALGORITHM, false, ["sign"]);

/** Licence signée : « contenu.signature », en base64url. */
export async function signLicence(payload: LicencePayload, key: CryptoKey) {
  const body = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = new Uint8Array(await crypto.subtle.sign(SIGNATURE, key, new TextEncoder().encode(body)));
  return `${body}.${toBase64Url(signature)}`;
}

/**
 * Contenu d'une licence valable pour cette salle à cette heure (secondes Unix), signée par l'une des
 * clés, ou null. Ne lève jamais : un texte abîmé est simplement refusé.
 */
export async function checkLicence(licence: unknown, room: string, keys: CryptoKey[], now = Date.now() / 1000): Promise<LicencePayload | null> {
  if (typeof licence !== "string" || licence.length > 2000) return null;
  const [body, signature, extra] = licence.split(".");
  if (!body || !signature || extra !== undefined) return null;
  try {
    const data = new TextEncoder().encode(body);
    const bytes = fromBase64Url(signature);
    let signed = false;
    for (const key of keys) if (await crypto.subtle.verify(SIGNATURE, key, bytes, data)) signed = true;
    if (!signed) return null;
    const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(body))) as Partial<LicencePayload>;
    if (payload.v !== 1 || payload.room !== room || typeof payload.exp !== "number" || payload.exp <= now) return null;
    return payload as LicencePayload;
  } catch {
    return null;
  }
}
