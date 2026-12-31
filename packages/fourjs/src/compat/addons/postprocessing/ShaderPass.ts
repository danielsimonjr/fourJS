import { FourError } from "@fourjs/core";
import type {
  EffectRenderPass,
  RenderTarget as NativeRenderTarget,
  RenderTargetTexture,
  ScreenEffect,
} from "@fourjs/render";
import {
  TYPED_SHADER_EFFECT_BUILDER,
  cloneUniforms,
  isTypedShaderDescriptor,
  resolveRenderTargetTexture,
  type CompatShaderBuildContext,
  type CompatUniformMap,
  type TypedShaderEffectBuilder,
} from "../shaders/typed-shader-descriptor.js";

/** Render target buffer accepted by {@link ShaderPass.render}. */
export interface ShaderPassBufferLike {
  readonly width?: number;
  readonly height?: number;
  readonly texture?: unknown;
  readonly native?: NativeRenderTarget;
}

/** Renderer accepted by {@link ShaderPass.render}. */
export interface ShaderPassRendererLike {
  readonly native?: {
    renderEffect?(pass: EffectRenderPass): void;
  };
  clear?(): void;
  renderEffect?(pass: EffectRenderPass): void;
}

/** Material handle exposed on {@link ShaderPass.material}. */
export interface ShaderPassMaterialLike {
  readonly name: string;
  readonly uniforms: CompatUniformMap;
  dispose(): void;
}

/**
 * Compatibility `ShaderPass` backed by `@fourjs/render`'s closed screen-effect
 * IR. Accepts any fourJS typed descriptor from `three/addons/shaders/*` and
 * refuses arbitrary raw GLSL shader source strings with
 * `FourError("UNTRUSTED_INPUT_REJECTED")` per RFC 0012.
 */
export class ShaderPass {
  readonly isPass = true;
  enabled = true;
  needsSwap = true;
  clear = false;
  renderToScreen = false;
  readonly textureID: string;
  readonly name: string;
  readonly uniforms: CompatUniformMap;
  readonly material: ShaderPassMaterialLike;

  readonly #builder: TypedShaderEffectBuilder;
  #width = 1;
  #height = 1;
  #disposed = false;

  constructor(shader: unknown, textureID = "tDiffuse") {
    if (!isTypedShaderDescriptor(shader)) {
      throw new FourError(
        "UNTRUSTED_INPUT_REJECTED",
        "ShaderPass only accepts typed fourJS screen shader descriptors; arbitrary GLSL shader source strings are unsupported under RFC 0012.",
        {
          context: {
            reason: "glsl-program-source",
            entry: "ShaderPass",
          },
        },
      );
    }

    this.textureID = textureID;
    this.name = shader.name;
    this.uniforms = cloneUniforms(shader.uniforms);
    this.#builder = shader[TYPED_SHADER_EFFECT_BUILDER];
    this.material = {
      name: shader.name,
      uniforms: this.uniforms,
      dispose: () => {
        this.dispose();
      },
    };
  }

  /** Updates the logical pass resolution used by resolution-sensitive effects. */
  setSize(width: number, height: number): void {
    if (Number.isFinite(width) && width > 0) this.#width = Math.round(width);
    if (Number.isFinite(height) && height > 0) {
      this.#height = Math.round(height);
    }
  }

  /** Builds the native `@fourjs/render` screen effect from current live uniforms. */
  toNativeEffect(context?: Partial<CompatShaderBuildContext>): ScreenEffect {
    return this.#builder(this.uniforms, {
      width: context?.width ?? this.#width,
      height: context?.height ?? this.#height,
      toneMapping: context?.toneMapping,
      toneMappingExposure: context?.toneMappingExposure,
    });
  }

  /** Builds a validated-ready native `@fourjs/render` {@link EffectRenderPass}. */
  toEffectPass(
    source: RenderTargetTexture,
    target?: NativeRenderTarget,
    context?: Partial<CompatShaderBuildContext>,
  ): EffectRenderPass {
    return {
      kind: "effect",
      source,
      effect: this.toNativeEffect(context),
      ...(target !== undefined ? { target } : {}),
    };
  }

  /** Executes the pass against `readBuffer` and `writeBuffer` on a compatible renderer. */
  render(
    renderer: ShaderPassRendererLike,
    writeBuffer: ShaderPassBufferLike | null,
    readBuffer: ShaderPassBufferLike | null,
    _deltaTime?: number,
    _maskActive?: boolean,
  ): void {
    if (!this.enabled || this.#disposed) return;

    if (readBuffer && this.uniforms[this.textureID] !== undefined) {
      this.uniforms[this.textureID].value = readBuffer.texture ?? null;
    }

    const width = readBuffer?.width ?? writeBuffer?.width ?? this.#width;
    const height = readBuffer?.height ?? writeBuffer?.height ?? this.#height;
    if (width > 0 && height > 0) {
      this.#width = Math.round(width);
      this.#height = Math.round(height);
    }

    const source = resolveRenderTargetTexture(
      readBuffer?.texture ?? this.uniforms[this.textureID]?.value,
    );
    if (!source) return;

    if (this.clear && typeof renderer.clear === "function") {
      renderer.clear();
    }

    const target = this.renderToScreen ? undefined : writeBuffer?.native;
    const pass = this.toEffectPass(source, target);
    if (typeof renderer.native?.renderEffect === "function") {
      renderer.native.renderEffect(pass);
    } else if (typeof renderer.renderEffect === "function") {
      renderer.renderEffect(pass);
    }
  }

  /** Marks this pass as disposed so subsequent renders become no-ops. */
  dispose(): void {
    this.#disposed = true;
  }
}
