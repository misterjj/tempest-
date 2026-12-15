// Écriture compacte dans les métadonnées : Owlbear garde au plus 16 Ko par scène, partagés avec
// les autres extensions. On n'écrit pas ce que la lecture retrouve seule (valeurs par défaut,
// filtres éteints…) : le lecteur de chaque clé sert d'arbitre, une valeur n'est retirée que si la
// relecture donne exactement le même résultat. Rien ne peut donc se perdre, et les scènes déjà
// enregistrées se lisent comme avant.

/** Listes laissées telles quelles : des tracés, sans valeur par défaut à retirer (et longs à essayer). */
const KEPT = new Set(["p", "strokes", "shapes", "rocks", "sources", "masks", "hideStrokes"]);

type Node = Record<string, unknown> | unknown[];
const isNode = (value: unknown): value is Node => typeof value === "object" && value !== null;

/**
 * Retire de `node` ce qui ne change pas `read()`, en gardant ce qui compte. `deep` : descendre dans
 * ce qui reste (sinon seuls les champs et les éléments de `node` lui-même sont essayés).
 */
function strip(node: Node, read: () => string, target: string, deep: boolean) {
  const same = () => read() === target;
  if (Array.isArray(node)) {
    // Un élément que la lecture recrée seule (un filtre éteint) s'en va ; les autres sont visités.
    for (let i = node.length - 1; i >= 0; i--) {
      if (!isNode(node[i])) continue;
      const [removed] = node.splice(i, 1);
      if (same()) continue;
      node.splice(i, 0, removed);
      if (deep) strip(removed as Node, read, target, deep);
    }
    return;
  }
  for (const key of Object.keys(node)) {
    const kept = node[key];
    delete node[key];
    if (same()) continue;
    node[key] = kept;
    if (deep && isNode(kept) && !KEPT.has(key)) strip(kept, read, target, deep);
  }
}

/** `value` sans ce que `parse` retrouve seul : parse(compact(value)) donne la même chose que parse(value). */
export function compact<T>(value: T, parse: (raw: unknown) => unknown): unknown {
  if (!isNode(value) || Array.isArray(value)) return value;
  const read = (doc: unknown) => JSON.stringify(parse(doc));
  const root = structuredClone(value) as Record<string, unknown>;
  const target = read(value);
  // Chaque élément des listes (effets, lumières, fluides, zones) est allégé seul, dans un état qui
  // ne contient que lui : la relecture coûte alors un élément, pas toute la scène.
  const lists = Object.keys(root).filter((key) => !KEPT.has(key) && Array.isArray(root[key]));
  const alone = Object.fromEntries(Object.entries(root).map(([key, item]) => [key, lists.includes(key) ? [] : item]));
  for (const key of lists) {
    const original = structuredClone(root[key]);
    for (const item of root[key] as unknown[]) {
      if (!isNode(item)) continue;
      const doc = { ...alone, [key]: [item] };
      strip(item, () => read(doc), read(doc), true);
    }
    // Un élément qui dépend de ses voisins (la couleur d'une zone suit son rang) : on le relit
    // alors avec toute la liste, plus lentement mais sans rien perdre.
    const others = { ...value, [key]: root[key] };
    if (read(others) !== target) {
      root[key] = original;
      for (const item of root[key] as unknown[]) if (isNode(item)) strip(item, () => read(root), target, true);
    }
  }
  // Puis l'état lui-même : ses champs, et les éléments que la lecture recrée seule.
  strip(root, () => read(root), target, false);
  for (const key of lists) if (Array.isArray(root[key])) strip(root[key] as Node, () => read(root), target, false);
  return read(root) === target ? root : structuredClone(value);
}

/** Taille en octets du JSON compact, comme Owlbear le compte. */
export const jsonBytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

/** Identifiant court (8 caractères, 36⁸ possibilités) : bien assez pour les objets d'une scène. */
export function shortId() {
  const digits = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(digits, (digit) => "0123456789abcdefghijklmnopqrstuvwxyz"[digit % 36]).join("");
}
