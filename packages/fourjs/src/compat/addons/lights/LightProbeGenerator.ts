import { SphericalHarmonics3, Vector3 } from "../../math.js";
import { LightProbe } from "../../lights.js";
import { Color } from "../../basic.js";
import { SRGBColorSpace } from "../../texture.js";

/** Pixel-bearing cube face accepted by {@link LightProbeGenerator.fromCubeTexture}. */
export interface CubeFaceImage {
  readonly width: number;
  readonly height: number;
  readonly data?: ArrayLike<number>;
  getContext?: (kind: "2d") => {
    getImageData(
      x: number,
      y: number,
      w: number,
      h: number,
    ): { data: ArrayLike<number> };
  } | null;
}

/** CubeTexture-compatible input for spherical harmonic light probe integration. */
export interface CubeTextureLike {
  readonly images: readonly CubeFaceImage[];
  readonly colorSpace?: string;
}

/** Renderer interface required by {@link LightProbeGenerator.fromCubeRenderTarget}. */
export interface CubePixelReader {
  readRenderTargetPixels(
    renderTarget: CubeRenderTargetLike,
    x: number,
    y: number,
    width: number,
    height: number,
    buffer: Uint8Array | Float32Array,
    activeCubeFaceIndex?: number,
  ): void;
}

/** CubeRenderTarget-compatible input for spherical harmonic light probe integration. */
export interface CubeRenderTargetLike {
  readonly width: number;
  readonly texture?: { readonly colorSpace?: string };
}

function areaElement(x: number, y: number): number {
  return Math.atan2(x * y, Math.sqrt(x * x + y * y + 1));
}

function texelSolidAngle(u: number, v: number, invSize: number): number {
  const x0 = u - invSize;
  const y0 = v - invSize;
  const x1 = u + invSize;
  const y1 = v + invSize;
  return (
    areaElement(x0, y0) -
    areaElement(x0, y1) -
    areaElement(x1, y0) +
    areaElement(x1, y1)
  );
}

function faceDirection(
  faceIndex: number,
  u: number,
  v: number,
  out: Vector3,
): Vector3 {
  switch (faceIndex) {
    case 0:
      return out.set(1, v, -u).normalize();
    case 1:
      return out.set(-1, v, u).normalize();
    case 2:
      return out.set(u, 1, -v).normalize();
    case 3:
      return out.set(u, -1, v).normalize();
    case 4:
      return out.set(u, v, 1).normalize();
    default:
      return out.set(-u, v, -1).normalize();
  }
}

interface HostCanvas {
  width: number;
  height: number;
  getContext(kind: "2d"): {
    drawImage(
      image: object,
      x: number,
      y: number,
      width: number,
      height: number,
    ): void;
    getImageData(
      x: number,
      y: number,
      width: number,
      height: number,
    ): { data: ArrayLike<number> };
  } | null;
}

interface HostDocument {
  createElement(tag: "canvas"): HostCanvas;
}

function srgbChannelToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function readFacePixels(face: CubeFaceImage): {
  data: ArrayLike<number>;
  width: number;
  height: number;
  isFloat: boolean;
} {
  const width = face.width;
  const height = face.height;
  if (face.data) {
    return {
      data: face.data,
      width,
      height,
      isFloat: face.data instanceof Float32Array,
    };
  }
  const existingCtx = face.getContext?.("2d");
  if (existingCtx) {
    return {
      data: existingCtx.getImageData(0, 0, width, height).data,
      width,
      height,
      isFloat: false,
    };
  }
  const hostDoc = (globalThis as { document?: HostDocument }).document;
  if (hostDoc && typeof hostDoc.createElement === "function") {
    const canvas = hostDoc.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.drawImage(face, 0, 0, width, height);
      return {
        data: ctx.getImageData(0, 0, width, height).data,
        width,
        height,
        isFloat: false,
      };
    }
  }
  throw new RangeError(
    "LightProbeGenerator requires readable pixel data on every cube face.",
  );
}

