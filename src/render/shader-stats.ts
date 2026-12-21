// Dev seulement : journal des effets posés ou recréés, pour voir ce que coûte chaque recompilation.
// Owlbear compile le shader d'un effet à sa création ; Chrome garde les shaders déjà compilés, si
// bien qu'un code déjà vu (porte refermée) ne fige pas l'image, alors qu'un code nouveau (première
// ouverture d'une porte) la fige le temps de le compiler, longtemps sur Windows. Dans la console
// de l'iframe de Tempest! : tempestShaderStats(), ou tempestShaderStats(true) pour le remettre à zéro.

import type { WantedEffect } from "./sync";

interface Entry {
  heure: string;
  effet: string;
  cause: string;
  code: number;
  parts: Record<string, number>;
  nouveau: boolean;
}

export const journal: Entry[] = [];
/** Codes déjà posés pendant la session : Chrome les a compilés. */
const seen = new Set<string>();

const ko = (chars: number) => `${(chars / 1024).toFixed(1)} Ko`;

/** Ce qui a changé d'un effet au suivant : les morceaux nommés dont le code diffère, sinon le reste. */
function causeOf(effect: WantedEffect, before: WantedEffect | undefined) {
  if (!before) return "création";
  if (before.sksl === effect.sksl) return "accroche"; // même code, recréé pour suivre son porteur
  const names = new Set([...Object.keys(before.parts ?? {}), ...Object.keys(effect.parts ?? {})]);
  const changed = [...names].filter((name) => (before.parts?.[name] ?? "") !== (effect.parts?.[name] ?? ""));
  return changed.length ? changed.join(" + ") : "reste";
}

export function recordRebuild(set: string, effect: WantedEffect, before: WantedEffect | undefined) {
  const parts = Object.fromEntries(Object.entries(effect.parts ?? {}).map(([name, code]) => [name, code.length]));
  const nouveau = !seen.has(effect.sksl);
  seen.add(effect.sksl);
  const name = effect.id.split("/").pop() ?? effect.id;
  journal.push({
    heure: new Date().toLocaleTimeString(),
    effet: set ? `${set} ${name}` : name,
    cause: causeOf(effect, before),
    code: effect.sksl.length,
    parts,
    nouveau,
  });
}

/** Affiche le journal : une ligne par effet posé, sa taille, et ce qui l'a fait recompiler. */
export function shaderStats(reset = false) {
  if (reset) {
    journal.length = 0;
    seen.clear();
    console.log("[Tempest!] journal des shaders remis à zéro");
    return;
  }
  const names = [...new Set(journal.flatMap((entry) => Object.keys(entry.parts)))];
  console.table(
    journal.map((entry) => {
      const named = names.reduce((sum, name) => sum + (entry.parts[name] ?? 0), 0);
      return {
        heure: entry.heure,
        effet: entry.effet,
        cause: entry.cause,
        code: ko(entry.code),
        ...Object.fromEntries(names.map((name) => [name, entry.parts[name] === undefined ? "" : ko(entry.parts[name])])),
        reste: ko(entry.code - named),
        nouveau: entry.nouveau ? "oui" : "non",
      };
    }),
  );
}
