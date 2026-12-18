// Les nouveautés de chaque version, montrées une fois au MJ (voir news.ts). Pour une nouvelle
// version, ajouter une entrée en tête de NEWS et ses textes dans i18n.ts et i18n-zh.ts. Ce fichier
// ne dépend pas d'Owlbear.

import type { IconName } from "./panel/icons";

export interface Release {
  version: string;
  /** Une phrase d'introduction, news.<version>.lead, mise en avant sous le titre. */
  lead?: boolean;
  /**
   * Une icône et une clé de texte par nouveauté : news.<version>.<id>.title et .text. `free` : un
   * badge « Gratuit ». `premium` : présentée à part, avec un bouton vers la fenêtre Abonnement.
   */
  items: { id: string; icon: IconName; free?: boolean; premium?: boolean }[];
}

/** Les versions, la plus récente d'abord. */
export const NEWS: Release[] = [
  {
    version: "1.4.0",
    lead: true,
    items: [
      { id: "ambiences", icon: "speaker", free: true },
      { id: "effects", icon: "sparkle", free: true },
      { id: "placed", icon: "ear", free: true },
      { id: "premium", icon: "star", premium: true },
    ],
  },
  {
    version: "1.3.1",
    items: [
      { id: "smooth", icon: "sparkle" },
      { id: "find", icon: "target" },
    ],
  },
];

export const latestRelease = () => NEWS[0];

/** Clé de texte d'une nouveauté : les points de la version deviennent des tirets bas. */
export const newsKey = (version: string, id: string, part: "title" | "text") => `news.${version.replaceAll(".", "_")}.${id}.${part}`;

/**
 * Faut-il montrer les nouveautés ? Oui si le MJ n'a pas vu la dernière version. Sans trace d'une
 * version vue, il ne les voit que s'il se servait déjà de Tempest! (`usedBefore`) : à la toute
 * première installation, le guide suffit, et la version est notée comme vue.
 */
export function shouldShowNews(seen: string | null, latest: string, usedBefore: boolean) {
  if (seen === latest) return false;
  return seen !== null || usedBefore;
}
