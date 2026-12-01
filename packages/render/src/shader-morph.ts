import type { BufferGeometry } from "@fourjs/geometry";
import type { ShaderExpression, ShaderGraphBuilder } from "@fourjs/materials";
import { MorphWeights } from "@fourjs/scene";
import type { ShaderDrawHooks } from "./shader-draw-hooks.js";
import { MorphPoseTexture } from "./shader-morph-texture.js";

/** Bind native vertex poses to a surface shader. Meshes sharing a material can animate independently. */
export class ShaderMorphBindings {
  readonly #poses: MorphPoseTexture;
  readonly #builder: ShaderGraphBuilder;
  readonly #geometry: BufferGeometry;
  readonly #weights: ShaderExpression;
  readonly #uniform: boolean;
  readonly #colorWeights: ShaderExpression;
  readonly #values = new Float32Array(4);
  constructor(
    builder: ShaderGraphBuilder,
    geometry: BufferGeometry,
    weights?: ShaderExpression,
  ) {
    if (builder.domain !== "surface" || geometry.disposed)
      throw new RangeError(
        "Morph targets require a live geometry and a surface graph.",
      );
    if (weights && builder.typeOf(weights) !== "vec4")
      throw new RangeError("Expected a vec4 of morph influences.");
    this.#builder = builder;
    this.#geometry = geometry;
    this.#poses = new MorphPoseTexture(builder, geometry);
    this.#uniform = !weights;
    this.#weights = weights ?? builder.uniform("fourMorphWeights", "vec4");
    this.#colorWeights =
      weights ?? builder.uniform("fourMorphColorWeights", "vec4");
  }
  /** Install on the material to read each object's live MorphWeights component. The callback also uploads edited poses. */
  readonly hooks: ShaderDrawHooks = {
    object: ({ item, object }) => {
      if (
        this.#poses.texture &&
        item.material.reflection.textures.some(
          (t) => t.name === "fourMorphPoses",
        )
      ) {
        this.#poses.refresh();
        item.material.setTexture("fourMorphPoses", this.#poses.texture);
      }
      if (!this.#uniform) return;
      for (const { name } of item.material.reflection.uniforms) {
        if (name !== "fourMorphWeights" && name !== "fourMorphColorWeights")
          continue;
        // A CPU-skinned pose already includes position and normal morphs. Its colors retain their authored base.
        const weights =
          name === "fourMorphColorWeights"
            ? (item.morphWeights ?? object?.getComponent(MorphWeights)?.weights)
            : item.morphWeights;
        for (let i = 0; i < 4; i++) this.#values[i] = weights?.[i] ?? 0;
        item.material.setUniform(name, this.#values);
      }
    },
  };
  /** The blended local vertex position. Subtract position to use it as a positionOffset. */
  position(): ShaderExpression {
    return this.#poses.blend(
      "positions",
      this.#builder.attribute("position"),
      this.#weights,
    );
  }
  /** The blended local vertex normal, before surface shading normalizes it. */
  normal(): ShaderExpression {
    return this.#poses.blend(
      "normals",
      this.#builder.attribute("normal"),
      this.#weights,
    );
  }
  /** Blend an authored RGBA color in the vertex stage. RGB targets preserve the original alpha. */
  color(base = this.#builder.vertexColor()): ShaderExpression {
    const b = this.#builder,
      colors = this.#geometry.morphColors;
    if (b.typeOf(base) !== "vec4")
      throw new RangeError("Morph colors require an RGBA base.");
    if (!colors) return b.interpolate(base);
    const rgb = this.#geometry.getAttribute(colors.names[0])?.itemSize === 3;
    const blended = this.#poses.blend(
      "colors",
      rgb ? base.swizzle("xyz") : base,
      this.#colorWeights,
      colors.relative,
    );
    return b.interpolate(rgb ? b.vec4(blended, base.swizzle("w")) : blended);
  }
  /** Release the native pose texture after the shader's final use. */
  dispose(): void {
    this.#poses.dispose();
  }
}
