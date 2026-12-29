/** Shapes offered in the Add menu. */
export const primitives = [
  "Box",
  "Sphere",
  "Cylinder",
  "Cone",
  "Torus",
  "Plane",
] as const;

/** All supported item kinds, including the four rover assemblies. */
export const kinds = [
  "Body",
  "Cabin",
  "Wheels",
  "Antenna",
  ...primitives,
] as const;

/** Geometry or assembly used to build a scene item. */
export type Kind = (typeof kinds)[number];

/** Three numeric components in X, Y, Z order. */
export type Vec = [number, number, number];

/** Selection and transform modes available in the viewport. */
export type Tool = "select" | "translate" | "rotate" | "scale";

/** Editable geometry, transform and finish. Rotation angles are in degrees. */
export interface Item {
  id: string;
  name: string;
  kind: Kind;
  position: Vec;
  rotation: Vec;
  scale: Vec;
  visible: boolean;
  color: string;
  roughness: number;
  metalness: number;
}
