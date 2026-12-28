// Effets locaux tenus à jour d'après une liste voulue. Un shader ne se recompile que si son code
// change (zone repeinte, effet ajouté) ; sinon seuls ses réglages bougent, ce qui est rapide :
// les curseurs du panneau agissent en direct.

import OBR, { buildEffect, isEffect, type BlendMode, type Uniform } from "@owlbear-rodeo/sdk";

export interface WantedEffect {
  id: string;
  sksl: string;
  layer: "DRAWING" | "RULER" | "POST_PROCESS" | "CONTROL";
  uniforms: Uniform[];
  /** Mélange avec la carte ; SRC_OVER si absent. */
  blend?: BlendMode;
  /**
   * Morceaux nommés du code (masques de zones, murs…), pour le journal de dev qui dit ce qui a fait
   * recompiler l'effet (voir shader-stats.ts). Ils ne comptent pas pour savoir s'il faut le recréer.
   */
  parts?: Record<string, string>;
  /** Ordre dans le calque : un plus grand passe au-dessus. Absent : l'ordre choisi par Owlbear. */
  zIndex?: number;
  /**
   * Effet attaché à un objet (STANDALONE de cette taille, coin haut gauche en x, y) : Owlbear le
   * déplace avec l'objet, même pendant un glisser. Sans lui, l'effet couvre l'écran (VIEWPORT).
   * Sa position ne compte qu'à la création : ensuite, c'est l'objet qui l'emmène.
   */
  attach?: {
    to: string;
    x: number;
    y: number;
    width: number;
    height: number;
    /**
     * Taille et rotation du porteur. Owlbear décale l'effet quand elles changent, même avec SCALE
     * et ROTATION désactivés : il est alors recréé à la bonne place.
     */
    pose?: string;
  };
}

/** Ce qui oblige à recréer l'effet : son code, et pour un effet attaché, son porteur, sa taille et sa pose. */
const shapeOf = (effect: WantedEffect) =>
  effect.attach
    ? `${effect.sksl}\n${effect.attach.to}:${effect.attach.width}x${effect.attach.height}:${effect.attach.pose ?? ""}`
    : effect.sksl;

/**
 * Identifiant de l'objet posé : un effet recréé change d'identifiant, car son remplaçant est posé
 * avant qu'il parte. Deux suffisent, en alternance.
 */
const nextItemId = (effectId: string, previous?: string) => (previous === effectId ? `${effectId}~2` : effectId);

/** Un effet vient d'être posé ou recréé : `before`, celui qu'il remplace (absent s'il est nouveau). */
export type RebuildObserver = (set: string, effect: WantedEffect, before: WantedEffect | undefined) => void;

export class EffectSet {
  /** Dev seulement : prévenu de chaque effet posé (voir shader-stats.ts). */
  static observer: RebuildObserver | null = null;
  /** Version d'essai seulement : prévenu juste avant de poser des effets, donc avant leur compilation. */
  static beforePlace: ((set: string, effects: WantedEffect[]) => void) | null = null;

  /** `name` : son nom dans le journal de dev. */
  constructor(private readonly name = "") {}

  /** Objet posé pour chaque effet : son identifiant, ce qui oblige à le recréer, et ses réglages. */
  private placed = new Map<string, { item: string; shape: string; uniforms: string; wanted: WantedEffect }>();

  /** La scène a changé ou s'est rechargée : ses objets locaux ont disparu avec elle. */
  forget() {
    this.placed.clear();
  }

  /** Dev seulement : codes posés, pour en mesurer la taille (voir shader-cost.ts). */
  shaders() {
    return [...this.placed.values()].map(({ wanted }) => wanted.sksl);
  }

  async sync(wanted: WantedEffect[]) {
    const byId = new Map(wanted.map((effect) => [effect.id, effect]));
    const outdated = [...this.placed].filter(([id, placed]) => {
      const effect = byId.get(id);
      return !effect || shapeOf(effect) !== placed.shape;
    });
    const retired = outdated.map(([, placed]) => placed.item);
    const previousItem = new Map(outdated.map(([id, placed]) => [id, placed.item]));
    const previousWanted = new Map(outdated.map(([id, placed]) => [id, placed.wanted]));
    outdated.forEach(([id]) => this.placed.delete(id));

    const add = wanted.filter((effect) => !this.placed.has(effect.id));
    if (add.length) EffectSet.beforePlace?.(this.name, add);
    const items = add.map((effect) => {
      const builder = buildEffect()
        .id(nextItemId(effect.id, previousItem.get(effect.id)))
        .effectType(effect.attach ? "STANDALONE" : "VIEWPORT")
        .sksl(effect.sksl)
        .position(effect.attach ? { x: effect.attach.x, y: effect.attach.y } : { x: 0, y: 0 })
        .uniforms(effect.uniforms)
        .blendMode(effect.blend ?? "SRC_OVER")
        .layer(effect.layer)
        .zIndex(effect.zIndex ?? 0)
        .locked(true)
        .disableHit(true);
      if (effect.attach)
        builder
          .width(effect.attach.width)
          .height(effect.attach.height)
          .attachedTo(effect.attach.to)
          // Il suit l'objet et tourne avec lui (le shader se remet droit, voir postSksl), sans
          // grandir, même caché. Il ne part pas avec lui : sync l'enlève ou l'attache ailleurs.
          .disableAttachmentBehavior(["SCALE", "VISIBLE", "COPY", "LOCKED", "DELETE"]);
      return builder.build();
    });
    // Le remplaçant est posé avant que l'ancien parte, et les deux demandes partent ensemble :
    // Owlbear n'affiche aucune image sans l'effet. Sinon, à chaque recréation de l'après-rendu, la
    // nuit disparaissait un instant et la carte s'allumait en plein jour chez tous les joueurs.
    await Promise.all([items.length ? OBR.scene.local.addItems(items) : null, retired.length ? OBR.scene.local.deleteItems(retired) : null]);
    add.forEach((effect, i) => this.placed.set(effect.id, { item: items[i].id, shape: shapeOf(effect), uniforms: JSON.stringify(effect.uniforms), wanted: effect }));
    if (EffectSet.observer) for (const effect of add) EffectSet.observer(this.name, effect, previousWanted.get(effect.id));

    const retune = wanted.filter((effect) => {
      const placed = this.placed.get(effect.id)!;
      return !add.includes(effect) && placed.uniforms !== JSON.stringify(effect.uniforms);
    });
    if (retune.length) {
      const effectOfItem = new Map(retune.map((effect) => [this.placed.get(effect.id)!.item, effect]));
      await OBR.scene.local.updateItems([...effectOfItem.keys()], (placedItems) => {
        for (const item of placedItems) {
          const effect = effectOfItem.get(item.id);
          if (effect && isEffect(item)) item.uniforms = effect.uniforms;
        }
      });
      retune.forEach((effect) => (this.placed.get(effect.id)!.uniforms = JSON.stringify(effect.uniforms)));
    }
  }
}
