import { watchShaderShadow } from "./shader-shadow-slots.js";
import { Matrix4, Vector3 } from "@fourjs/math";
import type { ShaderExpression, ShaderGraphBuilder } from "@fourjs/materials";
import {
  resolveWorldTransform,
  type DirectionalLight,
  type PointLight,
  type SpotLight,
} from "@fourjs/scene";
import type { ShaderDrawContext } from "./shader-draw-hooks.js";
import { writeSpotLightProjection } from "./lights.js";

type ShaderLight = (DirectionalLight | PointLight | SpotLight) & {
  getWorldTargetPosition?(out: Vector3): Vector3;
};
/** A scene light a surface graph can bind: the {@link ShaderLightBindings} constructor's light argument. */
export type ShaderBoundLight = ShaderLight;
const nextSlot = new WeakMap<ShaderGraphBuilder, number>();

/** Live light properties available to a surface shader. Targeted lights expose their aim in world and camera space. */
export type ShaderLightProperty =
  | "position"
  | "viewPosition"
  | "targetPosition"
  | "targetDirection"
  | "color"
  | "range"
  | "decay"
  | "shadowSlot"
  | "shadowMatrix";

/** Bind one scene light to a shader graph. Multiple lights may share a graph and its draw callback. */
export class ShaderLightBindings {
  readonly #builder: ShaderGraphBuilder;
  readonly #light: ShaderLight;
  readonly #names = new Map<string, ShaderLightProperty>();
  readonly #prefix: string;
  readonly #position = new Vector3();
  readonly #vector = new Vector3();
  readonly #projection = new Matrix4();
  readonly #bias = new Matrix4().set(
    0.5,
    0,
    0,
    0.5,
    0,
    0.5,
    0,
    0.5,
    0,
    0,
    0.5,
    0.5,
    0,
    0,
    0,
    1,
  );
  readonly #vectorBuffer: number[] = [];
  readonly #matrixBuffer: number[] = [];
  constructor(builder: ShaderGraphBuilder, light: ShaderLight) {
    if (builder.domain !== "surface")
      throw new RangeError(
        "Light draw bindings require a surface shader graph.",
      );
    this.#builder = builder;
    this.#light = light;
    const slot = nextSlot.get(builder) ?? 0;
    nextSlot.set(builder, slot + 1);
    this.#prefix = "fourLight" + slot + "_";
  }
  /** Read the light position, its target, its direction toward the light in camera space, its emitted color, its range or decay, or its shadow transform. */
  read(member: ShaderLightProperty): ShaderExpression {
    if (
      "lightType" in this.#light &&
      this.#light.lightType === "point" &&
      (member === "targetPosition" || member === "targetDirection")
    )
      throw new RangeError("Point lights have no target.");
    if (
      !("lightType" in this.#light) &&
      (member === "range" || member === "decay")
    )
      throw new RangeError("Directional lights have no range or decay.");
    if (member === "shadowSlot") watchShaderShadow(this.#light);
    const name = this.#prefix + member;
    this.#names.set(name, member);
    return this.#builder.uniform(
      name,
      member === "shadowSlot" || member === "range" || member === "decay"
        ? "float"
        : member === "shadowMatrix"
          ? "mat4"
          : "vec3",
    );
  }
  /** Project a world position through the light's shadow transform. The default is the mesh vertex's world position. */
  projectionUV(position?: ShaderExpression): ShaderExpression {
    const builder = this.#builder;
    const worldPosition =
      position ??
      builder
        .modelMatrix()
        .multiply(builder.vec4(builder.attribute("position"), 1))
        .swizzle("xyz");
    const projected = this.read("shadowMatrix").multiply(
      builder.vec4(worldPosition, 1),
    );
    return projected.swizzle("xyz").divide(projected.swizzle("w"));
  }
  #target(): Vector3 {
    const light = this.#light;
    if (light.getWorldTargetPosition)
      return light.getWorldTargetPosition(this.#vector);
    return light.getWorldDirection(this.#vector).add(this.#position);
  }
  #shadow(): Matrix4 {
    const light = this.#light,
      p = this.#position,
      m = this.#projection;
    if ("isDirectionalLight" in light) light.computeShadowMatrix(m);
    else if (light.lightType === "point")
      return m.makeTranslation(-p.x, -p.y, -p.z);
    else {
      const direction = light.getWorldDirection(this.#vector);
      writeSpotLightProjection(
        m,
        light,
        light.shadow,
        p.x,
        p.y,
        p.z,
        direction.x,
        direction.y,
        direction.z,
      );
    }
    return m.premultiply(this.#bias);
  }
  /** Attach to the material draw hook to update live transforms for the active camera. */
  readonly update = ({ item, view, shadowSlots }: ShaderDrawContext): void => {
    const position = this.#position.setFromMatrixPosition(
      resolveWorldTransform(this.#light),
    );
    for (const { name } of item.material.reflection.uniforms) {
      const member = this.#names.get(name);
      if (!member) continue;
      let value: Vector3 | Matrix4;
      switch (member) {
        case "shadowSlot": {
          const active =
            item.receiveShadow &&
            (this.#light.layers & (view.layerMask ?? view.camera.layers)) !== 0;
          item.material.setUniform(
            name,
            active ? (shadowSlots?.get(this.#light) ?? -1) : -1,
          );
          continue;
        }
        case "color":
          // Packed native diffuse units: the light's own color times its
          // intensity, exactly what the light collector writes into
          // `punctualColors` (three.js intensity over π).
          value = this.#vector.set(
            this.#light.color[0] * this.#light.intensity,
            this.#light.color[1] * this.#light.intensity,
            this.#light.color[2] * this.#light.intensity,
          );
          break;
        case "range": {
          if (!("lightType" in this.#light))
            throw new RangeError("Directional lights have no range.");
          item.material.setUniform(name, this.#light.range);
          continue;
        }
        case "decay": {
          // r187's `PointLightNode` decays with exponent 2 when the light
          // leaves the exponent unset; the engine's own packing keeps the
          // native inverse-square window instead.
          if (!("lightType" in this.#light))
            throw new RangeError("Directional lights have no decay.");
          item.material.setUniform(name, this.#light.decay ?? 2);
          continue;
        }
        case "position":
          value = position;
          break;
        case "viewPosition":
          value = this.#vector
            .copy(position)
            .applyMatrix4(view.camera.viewMatrix);
          break;
        case "targetPosition":
          value = this.#target();
          break;
        case "targetDirection":
          value = this.#target()
            .sub(position)
            .negate()
            .transformDirection(view.camera.viewMatrix)
            .normalize();
          break;
        case "shadowMatrix":
          value = this.#shadow();
          break;
      }
      item.material.setUniform(
        name,
        value.toArray(
          member === "shadowMatrix" ? this.#matrixBuffer : this.#vectorBuffer,
        ),
      );
    }
  };
}
