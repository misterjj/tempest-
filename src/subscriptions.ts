// Services d'abonnement qui débloquent le son dans l'espace. Un autre service s'ajoute ici (page
// pour s'abonner, prix d'entrée, liaison du compte) : la fenêtre d'abonnement suit.

import { unlockWithPatreon, type UnlockResult } from "./premium-unlock";
import { currentLanguage } from "./i18n";

export interface Subscription {
  id: string;
  /** Nom affiché (une marque : pas traduit) */
  name: string;
  /** Page où l'on s'abonne */
  join: string;
  /** Premier palier qui débloque */
  tier: string;
  /**
   * Prix de ce palier, par mois, dans la devise du créateur (code ISO 4217). Le service convertit
   * lui-même au paiement (et peut ajouter la TVA) : on n'affiche que ce prix d'entrée.
   */
  price?: { amount: number; currency: string };
  /** Lie le compte de l'abonné à la salle : la licence arrive, ou la raison du refus. */
  link: () => Promise<UnlockResult>;
}

/** « 2 $ », « $2 »… selon la langue du panneau (symbole court) ; sans décimales pour un prix rond. */
export function formatPrice({ amount, currency }: { amount: number; currency: string }) {
  const whole = Number.isInteger(amount);
  return new Intl.NumberFormat(currentLanguage(), { style: "currency", currency, currencyDisplay: "narrowSymbol", minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 }).format(amount);
}

export const SUBSCRIPTIONS: Subscription[] = [
  {
    id: "patreon",
    name: "Patreon",
    join: "https://www.patreon.com/misterjj_obr/membership",
    tier: "Supporter",
    price: { amount: 2, currency: "USD" },
    link: unlockWithPatreon,
  },
];
