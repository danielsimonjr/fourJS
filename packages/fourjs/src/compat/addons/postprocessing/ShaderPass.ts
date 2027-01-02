import { FourError } from "@fourjs/core";
import {
  RenderTarget as NativeRenderTarget,
  type EffectRenderPass,
  type RenderTargetTexture,
  type ScreenEffect,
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

/** Detects a descriptor that carries GLSL program source. */
function hasProgramSource(shader: unknown): boolean {
  return (
    typeof shader === "object" &&
    shader !== null &&
    ("vertexShader" in shader || "fragmentShader" in shader)
  );
}

/** Finds the native target of a write buffer. `null` selects the canvas. */
function resolveWriteTarget(
  buffer: ShaderPassBufferLike | NativeRenderTarget | null,
): NativeRenderTarget | undefined {
  if (buffer === null) return undefined;
  if (buffer instanceof NativeRenderTarget) return buffer;
  if (buffer.native) return buffer.native;
  throw new TypeError(
    "ShaderPass writeBuffer must be a render target. Pass null or set renderToScreen to draw to the canvas.",
  );
}

/** Renderer accepted by {@link ShaderPass.render}. */
export interface ShaderPassRendererLike {
  readonly native?: {
    renderEffect?(pass: EffectRenderPass): void;
  };
  clear?(): void;
  getRenderTarget?(): unknown;
  /** Selects the target of {@link clear}. `null` selects the canvas. */
  setRenderTarget?(target: never): void;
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
  /**
   * Clears the write buffer before the draw. It needs a renderer with `setRenderTarget()`. The
   * effect replaces every pixel, so a screen draw and a native write target need no clear.
   */
  clear = false;
  renderToScreen = false;
  readonly textureID: string;
  readonly name: string;
  readonly uniforms: CompatUniformMap;
  readonly material: ShaderPassMaterialLike;

  readonly #builder: TypedShaderEffectBuilder;
  readonly #ownedValues: { dispose(): void }[] = [];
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
            reason: hasProgramSource(shader)
              ? "glsl-program-source"
              : "untyped-shader-descriptor",
            entry: "ShaderPass",
          },
        },
      );
    }

    this.textureID = textureID;
    this.name = shader.name;
    this.uniforms = cloneUniforms(shader.uniforms);
    this.#builder = shader[TYPED_SHADER_EFFECT_BUILDER];
    for (const [key, { value }] of Object.entries(this.uniforms)) {
      if (
        value !== shader.uniforms[key]?.value &&
        typeof value === "object" &&
        value !== null &&
        "dispose" in value &&
        typeof value.dispose === "function"
      ) {
        this.#ownedValues.push(value as { dispose(): void });
      }
    }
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
      textureID: this.textureID,
      toneMapping: context?.toneMapping,
      toneMappingExposure: context?.toneMappingExposure,
    });
  }

  /**
   * Builds a native `@fourjs/render` {@link EffectRenderPass}. The pass is not
   * validated. An output-transform shader needs an sRGB `target` or none.
   */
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
    writeBuffer: ShaderPassBufferLike | NativeRenderTarget | null,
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

    const target = this.renderToScreen
      ? undefined
      : resolveWriteTarget(writeBuffer);
    const pass = this.toEffectPass(source, target);
    if (
      this.clear &&
      !this.renderToScreen &&
      !(writeBuffer instanceof NativeRenderTarget) &&
      renderer.clear &&
      renderer.setRenderTarget
    ) {
      const bound = renderer.getRenderTarget?.() ?? null;
      renderer.setRenderTarget(writeBuffer as never);
      try {
        renderer.clear();
      } finally {
        renderer.setRenderTarget(bound as never);
      }
    }
    if (typeof renderer.native?.renderEffect === "function") {
      renderer.native.renderEffect(pass);
    } else if (typeof renderer.renderEffect === "function") {
      renderer.renderEffect(pass);
    }
  }

  /** Frees the textures this pass cloned. Later renders are no-ops. */
  dispose(): void {
    if (this.#disposed) return;
    for (const value of this.#ownedValues) value.dispose();
    this.#disposed = true;
  }
}
