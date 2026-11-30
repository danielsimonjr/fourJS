import {
  analyzeShaderGraph,
  ShaderGraphBuilder,
  type ShaderGraph,
} from "@fourjs/materials";
import {
  type EffectRenderPass,
  type GraphEffect,
  type ScreenEffectRenderer,
  validateEffectRenderPass,
} from "./effect-pass.js";
import { RenderTarget, type RenderTargetTexture } from "./render-target.js";
import type { Texture } from "./texture.js";

/** A screen-domain kernel and its initial RGBA texels. Named samplers read other variables; source reads this variable. */
export interface TextureVariable {
  readonly name: string;
  readonly kernel: ShaderGraph;
  readonly initial: Texture | RenderTargetTexture;
  readonly uniforms?: GraphEffect["uniforms"];
}
interface Variable {
  definition: TextureVariable;
  targets: readonly [RenderTarget, RenderTarget];
  dependencies: string[];
  passes: EffectRenderPass[];
}
let seed: ShaderGraph | undefined;
function seedGraph() {
  const g = new ShaderGraphBuilder("screen");
  g.output.color = g.sampler("initial");
  return g.graph();
}

/** Synchronous GPU texture variables. Each kernel reads the last committed generation, including across cycles. */
export class TextureComputation {
  private readonly variables = new Map<string, Variable>();
  private index: 0 | 1 = 0;
  private ready = false;
  private disposed = false;
  private renderer?: ScreenEffectRenderer;
  constructor(
    width: number,
    height: number,
    definitions: readonly TextureVariable[],
  ) {
    if (!definitions.length)
      throw new RangeError(
        "A texture computation needs at least one variable.",
      );
    const names = new Set(definitions.map((d) => d.name));
    if (
      names.size !== definitions.length ||
      [...names].some(
        (name) => !/^[A-Za-z_]\w*$/.test(name) || name === "source",
      )
    )
      throw new RangeError(
        "Expected unique shader sampler names other than source.",
      );
    try {
      for (const definition of definitions) {
        if (definition.kernel.domain !== "screen")
          throw new TypeError("Texture kernels require a screen graph.");
        const dependencies = analyzeShaderGraph(definition.kernel)
          .reflection.textures.map((t) => t.name)
          .filter((name) => name !== "source");
        for (const name of dependencies)
          if (!names.has(name))
            throw new Error("Unknown texture variable: " + name);
        const options = {
          width,
          height,
          format: "rgba16float" as const,
          filter: "nearest" as const,
          depth: false,
        };
        this.variables.set(definition.name, {
          definition,
          dependencies,
          targets: [new RenderTarget(options), new RenderTarget(options)],
          passes: [],
        });
      }
      for (const v of this.variables.values()) {
        for (const generation of [0, 1] as const) {
          const textures = Object.fromEntries(
            v.dependencies.map((name) => [
              name,
              this.variables.get(name)!.targets[generation].colorTexture,
            ]),
          );
          const pass: EffectRenderPass = {
            kind: "effect",
            source: v.targets[generation].colorTexture,
            target: v.targets[1 - generation],
            effect: {
              kind: "graph",
              graph: v.definition.kernel,
              uniforms: v.definition.uniforms,
              textures,
            },
          };
          validateEffectRenderPass(pass);
          v.passes.push(pass);
        }
      }
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  /** Seeds both targets. Call again after resetting the device or to restart from the initial textures. */
  initialize(renderer: ScreenEffectRenderer): void {
    if (this.disposed) throw new Error("Texture computation is disposed.");
    this.ready = false;
    for (const v of this.variables.values()) {
      const input = v.definition.initial;
      if (
        "renderTarget" in input ? input.renderTarget.disposed : input.disposed
      )
        throw new Error("Initial texture is disposed.");
      for (const target of v.targets) {
        const other = v.targets[target === v.targets[0] ? 1 : 0];
        const pass: EffectRenderPass = {
          kind: "effect",
          source: other.colorTexture,
          target,
          effect: {
            kind: "graph",
            graph: (seed ??= seedGraph()),
            textures: { initial: input },
          },
        };
        validateEffectRenderPass(pass);
        renderer.renderEffect(pass);
      }
    }
    this.index = 0;
    this.ready = true;
    this.renderer = renderer;
  }

  /** Runs all kernels and publishes their outputs together. A failed step leaves current targets intact. */
  compute(renderer: ScreenEffectRenderer): void {
    if (!this.ready || renderer !== this.renderer) this.initialize(renderer);
    for (const v of this.variables.values())
      renderer.renderEffect(v.passes[this.index]);
    this.index = this.index === 0 ? 1 : 0;
  }
  /** Current result, or the alternate buffer containing the prior step. Both are borrowed. */
  target(name: string, alternate = false): RenderTarget {
    const variable = this.variables.get(name);
    if (!this.ready || !variable)
      throw new Error("Expected an initialized texture variable: " + name);
    return variable.targets[alternate ? 1 - this.index : this.index];
  }
  /** Releases the ping-pong targets. Initial textures remain caller-owned. */
  dispose(): void {
    for (const v of this.variables.values())
      for (const target of v.targets) target.dispose();
    this.variables.clear();
    this.ready = false;
    this.disposed = true;
    this.renderer = undefined;
  }
}
