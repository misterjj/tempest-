// Objets porteurs de lumière : un pion éclairé, ou une icône de lumière posée sur la carte (cachée
// aux joueurs), qu'on déplace, copie et supprime comme un pion. Ce module rapproche les porteurs
// de la scène et les lumières de l'état.

import { LAMP_KEY, LAMP_MARKER_KEY, type Lamp } from "./state";

/** Objet qui porte une lumière : un pion éclairé ou une icône de lumière posée. */
export function carriesLamp(item: { metadata: Record<string, unknown> }) {
  return item.metadata[LAMP_KEY] !== undefined || item.metadata[LAMP_MARKER_KEY] !== undefined;
}

/**
 * Porteur vu dans la scène. `tag` : sa marque (LAMP_KEY ou LAMP_MARKER_KEY), l'identifiant de sa
 * lumière ; un objet copié-collé garde celle de l'original. Les porteurs d'avant la 1.1.1 portent `true`.
 */
export type CarrierOnMap = { item: string; type: string; marker: boolean; tag: unknown };

/** Marque à poser sur un porteur : l'identifiant de sa lumière. */
export type CarrierTag = { item: string; marker: boolean; lampId: string };

type Options = {
  /** Lumières des icônes supprimées, par icône : Ctrl+Z les rend. */
  removed: Map<string, Lamp>;
  /** Lumière d'un porteur sans lumière ni original connu. */
  fresh: (carrier: CarrierOnMap) => Lamp;
  newId: () => string;
  limit: number;
};

/**
 * Lumières après un changement des porteurs de la scène (null si elles ne changent pas), et les
 * marques à poser.
 * - Une icône supprimée emporte sa lumière, gardée dans `removed` ; un pion supprimé garde la sienne.
 * - Un porteur sans lumière en reçoit une, tant que la limite le permet : celle qu'il avait (Ctrl+Z),
 *   sinon celle de l'original dont il est la copie (doublée, ou reprise si l'original n'est plus
 *   sur la carte : un couper-coller), sinon une neuve.
 */
export function reconcileCarriers(lamps: Lamp[], carriers: CarrierOnMap[], { removed, fresh, newId, limit }: Options) {
  const present = new Set(carriers.map((carrier) => carrier.item));
  const next = lamps.filter((lamp) => !lamp.marker || present.has(lamp.item));
  for (const lamp of lamps) if (!next.includes(lamp)) removed.set(lamp.item, lamp);
  let changed = next.length !== lamps.length;

  /** Lumière d'un pion coupé puis collé : elle quitte l'original absent pour la copie, sans compter de plus. */
  const takeFromAbsent = (tag: unknown) => {
    const lamp = next.find((candidate) => candidate.id === tag && !present.has(candidate.item));
    if (lamp) next.splice(next.indexOf(lamp), 1);
    return lamp;
  };
  /** Lumière d'un porteur qui en ajoute une : rendue (Ctrl+Z), doublée de l'original, reprise d'une icône coupée, ou neuve. */
  const addedLamp = (carrier: CarrierOnMap): Lamp => {
    const back = removed.get(carrier.item);
    if (back) {
      removed.delete(carrier.item);
      return back;
    }
    const original = next.find((lamp) => lamp.id === carrier.tag);
    if (original) return { ...original, id: newId() };
    const cut = [...removed].find(([, lamp]) => lamp.id === carrier.tag);
    if (cut) removed.delete(cut[0]);
    return cut?.[1] ?? fresh(carrier);
  };

  for (const carrier of carriers) {
    if (next.some((lamp) => lamp.item === carrier.item)) continue;
    const lamp = takeFromAbsent(carrier.tag) ?? (next.length < limit ? addedLamp(carrier) : undefined);
    if (!lamp) continue;
    const carried: Lamp = { ...lamp, item: carrier.item };
    delete carried.marker;
    if (carrier.marker) carried.marker = true;
    next.push(carried);
    changed = true;
  }

  const lampOf = new Map(next.map((lamp) => [lamp.item, lamp]));
  const tags: CarrierTag[] = carriers.flatMap((carrier) => {
    const lamp = lampOf.get(carrier.item);
    return lamp && carrier.tag !== lamp.id ? [{ item: carrier.item, marker: carrier.marker, lampId: lamp.id }] : [];
  });
  return { lamps: changed ? next : null, tags };
}
