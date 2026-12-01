import { Matrix4, Vector3 } from "@fourjs/math";
import type { ShaderExpression, ShaderGraphBuilder } from "@fourjs/materials";
import {
  resolveWorldTransform,
  type DirectionalLight,
  type PointLight,
  type SpotLight,
} from "@fourjs/scene";
import type { ShaderDrawContext } from "./shader-draw-hooks.js";
import { writeSpotShadowMatrix } from "./shadow-atlas.js";

type ShaderLight = (DirectionalLight | PointLight | SpotLight) & {
  getWorldTargetPosition?(out: Vector3): Vector3;
};
const nextSlot = new WeakMap<ShaderGraphBuilder, number>();

/** Live light properties available to a surface shader. Targeted lights expose their aim in world and camera space. */
export type ShaderLightProperty =
  | "position"
  | "viewPosition"
  | "targetPosition"
  | "targetDirection"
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
  /** Read the light position, its target, its direction toward the light in camera space, or its shadow transform. */
  read(member: ShaderLightProperty): ShaderExpression {
    if (
      "lightType" in this.#light &&
      this.#light.lightType === "point" &&
      (member === "targetPosition" || member === "targetDirection")
    )
      throw new RangeError("Point lights have no target.");
    const name = this.#prefix + member;
    this.#names.set(name, member);
    return this.#builder.uniform(
      name,
      member === "shadowMatrix" ? "mat4" : "vec3",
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
      const { shadow, shadowProjection: lens } = light;
      const direction = light.getWorldDirection(this.#vector);
      const far =
        (lens || light.projectorMap) && light.range > shadow.near
          ? light.range
          : shadow.far;
      const aspect =
        lens?.aspect ??
        (light.projector && light.projectorMap && !light.projectorMap.disposed
          ? light.projectorMap.width / light.projectorMap.height
          : 1);
      writeSpotShadowMatrix(
        m,
        p.x,
        p.y,
        p.z,
        direction.x,
        direction.y,
        direction.z,
        light.outerConeAngle * (lens?.focus ?? 1),
        shadow.near,
        far,
        aspect,
      );
    }
    return m.premultiply(this.#bias);
  }
  /** Attach to the material draw hook to update live transforms for the active camera. */
  readonly update = ({ item, view }: ShaderDrawContext): void => {
    const position = this.#position.setFromMatrixPosition(
      resolveWorldTransform(this.#light),
    );
    for (const { name } of item.material.reflection.uniforms) {
      const member = this.#names.get(name);
      if (!member) continue;
      let value: Vector3 | Matrix4;
      switch (member) {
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
