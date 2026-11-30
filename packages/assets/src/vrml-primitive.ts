import {
  invalidVrml,
  vrmlFlag,
  vrmlNumbers,
  type VrmlNode,
} from "./vrml-fields.js";

/** VRML solid parameters. The native scene builder tessellates each shared primitive once. */
export type VrmlPrimitive =
  | { kind: "Box"; size: [number, number, number] }
  | { kind: "Sphere"; radius: number }
  | {
      kind: "Cone" | "Cylinder";
      radius: number;
      height: number;
      top: boolean;
      bottom: boolean;
      side: boolean;
    };
/** Decode VRML primitive dimensions and independent cap and side flags. */
export function vrmlPrimitive(n: VrmlNode): VrmlPrimitive | undefined {
  function positive(key: string, dim: number, value: number) {
    const p = vrmlNumbers(n, key, dim, Array<number>(dim).fill(value));
    if (p.some((v) => v <= 0)) invalidVrml("Invalid VRML primitive dimension.");
    return p;
  }
  if (n.kind === "Box")
    return {
      kind: "Box",
      size: positive("size", 3, 2) as [number, number, number],
    };
  if (n.kind === "Sphere")
    return { kind: "Sphere", radius: positive("radius", 1, 1)[0] };
  if (n.kind === "Cone" || n.kind === "Cylinder")
    return {
      kind: n.kind,
      radius: positive(n.kind === "Cone" ? "bottomRadius" : "radius", 1, 1)[0],
      height: positive("height", 1, 2)[0],
      top: n.kind === "Cylinder" && vrmlFlag(n, "top", true),
      bottom: vrmlFlag(n, "bottom", true),
      side: vrmlFlag(n, "side", true),
    };
}
