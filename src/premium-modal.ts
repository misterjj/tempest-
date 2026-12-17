// Fenêtre « Abonnement » d'Owlbear (premium.html), ouverte quand le MJ essaie une action réservée
// aux abonnés : ce que l'abonnement débloque, et comment l'obtenir. Ouvrable du panneau comme de la
// page de fond (le menu clic droit).

import OBR from "@owlbear-rodeo/sdk";
import { PLUGIN_ID } from "./state";
import { SUBSCRIPTIONS } from "./subscriptions";

export const PREMIUM_MODAL = `${PLUGIN_ID}/abonnement`;

/** Ce que le MJ a essayé : mis en avant dans la fenêtre. */
export type PremiumFeature = "sources" | "ears" | "walls" | "zones" | "links" | "effects";
export const PREMIUM_FEATURES: PremiumFeature[] = ["sources", "ears", "walls", "zones", "links", "effects"];

export function openPremium(feature?: PremiumFeature) {
  return OBR.modal
    .open({ id: PREMIUM_MODAL, url: `/premium.html${feature ? `?f=${feature}` : ""}`, width: 560, height: SUBSCRIPTIONS.length > 1 ? 530 : 490 })
    .catch((error) => console.error("[Tempest!] abonnement", error));
}