function accumulateFace(
  shCoefficients: readonly { x: number; y: number; z: number }[],
  data: ArrayLike<number>,
  width: number,
  height: number,
  faceIndex: number,
  isFloat: boolean,
  isSrgb: boolean,
  flipY: boolean,
): number {
  const color = new Color();
  const dir = new Vector3();
  const basis = new Float64Array(9);
  const invSize = 1 / width;
  const pixelSize = 2 / width;
  let totalWeight = 0;

  for (let row = 0; row < height; row++) {
    const vCoord = flipY
      ? -1 + (row + 0.5) * pixelSize
      : 1 - (row + 0.5) * pixelSize;
    for (let col = 0; col < width; col++) {
      const uCoord = -1 + (col + 0.5) * pixelSize;
      const offset = (row * width + col) * 4;
      const scale = isFloat ? 1 : 1 / 255;
      let r = data[offset] * scale;
      let g = data[offset + 1] * scale;
      let b = data[offset + 2] * scale;
      if (isSrgb) {
        r = srgbChannelToLinear(r);
        g = srgbChannelToLinear(g);
        b = srgbChannelToLinear(b);
      }
      color.setRGB(r, g, b);

      const weight = texelSolidAngle(uCoord, vCoord, invSize);
      totalWeight += weight;

      faceDirection(faceIndex, uCoord, vCoord, dir);
      SphericalHarmonics3.getBasisAt(dir, basis);

      for (let j = 0; j < 9; j++) {
        const w = basis[j] * weight;
        shCoefficients[j].x += color.r * w;
        shCoefficients[j].y += color.g * w;
        shCoefficients[j].z += color.b * w;
      }
    }
  }
  return totalWeight;
}

/** Projects a 6-face cube texture or cube render target into an L2 {@link LightProbe}. */
export class LightProbeGenerator {
  /** Integrates spherical harmonics irradiance from a cube texture's six faces. */
  static fromCubeTexture(cubeTexture: CubeTextureLike): LightProbe {
    const images = cubeTexture.images;
    if (!images || images.length < 6) {
      throw new RangeError(
        "LightProbeGenerator.fromCubeTexture requires 6 cube face images.",
      );
    }
    const sh = new SphericalHarmonics3();
    const isSrgb = cubeTexture.colorSpace === SRGBColorSpace;
    let totalWeight = 0;

    for (let faceIndex = 0; faceIndex < 6; faceIndex++) {
      const { data, width, height, isFloat } = readFacePixels(
        images[faceIndex],
      );
      totalWeight += accumulateFace(
        sh.coefficients,
        data,
        width,
        height,
        faceIndex,
        isFloat,
        isSrgb,
        false,
      );
    }

    if (totalWeight > 0) {
      const norm = (4 * Math.PI) / totalWeight;
      for (let j = 0; j < 9; j++) {
        sh.coefficients[j].multiplyScalar(norm);
      }
    }
    return new LightProbe(sh);
  }

  /** Reads pixels from a cube render target and integrates spherical harmonics irradiance. */
  static fromCubeRenderTarget(
    renderer: CubePixelReader,
    cubeRenderTarget: CubeRenderTargetLike,
  ): LightProbe {
    const size = cubeRenderTarget.width;
    if (!Number.isSafeInteger(size) || size < 1) {
      throw new RangeError(
        "LightProbeGenerator.fromCubeRenderTarget requires a positive integer width.",
      );
    }
    const sh = new SphericalHarmonics3();
    const isSrgb = cubeRenderTarget.texture?.colorSpace === SRGBColorSpace;
    const buffer = new Uint8Array(size * size * 4);
    let totalWeight = 0;

    for (let faceIndex = 0; faceIndex < 6; faceIndex++) {
      renderer.readRenderTargetPixels(
        cubeRenderTarget,
        0,
        0,
        size,
        size,
        buffer,
        faceIndex,
      );
      totalWeight += accumulateFace(
        sh.coefficients,
        buffer,
        size,
        size,
        faceIndex,
        false,
        isSrgb,
        true,
      );
    }

    if (totalWeight > 0) {
      const norm = (4 * Math.PI) / totalWeight;
      for (let j = 0; j < 9; j++) {
        sh.coefficients[j].multiplyScalar(norm);
      }
    }
    return new LightProbe(sh);
  }
}
