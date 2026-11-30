import { NodeMaterial } from "./node-material.js";
import { NodeMaterialBuilder } from "./node-material-builder.js";

/** Back-face ink color and clip-space thickness. A thickness of 0.02 gives 1% of the view height for an orthographic, screen-vertical normal. */
export interface HullOutlineOptions {
  thickness?: number;
  color?: readonly [number, number, number];
  opacity?: number;
}

function validThickness(value: number): number {
  if (!Number.isFinite(value) || value < 0)
    throw new RangeError("Outline thickness must be finite and nonnegative.");
  return value;
}

function outlineGraph() {
  const b = new NodeMaterialBuilder();
  const mvp = b.modelViewProjection(),
    normal = b.attribute("normal");
  const clipW = mvp.multiply(b.vec4(b.attribute("position"), 1)).swizzle("w");
  const projectedLength = mvp.multiply(b.vec4(normal, 0)).length().max(1e-8);
  b.output.positionOffset = normal.multiply(
    b.uniform("thickness", "float").multiply(clipW).divide(projectedLength),
  );
  b.output.color = b.vec4(b.uniform("ink", "vec3"), 1);
  return b.graph();
}

/** Draws expanded back faces through the registered surface node pipeline. Share across outlined meshes. */
export class HullOutlineMaterial extends NodeMaterial {
  constructor({
    thickness = 0.003,
    color = [0, 0, 0],
    opacity = 1,
  }: HullOutlineOptions = {}) {
    super(outlineGraph(), {
      side: "back",
      opacity,
      transparent: opacity < 1,
      allowOverride: false,
      uniforms: { ink: color, thickness: validThickness(thickness) },
    });
  }
  get thickness(): number {
    return this.getUniform("thickness")[0];
  }
  set thickness(value: number) {
    this.setUniform("thickness", validThickness(value));
  }
  setColor(color: readonly [number, number, number]): this {
    return this.setUniform("ink", color);
  }
}
