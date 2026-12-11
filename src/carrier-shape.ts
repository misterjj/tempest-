// Forme d'un porteur de lumière : une forme dessinée a un contour, d'où part sa lumière. Module
// sans Owlbear, pour être testé : il ne lit que les champs des objets.

/** Contour d'une forme dessinée dans son cadre : rectangle, ellipse, triangle ou hexagone. */
export type CarrierOutline = "box" | "ellipse" | "triangle" | "hexagon";

/** Contour d'une forme dessinée et ses demi-côtés, en unités de la carte, avant rotation. */
export type CarrierShape = { outline: CarrierOutline; halfWidth: number; halfHeight: number };

type Point = { x: number; y: number };
type ShapeLike = { type: string; scale: Point; width: number; height: number; shapeType: string };

/**
 * Contour de chaque forme d'Owlbear, et la part de la largeur de l'objet qu'il occupe. L'hexagone
 * d'Owlbear est régulier, inscrit dans un cercle aussi large que l'objet : il n'en occupe que √3/2.
 */
const SHAPE_OUTLINES: Record<string, { outline: CarrierOutline; widthShare: number }> = {
  RECTANGLE: { outline: "box", widthShare: 1 },
  CIRCLE: { outline: "ellipse", widthShare: 1 },
  TRIANGLE: { outline: "triangle", widthShare: 1 },
  HEXAGON: { outline: "hexagon", widthShare: Math.sqrt(3) / 2 },
};

/**
 * Forme d'une forme dessinée, à son échelle : sa lumière part de son bord. Undefined pour un pion,
 * une icône ou un tracé : leur lumière part de leur centre.
 */
export function carrierShapeOf(item: { type: string }): CarrierShape | undefined {
  if (item.type !== "SHAPE") return undefined;
  const shape = item as ShapeLike;
  const known = SHAPE_OUTLINES[shape.shapeType];
  if (!known) return undefined;
  return {
    outline: known.outline,
    halfWidth: (Math.abs(shape.width * shape.scale.x) / 2) * known.widthShare,
    halfHeight: Math.abs(shape.height * shape.scale.y) / 2,
  };
}

/**
 * Sommets des contours polygonaux, en demi-côtés du cadre (de -1 à 1, y vers le bas), dans le sens
 * des aiguilles d'une montre à l'écran, tels qu'Owlbear les dessine. Triangle : isocèle, la pointe
 * au milieu du haut. Hexagone : une pointe en haut, une en bas.
 */
export const OUTLINE_CORNERS: Record<Exclude<CarrierOutline, "ellipse">, readonly Point[]> = {
  box: [
    { x: -1, y: -1 },
    { x: 1, y: -1 },
    { x: 1, y: 1 },
    { x: -1, y: 1 },
  ],
  triangle: [
    { x: 0, y: -1 },
    { x: 1, y: 1 },
    { x: -1, y: 1 },
  ],
  hexagon: [
    { x: 0, y: -1 },
    { x: 1, y: -0.5 },
    { x: 1, y: 0.5 },
    { x: 0, y: 1 },
    { x: -1, y: 0.5 },
    { x: -1, y: -0.5 },
  ],
};

/**
 * Les polygones symétriques repliés, pour le shader : le point est ramené dans la moitié droite
 * (`x`) ou le quart bas droit (`xy`), où ces côtés suffisent. Ils suivent OUTLINE_CORNERS, dans le
 * même sens ; le triangle s'arrête au milieu de sa base.
 */
export const FOLDED_OUTLINES: Record<"triangle" | "hexagon", { mirror: "x" | "xy"; corners: readonly Point[] }> = {
  triangle: {
    mirror: "x",
    corners: [
      { x: 0, y: -1 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ],
  },
  hexagon: {
    mirror: "xy",
    corners: [
      { x: 1, y: 0 },
      { x: 1, y: 0.5 },
      { x: 0, y: 1 },
    ],
  },
};

/** Pas des arrondis du contour élargi, en radians. */
const ARC_STEP = Math.PI / 12;
const ELLIPSE_POINTS = 48;

/**
 * Contour d'un porteur élargi de `margin`, autour de son centre et avant rotation : là où la
 * lumière atteint cette distance du bord. Ses coins s'arrondissent, comme ceux de la lumière.
 */
export function outlinePoints({ outline, halfWidth, halfHeight }: CarrierShape, margin: number): Point[] {
  if (outline === "ellipse") {
    return Array.from({ length: ELLIPSE_POINTS }, (_, i) => {
      const turn = (i / ELLIPSE_POINTS) * Math.PI * 2;
      const normal = { x: halfHeight * Math.cos(turn), y: halfWidth * Math.sin(turn) };
      const length = Math.hypot(normal.x, normal.y) || 1;
      return {
        x: halfWidth * Math.cos(turn) + (margin * normal.x) / length,
        y: halfHeight * Math.sin(turn) + (margin * normal.y) / length,
      };
    });
  }
  const corners = OUTLINE_CORNERS[outline].map((corner) => ({ x: corner.x * halfWidth, y: corner.y * halfHeight }));
  // Normale extérieure d'un côté, en angle : sens horaire à l'écran, l'extérieur est à gauche du trajet.
  const outward = (from: Point, to: Point) => Math.atan2(-(to.x - from.x), to.y - from.y);
  return corners.flatMap((corner, i) => {
    const before = corners[(i + corners.length - 1) % corners.length];
    const after = corners[(i + 1) % corners.length];
    const start = outward(before, corner);
    let end = outward(corner, after);
    while (end < start) end += Math.PI * 2;
    const steps = Math.max(1, Math.ceil((end - start) / ARC_STEP));
    return Array.from({ length: steps + 1 }, (_, step) => {
      const angle = start + ((end - start) * step) / steps;
      return { x: corner.x + margin * Math.cos(angle), y: corner.y + margin * Math.sin(angle) };
    });
  });
}
