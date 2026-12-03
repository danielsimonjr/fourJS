/**
 * The r187 lighting-node and shadow-node constructor mirror. `lights()` builds
 * a `LightsNode` over an explicit array of scene lights; `shaderLightingContext()`
 * evaluates it the way r187's `LightingContextNode` and `LightsNode.setup` do,
 * with the material-lighting contributions of the `ShaderLightingNode` family
 * and a `LightingModel`-shaped model. `shaderShadowNode()` is the bound light's
 * shadow-visibility node, mirroring r187's `shadow(light, shadow)` and
 * `pointShadow(light, shadow)` factories. Lights bind through
 * `ShaderLightBindings`, whose `update` attaches to the material's draw hook.
 */

import type {
  ShaderExpression,
  ShaderGraphBuilder,
  ShaderOperand,
} from "@fourjs/materials";
import { ShaderLightBindings, type ShaderBoundLight } from "./shader-light.js";

/** One mutable reflected-light term with r187's `addAssign` and `mulAssign` updates. */
export interface ShaderLightTerm {
  /** The value produced by every update so far. */
  get value(): ShaderExpression;
  /** Adds an operand, mirroring r187's `addAssign`. */
  add(operand: ShaderOperand): void;
  /** Multiplies the accumulated value, mirroring r187's `mulAssign`. */
  multiply(operand: ShaderOperand): void;
}

/** The four accumulated light terms a lighting model writes (r187's `reflectedLight`). */
export interface ShaderReflectedLight {
  readonly directDiffuse: ShaderLightTerm;
  readonly directSpecular: ShaderLightTerm;
  readonly indirectDiffuse: ShaderLightTerm;
  readonly indirectSpecular: ShaderLightTerm;
}

/** The context values a lighting model's indirect term reads (r187's lighting `builder.context`). */
export interface ShaderLightingContextValues {
  /** Accumulated irradiance; {@link ShaderIrradianceNode} contributions add here. */
  readonly irradiance: ShaderLightTerm;
  /** Ambient occlusion, starting at one; {@link ShaderAONode} contributions multiply here. */
  readonly ambientOcclusion: ShaderLightTerm;
  readonly reflectedLight: ShaderReflectedLight;
}

/** Per-light data a model's direct term receives, mirroring r187's `lightingModel.direct` input. */
export interface ShaderDirectLightInput {
  /** Linear RGB radiance: the light's emitted color times its distance falloff. */
  readonly lightColor: ShaderExpression;
  /** Unit vector from the shaded fragment toward the light, in world space. */
  readonly lightDirection: ShaderExpression;
  readonly reflectedLight: ShaderReflectedLight;
}

/**
 * Mirror of r187's `LightingModel` hooks for an authored surface graph. The
 * direct term runs once per light of the {@link LightsNode} array, in
 * `LightsNode.setupLightsNode` id order; the indirect term runs once after
 * every light and material lighting have been applied, matching
 * `LightingModel.start`.
 */
export interface ShaderLightingModel {
  direct(input: ShaderDirectLightInput): void;
  indirect?(context: ShaderLightingContextValues): void;
}

/**
 * Mirror of r187's `LightingNode` contract surface: a material lighting
 * contribution applied to a lighting context before the model runs.
 */
export interface ShaderMaterialLighting {
  /** Monotonic id; matches r187's `Node.id` ordering in `LightsNode.setupLightsNode`. */
  readonly id?: number;
  apply(context: ShaderLightingContextValues): void;
}

let nextShaderLightingNodeId = 0;

/**
 * Mirror of r187's `LightingNode`: a material lighting contribution applied to
 * a lighting context before the model runs. The r187 base node declares a
 * `vec3` output, is accepted wherever light nodes are built, never caches, and
 * contributes nothing on its own; the mirror's base class applies nothing, and
 * the concrete contributions below override `apply`.
 */
export class ShaderLightingNode implements ShaderMaterialLighting {
  readonly id = nextShaderLightingNodeId++;

  apply(_context: ShaderLightingContextValues): void {}
}

/**
 * Mirror of r187's `AONode`: multiplies the context's ambient occlusion by one
 * node. r187 defaults the constructor argument to `null` and then multiplies
 * the context by it; fourJS refuses the missing operand (§85) instead of
 * building a graph that cannot compile.
 */
export class ShaderAONode extends ShaderLightingNode {
  readonly #aoNode: ShaderOperand;

  /** Constructs the ambient-occlusion contribution from one operand. */
  constructor(aoNode: ShaderOperand) {
    super();
    if (aoNode == null) {
      throw new RangeError(
        "An ambient-occlusion contribution requires an operand.",
      );
    }
    this.#aoNode = aoNode;
  }

  override apply({ ambientOcclusion }: ShaderLightingContextValues): void {
    ambientOcclusion.multiply(this.#aoNode);
  }
}

/** Mirror of r187's `IrradianceNode`: adds one node to the context's irradiance. */
export class ShaderIrradianceNode extends ShaderLightingNode {
  readonly #node: ShaderOperand;

