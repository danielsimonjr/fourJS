import { Texture as NativeTexture } from "@fourjs/render";
import { FloatType } from "../../constants.js";
import { RenderTarget } from "../../renderer.js";
import { Texture } from "../../texture.js";

/** Floating-point RGBA texture buffer used by {@link GPUComputationRenderer}. */
export type GPUComputationTexture = Texture & {
  readonly isDataTexture: true;
  image: { data: Float32Array; width: number; height: number };
  type: number;
};

/** Render target whose `texture` holds the float state of a computation. */
export type GPUComputationTarget = Omit<RenderTarget, "texture"> & {
  readonly texture: GPUComputationTexture;
};

/** Pixel kernel callback evaluated per texel by {@link GPUComputationRenderer.compute}. */
export type ComputationKernel = (
  x: number,
  y: number,
  width: number,
  height: number,
  readVariable: (
    name: string,
    sx: number,
    sy: number,
  ) => readonly [number, number, number, number],
  uniforms: Record<string, { value: unknown }>,
) => readonly [number, number, number, number];

/** Ping-pong state variable managed by {@link GPUComputationRenderer}. */
export interface GPUComputationVariable {
  readonly name: string;
  readonly initialValueTexture: GPUComputationTexture;
  readonly material: {
    uniforms: Record<string, { value: unknown }>;
    kernel: ComputationKernel | null;
    fragmentShader: string | null;
  };
  dependencies: GPUComputationVariable[];
  renderTargets: [GPUComputationTarget, GPUComputationTarget];
  wrapS: number | null;
  wrapT: number | null;
  minFilter: number | null;
  magFilter: number | null;
}

/** A texture whose native resource holds the float pixels of `image.data`. */
class FloatTexture extends Texture {
  readonly isDataTexture = true;
  #float?: NativeTexture;

  override get native(): NativeTexture {
    if (this.disposed) throw new Error("Cannot bind a disposed texture.");
    if (!this.#float) {
      const { data, width, height } = (this as unknown as GPUComputationTexture)
        .image;
      this.#float = new NativeTexture({
        width,
        height,
        format: "rgba32float",
        colorSpace: "linear",
        filter: "nearest",
        data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
      });
    }
    return this.#float;
  }

  /** Replaces the pixel storage; the native resource is rebuilt on next use. */
  resizeData(width: number, height: number): void {
    const image = (this as unknown as GPUComputationTexture).image;
    if (image.width === width && image.height === height) return;
    this.#float?.dispose();
    this.#float = undefined;
    image.width = width;
    image.height = height;
    image.data = new Float32Array(width * height * 4);
  }

  /** Publishes the pixels of `image.data` after a change. */
  override set needsUpdate(value: boolean) {
    super.needsUpdate = value;
    if (value) this.#float?.markDirty();
  }

  override dispose(): void {
    super.dispose();
    this.#float?.dispose();
  }
}

function makeFloatTexture(
  width: number,
  height: number,
  dataType: number,
): GPUComputationTexture {
  const texture = new FloatTexture() as unknown as GPUComputationTexture;
  Object.defineProperty(texture, "image", {
    value: { data: new Float32Array(width * height * 4), width, height },
    enumerable: true,
    configurable: true,
    writable: true,
  });
  texture.flipY = false;
  texture.type = dataType;
  return texture;
}

/**
 * Ping-pong floating-point texture computation helper matching the Three.js r187
 * `GPUComputationRenderer` API.
 *
 * Under accepted RFC 0012 (no arbitrary GLSL string compilation), supply a typed
 * {@link ComputationKernel} callback as the second argument to `addVariable` for
 * deterministic ping-pong evaluation; raw GLSL strings are recorded on
 * `variable.material.fragmentShader` without runtime compilation.
 */
export class GPUComputationRenderer {
  readonly sizeX: number;
  readonly sizeY: number;
  readonly renderer: unknown;
  readonly variables: GPUComputationVariable[] = [];
  #currentTextureIndex = 0;
  #dataType: number = FloatType;
  readonly #textures = new WeakMap<
    GPUComputationTarget,
    GPUComputationTexture
  >();

  constructor(sizeX: number, sizeY: number, renderer: unknown = null) {
    if (
      !Number.isSafeInteger(sizeX) ||
      sizeX < 1 ||
      !Number.isSafeInteger(sizeY) ||
      sizeY < 1
    ) {
      throw new RangeError(
        "GPUComputationRenderer dimensions must be positive integers.",
      );
    }
    this.sizeX = sizeX;
    this.sizeY = sizeY;
    this.renderer = renderer;
  }

  /** Sets the numeric storage type for created render targets. Only `FloatType` is supported. */
  setDataType(type: number): void {
    if (type !== FloatType)
      throw new Error(
        "GPUComputationRenderer: only FloatType storage is supported.",
      );
    this.#dataType = type;
  }

