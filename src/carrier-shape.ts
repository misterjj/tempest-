// Forme d'un porteur de lumière : une lumière « forme de l'objet » l'épouse. Module sans Owlbear,
// pour être testé : il ne lit que les champs des objets.

/** Contour d'un porteur dans son cadre : rectangle, ellipse, triangle ou hexagone. */
export type CarrierOutline = "box" | "ellipse" | "triangle" | "hexagon";

/** Demi-largeur et demi-hauteur, en unités de la carte, avant rotation. */
export type HalfSize = { halfWidth: number; halfHeight: number };

type Point = { x: number; y: number };
type Scaled = { type: string; scale: Point };
type ShapeLike = Scaled & { width: number; height: number; shapeType: string };
type ImageLike = Scaled & { image: { width: number; height: number }; grid: { dpi: number } };

/**
 * Demi-côtés d'une forme (sa largeur et sa hauteur) ou d'une image (ses pixels, à l'échelle de sa
 * grille rapportée à celle de la scène, `sceneDpi`). Undefined pour les autres objets : leur cadre
 * vient alors d'Owlbear (voir carrierFrame).
 */
export function halfSizeOf(item: Scaled, sceneDpi: number): HalfSize | undefined {
  if (item.type === "SHAPE") {
    const shape = item as ShapeLike;
    return { halfWidth: Math.abs(shape.width * shape.scale.x) / 2, halfHeight: Math.abs(shape.height * shape.scale.y) / 2 };
  }
  if (item.type === "IMAGE") {
    const image = item as ImageLike;
    const toScene = sceneDpi / (image.grid.dpi || sceneDpi);
    return {
      halfWidth: Math.abs(image.image.width * toScene * image.scale.x) / 2,
      halfHeight: Math.abs(image.image.height * toScene * image.scale.y) / 2,
    };
  }
  return undefined;
}

const SHAPE_OUTLINES: Record<string, CarrierOutline> = { CIRCLE: "ellipse", TRIANGLE: "triangle", HEXAGON: "hexagon" };

/** Contour d'une forme dessinée ; une image, un tracé ou un rectangle gardent leur cadre. */
export function outlineOf(item: { type: string }): CarrierOutline {
  return item.type === "SHAPE" ? SHAPE_OUTLINES[(item as ShapeLike).shapeType] ?? "box" : "box";
}

/**
 * Sommets des contours polygonaux, en demi-côtés du cadre (de -1 à 1, y vers le bas), dans le sens
 * des aiguilles d'une montre à l'écran. Triangle : isocèle, la pointe au milieu du haut, comme
 * Owlbear le dessine. Hexagone : pointes à gauche et à droite (supposé, à vérifier dans Owlbear).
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
    { x: -1, y: 0 },
    { x: -0.5, y: -1 },
    { x: 0.5, y: -1 },
    { x: 1, y: 0 },
    { x: 0.5, y: 1 },
    { x: -0.5, y: 1 },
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
      { x: 0.5, y: 1 },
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
export function outlinePoints(outline: CarrierOutline, { halfWidth, halfHeight }: HalfSize, margin: number): Point[] {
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
