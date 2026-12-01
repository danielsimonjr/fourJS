import type { MaterialTexture } from "@fourjs/materials";
import type { ShaderDrawContext } from "./shader-draw-hooks.js";

/** Values accepted from live shader properties, including native vectors and matrices. */
export type ShaderPropertyValue =
  number | ArrayLike<number> | { toArray(target: number[]): ArrayLike<number> };

/** Read live uniform values and texture slots from application, renderer, material or scene-node state. */
export interface ShaderPropertyBindings {
  readonly uniforms?: Readonly<
    Record<string, (draw: ShaderDrawContext) => ShaderPropertyValue>
  >;
  readonly textures?: Readonly<
    Record<string, (draw: ShaderDrawContext) => MaterialTexture | null>
  >;
}

/** Make a draw callback that refreshes named material bindings from their property readers. */
export function createShaderPropertyUpdates(
  bindings: ShaderPropertyBindings,
): (draw: ShaderDrawContext) => void {
  const uniforms = Object.entries(bindings.uniforms ?? {});
  const textures = Object.entries(bindings.textures ?? {});
  const scratch: number[] = [];
  return (draw) => {
    const material = draw.item.material;
    for (const [name, read] of uniforms) {
      const value = read(draw);
      if (typeof value === "object" && "toArray" in value) {
        scratch.length = 0;
        material.setUniform(name, value.toArray(scratch));
      } else {
        material.setUniform(name, value);
      }
    }
    for (const [name, read] of textures) material.setTexture(name, read(draw));
  };
}