  /** Allocates an RGBA floating-point texture of size `(sizeX, sizeY)`. */
  createTexture(): GPUComputationTexture {
    return makeFloatTexture(this.sizeX, this.sizeY, this.#dataType);
  }

  /** Creates a ping-pong render target backed by a matching RGBA float buffer. */
  createRenderTarget(
    sizeX = this.sizeX,
    sizeY = this.sizeY,
  ): GPUComputationTarget {
    const rt = new RenderTarget(sizeX, sizeY);
    const tex = makeFloatTexture(sizeX, sizeY, this.#dataType);
    Object.defineProperty(rt, "texture", {
      value: tex,
      configurable: true,
      enumerable: true,
    });
    // The float texture is the storage of this target. Resize and release both.
    const resize = rt.setSize.bind(rt);
    const release = rt.dispose.bind(rt);
    rt.setSize = (width: number, height: number) => {
      resize(width, height);
      (tex as unknown as FloatTexture).resizeData(width, height);
    };
    rt.dispose = () => {
      release();
      tex.dispose();
    };
    const target = rt as unknown as GPUComputationTarget;
    this.#textures.set(target, tex);
    return target;
  }

  /** Registers a new ping-pong computation variable. */
  addVariable(
    variableName: string,
    computeShaderOrKernel: string | ComputationKernel,
    initialValueTexture: GPUComputationTexture,
  ): GPUComputationVariable {
    const rt0 = this.createRenderTarget();
    const rt1 = this.createRenderTarget();
    const variable: GPUComputationVariable = {
      name: variableName,
      initialValueTexture,
      material: {
        uniforms: Object.create(null) as Record<string, { value: unknown }>,
        kernel:
          typeof computeShaderOrKernel === "function"
            ? computeShaderOrKernel
            : null,
        fragmentShader:
          typeof computeShaderOrKernel === "string"
            ? computeShaderOrKernel
            : null,
      },
      dependencies: [],
      renderTargets: [rt0, rt1],
      wrapS: null,
      wrapT: null,
      minFilter: null,
      magFilter: null,
    };
    this.variables.push(variable);
    return variable;
  }

  /** Declares the input variables read by `variable` on each `compute()` pass. */
  setVariableDependencies(
    variable: GPUComputationVariable,
    dependencies: readonly GPUComputationVariable[] | null,
  ): void {
    variable.dependencies = dependencies ? [...dependencies] : [];
  }

  /** Copies texel data from `input` into `output`'s RGBA float buffer. */
  renderTexture(
    input: GPUComputationTexture,
    output: GPUComputationTarget,
  ): void {
    const texture = this.#textures.get(output);
    const src = input.image?.data;
    if (texture && src) {
      const dst = texture.image.data;
      dst.set(src.subarray(0, dst.length));
      texture.needsUpdate = true;
    }
  }

  /** Initializes all variable ping-pong targets from their initial value textures. Returns `null` on success. */
  init(): string | null {
    const source = this.variables.find((v) => !v.material.kernel);
    if (source)
      return `GPUComputationRenderer: variable "${source.name}" has a shader string, which is not compiled. Pass a ComputationKernel callback to addVariable().`;
    for (const variable of this.variables) {
      this.renderTexture(
        variable.initialValueTexture,
        variable.renderTargets[0],
      );
      this.renderTexture(
        variable.initialValueTexture,
        variable.renderTargets[1],
      );
      for (const dep of variable.dependencies) {
        variable.material.uniforms[dep.name] = {
          value: dep.renderTargets[this.#currentTextureIndex].texture,
        };
      }
    }
    return null;
  }

  /** Evaluates every variable's computation pass and flips the ping-pong index. */
  compute(): void {
    const currentIndex = this.#currentTextureIndex;
    const nextIndex = currentIndex === 0 ? 1 : 0;
    const byName = new Map(this.variables.map((v) => [v.name, v] as const));

    const readVariable = (
      name: string,
      sx: number,
      sy: number,
    ): readonly [number, number, number, number] => {
      const target = byName.get(name);
      const buf = target
        ? this.#textures.get(target.renderTargets[currentIndex])?.image.data
        : undefined;
      if (!buf) return [0, 0, 0, 0];
      const cx = Math.max(0, Math.min(this.sizeX - 1, Math.floor(sx)));
      const cy = Math.max(0, Math.min(this.sizeY - 1, Math.floor(sy)));
      const o = (cy * this.sizeX + cx) * 4;
      return [buf[o], buf[o + 1], buf[o + 2], buf[o + 3]];
    };

    for (const variable of this.variables) {
      for (const dep of variable.dependencies) {
        variable.material.uniforms[dep.name] = {
          value: dep.renderTargets[currentIndex].texture,
        };
      }
      const texture = this.#textures.get(variable.renderTargets[nextIndex]);
      if (!texture) continue;
      const dst = texture.image.data;
      if (variable.material.kernel) {
        for (let y = 0; y < this.sizeY; y++) {
          for (let x = 0; x < this.sizeX; x++) {
            const [r, g, b, a] = variable.material.kernel(
              x,
              y,
              this.sizeX,
              this.sizeY,
              readVariable,
              variable.material.uniforms,
            );
            const o = (y * this.sizeX + x) * 4;
            dst[o] = r;
            dst[o + 1] = g;
            dst[o + 2] = b;
            dst[o + 3] = a;
          }
        }
      } else {
        const src = this.#textures.get(variable.renderTargets[currentIndex]);
        if (src) dst.set(src.image.data);
      }
      texture.needsUpdate = true;
    }

    this.#currentTextureIndex = nextIndex;
  }

  /** Returns the render target containing the most recently computed frame. */
  getCurrentRenderTarget(
    variable: GPUComputationVariable,
  ): GPUComputationTarget {
    return variable.renderTargets[this.#currentTextureIndex];
  }

  /** Returns the alternate ping-pong render target. */
  getAlternateRenderTarget(
    variable: GPUComputationVariable,
  ): GPUComputationTarget {
    return variable.renderTargets[this.#currentTextureIndex === 0 ? 1 : 0];
  }

  /** Disposes all ping-pong render targets owned by this computation renderer. */
  dispose(): void {
    for (const variable of this.variables) {
      for (const target of variable.renderTargets) {
        target.dispose();
        this.#textures.get(target)?.dispose();
      }
    }
    this.variables.length = 0;
  }
}