  /** Constructs the irradiance contribution from one operand, as r187's constructor requires. */
  constructor(node: ShaderOperand) {
    super();
    if (node == null) {
      throw new RangeError("An irradiance contribution requires an operand.");
    }
    this.#node = node;
  }

  override apply({ irradiance }: ShaderLightingContextValues): void {
    irradiance.add(this.#node);
  }
}

/**
 * Mirror of r187's `LightsNode`: an explicit array of scene lights. The fourJS
 * engine collects a scene's lights into packed arrays; this node is the
 * authoring-side list an application hands to
 * {@link shaderLightingContext} when the shaded graph must evaluate exactly
 * those lights. Evaluation follows r187's `sortLights` (ascending numeric
 * id), not the array's authored order.
 */
export class LightsNode {
  #lights: readonly ShaderBoundLight[];

  /** Constructs the node over an explicit array, defaulting to no lights. */
  constructor(lights: readonly ShaderBoundLight[] = []) {
    this.#lights = lights;
  }

  /** Configures the node with an array of lights, mirroring r187's chainable `setLights`. */
  setLights(lights: readonly ShaderBoundLight[]): this {
    this.#lights = lights;
    return this;
  }

  /** The configured array, in the order the graph evaluates it. */
  getLights(): readonly ShaderBoundLight[] {
    return this.#lights;
  }

