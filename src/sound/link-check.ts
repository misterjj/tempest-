// Vérifie un lien direct avant de l'ajouter (dans le navigateur du MJ) : une adresse https, un site
// qui autorise la lecture depuis Owlbear (CORS), et un fichier, pas une page.

import { cleanLink } from "./sets";

export type LinkCheck = { result: "ok"; url: string } | { result: "invalid" | "blocked" | "notAudio" } | { result: "missing"; status: number };

/** Types qui ne sont pas un fichier audio : une page, du texte, une image. */
const NOT_AUDIO = /^(text\/|application\/(json|xml|xhtml)|image\/)/i;

export async function checkLink(raw: string): Promise<LinkCheck> {
  const url = cleanLink(raw);
  if (!url) return { result: "invalid" };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    // Les en-têtes suffisent : on arrête aussitôt le téléchargement.
    const response = await fetch(url, { mode: "cors", signal: controller.signal });
    controller.abort();
    if (!response.ok) return { result: "missing", status: response.status };
    const type = response.headers.get("content-type") ?? "";
    return NOT_AUDIO.test(type) ? { result: "notAudio" } : { result: "ok", url };
  } catch {
    // Refus CORS ou site injoignable : le navigateur ne dit pas lequel.
    return { result: "blocked" };
  } finally {
    clearTimeout(timer);
  }
}
