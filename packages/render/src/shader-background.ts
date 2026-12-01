import { Matrix4 } from "@fourjs/math";
import type { Node } from "@fourjs/scene";
import type { ShaderExpression, ShaderGraphBuilder } from "@fourjs/materials";
import { getCubeBackgroundSettings } from "./cube-background.js";
import type { ShaderDrawContext } from "./shader-draw-hooks.js";
import { getSceneTextureBackground } from "./texture-background.js";

/** Scene-level intensity and blurriness for backgrounds without corresponding texture settings. */
export interface SceneBackgroundDefaults {
  /** Linear background intensity. Defaults to one. */
  readonly intensity?: number;
  /** Background blurriness from zero to one. Defaults to zero. */
  readonly blurriness?: number;
}

let defaults:
  WeakMap<Node, Readonly<Required<SceneBackgroundDefaults>>> | undefined;

/** Set the scalar background settings available even for clear colors and untextured scenes. */
export function setSceneBackgroundDefaults(
  root: Node,
  values: SceneBackgroundDefaults | null,
): void {
  if (!values) {
    defaults?.delete(root);
    return;
  }
  const { intensity = 1, blurriness = 0 } = values;
  if (
    !Number.isFinite(intensity) ||
    intensity < 0 ||
    !Number.isFinite(blurriness) ||
    blurriness < 0 ||
    blurriness > 1
  )
    throw new RangeError(
      "Background intensity must be finite and nonnegative, and blurriness must be in [0, 1].",
    );
  (defaults ??= new WeakMap()).set(
    root,
    Object.freeze({ intensity, blurriness }),
  );
}

/** Read the root's authored fallback levels for copying and serialization. */
export function getSceneBackgroundDefaults(
  root: Node,
): Readonly<Required<SceneBackgroundDefaults>> | undefined {
  return defaults?.get(root);
}

const names = {
  intensity: "fourBackgroundIntensity",
  blurriness: "fourBackgroundBlurriness",
  rotation: "fourBackgroundRotation",
} as const;

/** Live scene background intensity, blurriness and inverse orientation for surface shader graphs. */
export class ShaderBackgroundBindings {
  readonly #builder: ShaderGraphBuilder;
  readonly #identity = new Matrix4();
  readonly #matrix: number[] = [];
  constructor(builder: ShaderGraphBuilder) {
    if (builder.domain !== "surface")
      throw new RangeError(
        "Background draw bindings require a surface shader graph.",
      );
    this.#builder = builder;
  }

  /** Read a background property in the vertex or fragment shader. */
  read(member: keyof typeof names): ShaderExpression {
    return this.#builder.uniform(
      names[member],
      member === "rotation" ? "mat4" : "float",
    );
  }

  /** Attach this callback to a material's per-viewport draw hook to read the active render root. */
  readonly update = ({ scene, item }: ShaderDrawContext): void => {
    const flat = getSceneTextureBackground(scene);
    const cube = flat ? undefined : getCubeBackgroundSettings(scene);
    const fallback = getSceneBackgroundDefaults(scene);
    for (const { name } of item.material.reflection.uniforms) {
      if (name === names.intensity)
        item.material.setUniform(
          name,
          flat?.intensity ?? cube?.intensity ?? fallback?.intensity ?? 1,
        );
      else if (name === names.blurriness)
        item.material.setUniform(
          name,
          cube?.blurriness ?? fallback?.blurriness ?? 0,
        );
      else if (name === names.rotation) {
        const rotation = cube?.cameraMatrix(this.#identity) ?? this.#identity;
        item.material.setUniform(name, rotation.toArray(this.#matrix));
      }
    }
  };
}