  /** Whether the array holds any light. */
  get hasLights(): boolean {
    return this.#lights.length > 0;
  }
}

/**
 * Mirror of r187's `lights` factory: constructs a {@link LightsNode} and
 * configures it with the given array. The argument defaults to an empty array,
 * as r187's does.
 */
export function lights(list: readonly ShaderBoundLight[] = []): LightsNode {
  return new LightsNode().setLights(list);
}

/** The result of authoring a lighting context: the outgoing light and its light bindings. */
export interface ShaderLightingContext {
  /** The outgoing light: total diffuse (with the backdrop blended) plus the specular terms. */
  readonly outgoing: ShaderExpression;
  /** One binding per light of the node's array, in array order; attach each `update` to the draw hook. */
  readonly bindings: readonly ShaderLightBindings[];
}

/**
 * Mirror of r187's `lightingContext` factory and of the `LightsNode.setup`
 * evaluation it drives. Builds the context — zero irradiance, unit ambient
 * occlusion and four zero reflected-light terms — then walks the concatenated
 * `sortLights([ ...materialLightings, ...builtinLights ])` list the way
 * r187's `LightsNode.setupLightsNode` does (ascending numeric id; a tie keeps
 * the material lighting ahead of a light, because the concat puts materials
 * first and the sort is stable), evaluates every light the way r187's
 * `PointLightNode` does (its `directPointLight` color and
 * `getDistanceAttenuation` falloff, already credited against r187), runs the
 * model's direct and indirect terms, and blends the backdrop into the total
 * diffuse exactly as `LightsNode.setup` does: a backdrop without an alpha
 * replaces the total diffuse, and an alpha mixes it over the total diffuse.
 *
 * The bound light colors use the engine's packed native diffuse units — the
 * light's color times its intensity, three.js intensity over π — so the mirror
 * multiplies by π to hand the model r187's radiance units.
 *
 * @param builder - A surface-domain graph builder.
 * @param lightsNode - The explicit light list to evaluate.
 * @param model - The lighting model, or `null` for a context no model runs in.
 * @param materialLightings - AO and irradiance contributions. Sorted with the
 *   lights by numeric id, matching r187's `sortLights`.
 * @param backdropNode - A vec3 backdrop replacing or blending over the total diffuse.
 * @param backdropAlphaNode - A float mixing the backdrop over the total diffuse.
 * @throws RangeError when the backdrop operands have the wrong types, or when
 *   a directional light in the list is asked for a range or decay.
 */
export function shaderLightingContext(
  builder: ShaderGraphBuilder,
  lightsNode: LightsNode,
  model: ShaderLightingModel | null = null,
  materialLightings: readonly ShaderMaterialLighting[] = [],
  backdropNode: ShaderOperand | null = null,
  backdropAlphaNode: ShaderOperand | null = null,
): ShaderLightingContext {
  const zero3 = builder.vec3(0, 0, 0);
  const one = builder.constant(1);
  const reflectedLight: ShaderReflectedLight = {
    directDiffuse: createLightTerm(zero3),
    directSpecular: createLightTerm(zero3),
    indirectDiffuse: createLightTerm(zero3),
    indirectSpecular: createLightTerm(zero3),
  };
  const context: ShaderLightingContextValues = {
    irradiance: createLightTerm(zero3),
    ambientOcclusion: createLightTerm(one),
    reflectedLight,
  };
  const sceneLights = lightsNode.getLights();
  // Bindings stay in array order so `fourLightN_*` slots match `getLights()`.
  // Evaluation walks the r187 concatenated list sorted by numeric id.
  const bindings: ShaderLightBindings[] = sceneLights.map(
    (light) => new ShaderLightBindings(builder, light),
  );
  const position =
    sceneLights.length === 0
      ? null
      : builder
          .modelMatrix()
          .multiply(builder.vec4(builder.attribute("position"), 1))
          .swizzle("xyz");
  type SetupItem =
    | { kind: "material"; id: number; lighting: ShaderMaterialLighting }
    | { kind: "light"; id: number; binding: ShaderLightBindings };
  const setupItems: SetupItem[] = [
    ...materialLightings.map((lighting) => ({
      kind: "material" as const,
      id: lighting.id ?? 0,
      lighting,
    })),
    ...bindings.map((binding, index) => ({
      kind: "light" as const,
      id: numericLightId(sceneLights[index]),
      binding,
    })),
  ];
  setupItems.sort((a, b) => a.id - b.id);
  for (const item of setupItems) {
    if (item.kind === "material") {
      item.lighting.apply(context);
      continue;
    }
    const binding = item.binding;
    const delta = binding.read("position").subtract(position!);
    const distance = delta.length();
    // r187's `directPointLight` calls `lightVector.normalize()`; when the
    // vector is zero-length, the shader direction is undefined, so the mirror
    // divides by one instead of producing NaN.
    const lightDirection = delta.divide(
      distance.compare("==", 0).choose(builder.constant(1), distance),
    );
    // r187's `getDistanceAttenuation` (Frostbite equation 26): the inverse
    // `max(distance^decay, 0.01)` falloff, windowed by the squared smooth
    // range cutoff when the light has one.
    const falloff = distance.pow(binding.read("decay")).max(0.01).reciprocal();
    const range = binding.read("range");
    const attenuation = range
      .compare(">", 0)
      .choose(
        falloff.multiply(
          distance.divide(range).fourthPower().oneMinus().clamp().square(),
        ),
        falloff,
      );
    const lightColor = binding
      .read("color")
      .multiply(Math.PI)
      .multiply(attenuation);
    model?.direct({ lightColor, lightDirection, reflectedLight });
  }
  model?.indirect?.(context);

  let totalDiffuse = reflectedLight.directDiffuse.value.add(
    reflectedLight.indirectDiffuse.value,
  );
  if (backdropNode !== null) {
    const backdrop = builder.expression(backdropNode);
    if (builder.typeOf(backdrop) !== "vec3")
      throw new RangeError("A lighting-context backdrop must be a vec3.");
    if (backdropAlphaNode === null) {
      totalDiffuse = backdrop;
    } else {
      const alpha = builder.expression(backdropAlphaNode);
      if (builder.typeOf(alpha) !== "float")
        throw new RangeError(
          "A lighting-context backdrop alpha must be a float.",
        );
      totalDiffuse = totalDiffuse.mix(backdrop, alpha);
    }
  }
  const outgoing = totalDiffuse
    .add(reflectedLight.directSpecular.value)
    .add(reflectedLight.indirectSpecular.value);
  return { outgoing, bindings };
}

/** r187 `Object3D.id` analogue: the decimal suffix of a generated `node-N` id. */
const ENGINE_NODE_ID = /^node-(\d+)$/;

function numericLightId(light: ShaderBoundLight): number {
  const match = ENGINE_NODE_ID.exec(light.id);
  return match === null ? 0 : Number(match[1]);
}

/** Builds one mutable term over the builder's snapshot-preserving locals. */
function createLightTerm(initial: ShaderExpression): ShaderLightTerm {
  let value = initial;
  return {
    get value() {
      return value;
    },
    add(operand) {
      value = value.add(operand);
    },
    multiply(operand) {
      value = value.multiply(operand);
    },
  };
}

/** Options for the shadow-node mirror. */
export interface ShaderShadowNodeOptions {
  /**
   * World-space lookup position. The default is the fragment's world position,
   * mirroring r187's `shadowPositionWorld` default; r187 replaces it through a
   * material's `receivedShadowPositionNode`.
   */
  position?: ShaderOperand;
  /** World-space shading normal; the default is the transformed vertex normal. */
  normal?: ShaderOperand;
}

/**
 * Mirror of r187's `shadow(light, shadow)` and `pointShadow(light, shadow)`
 * factories at the graph level: the bound light's shadow-visibility node. The
 * binding pairs the light with its shadow record exactly as the r187
 * constructors pair their light-first and shadow-second arguments, and the
 * engine evaluates the visibility from its own shadow map — six cube faces for
 * a point light, the cascade set for a directional. Unlike r187's crisp
 * `radius = 0` compare, the engine's punctual visibility applies its own tile
 * tap filter, so comparisons sample away from shadow edges.
 *
 * @param builder - A surface-domain graph builder.
 * @param binding - The light binding whose shadow slot supplies the visibility.
 * @param options - Explicit lookup position and normal operands.
 */
export function shaderShadowNode(
  builder: ShaderGraphBuilder,
  binding: ShaderLightBindings,
  options: ShaderShadowNodeOptions = {},
): ShaderExpression {
  const position =
    options.position ??
    builder
      .modelMatrix()
      .multiply(builder.vec4(builder.attribute("position"), 1))
      .swizzle("xyz");
  const normal =
    options.normal ??
    builder
      .attribute("normal")
      .transformDirection(builder.modelMatrix())
      .normalize();
  return builder.lightShadow(binding.read("shadowSlot"), position, normal);
}
