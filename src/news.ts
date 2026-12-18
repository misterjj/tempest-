// « Quoi de neuf » : les nouveautés de la dernière version (voir news-list.ts), montrées une fois
// au MJ dans une fenêtre d'Owlbear (news.html), et rouvrables depuis les Réglages.

import OBR from "@owlbear-rodeo/sdk";
import { latestRelease, shouldShowNews } from "./news-list";
import { PLUGIN_ID } from "./state";

export const NEWS_MODAL = `${PLUGIN_ID}/nouveautes`;
/** Dernière version dont le MJ a vu les nouveautés, dans ce navigateur. */
const SEEN_KEY = "tempest/nouveautes-vues";

function read() {
  try {
    return localStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
}

function write(version: string) {
  try {
    localStorage.setItem(SEEN_KEY, version);
  } catch {
    // Sans stockage, la fenêtre reviendra au prochain chargement.
  }
}

/** Hauteur de la fenêtre : de quoi tout voir sans défiler. */
function newsHeight() {
  const release = latestRelease();
  const premium = release.items.some((item) => item.premium);
  // En-tête et bouton, puis une ligne par nouveauté ; le soutien laisse la place à l'abonnement.
  return 210 + 66 * release.items.length + (release.lead ? 44 : 0) + (premium ? 34 : 66);
}

export function openNews() {
  write(latestRelease().version);
  return OBR.modal.open({ id: NEWS_MODAL, url: "/news.html", width: 520, height: newsHeight() }).catch((error) => console.error("[Tempest!] nouveautés", error));
}

/** Au chargement chez le MJ : ouvre les nouveautés s'il ne les a pas vues, ou note la version. */
export async function showNewsOnce(usedBefore: boolean) {
  const latest = latestRelease().version;
  if (shouldShowNews(read(), latest, usedBefore)) await openNews();
  else write(latest);
}
