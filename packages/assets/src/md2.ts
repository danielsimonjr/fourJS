import { readBoundedBytes } from "./bounded-body.js";
import type { AssetLoader } from "./asset-manager.js";
import {
  meshLoaderSettings,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";
import { modelError } from "./model-package.js";
import { md2Normals } from "./md2-normals.js";

/** An indexed mesh with UV seams preserved and named packed keyframes in Y-up coordinates. */
export interface Md2Asset {
  readonly mode: "triangles";
  readonly indices: Uint32Array;
  readonly uvs: Float32Array;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly frameNames: readonly string[];
  readonly skins: readonly string[];
  /** Blends two absolute frame poses into caller-owned buffers parallel to positions and normals. */
  sample(
    first: number,
    second: number,
    weight: number,
    positions: Float32Array,
    normals: Float32Array,
  ): void;
}

function invalid(message: string): never {
  return modelError("md2", message);
}
function nameAt(data: Uint8Array, start: number, size: number) {
  let name = "";
  for (let i = start; i < start + size && data[i]; i++)
    name += String.fromCharCode(data[i]);
  return name;
}

type Md2Decoder = AssetLoader<Md2Asset> & {
  parse(file: ArrayBuffer): Md2Asset;
};

/** Decodes the Quake II MD2 version 8 format. Quantized frame data stays packed until sampled. */
export function createMd2Loader(options: MeshLoaderOptions = {}): Md2Decoder {
  const limits = meshLoaderSettings(options, "MD2");
  // The sampler retains the packed frame stream. A direct caller owns
  // its input and may edit or transfer it after parse() returns.
  const decoder = {
    read(file: ArrayBuffer): Md2Asset {
      const buffer = new Uint8Array(file),
        v = new DataView(file);
      if (file.byteLength < 68) invalid("Invalid MD2 file length.");
      const h = Array.from({ length: 17 }, (_, i) => v.getInt32(i * 4, true));
      const [
        magic,
        version,
        width,
        height,
        frameSize,
        skinCount,
        vertices,
        texCoords,
        triangles,
        commands,
        frames,
        skinOffset,
        uvOffset,
        faceOffset,
        frameOffset,
        commandOffset,
        fileEnd,
      ] = h;
      if (magic !== 844121161 || version !== 8 || fileEnd !== file.byteLength)
        invalid("Invalid MD2 signature, version or file length.");
      if (
        width <= 0 ||
        height <= 0 ||
        vertices <= 0 ||
        vertices > 65536 ||
        texCoords <= 0 ||
        texCoords > 65536 ||
        triangles <= 0 ||
        frames <= 0 ||
        skinCount < 0 ||
        commands < 0 ||
        frameSize < 40 + 4 * vertices
      )
        invalid("Invalid MD2 dimensions or frame size.");
      const ranges = [
        [skinOffset, skinCount * 64],
        [uvOffset, texCoords * 4],
        [faceOffset, triangles * 12],
        [frameOffset, frames * frameSize],
        [commandOffset, commands * 4],
      ];
      let last = 68;
      for (const [start, length] of ranges
        .filter(([, n]) => n > 0)
        .sort((a, b) => a[0] - b[0])) {
        if (
          start < last ||
          !Number.isSafeInteger(length) ||
          start + length > fileEnd
        )
          invalid("Overlapping or truncated MD2 sections.");
        last = start + length;
      }
      const fixed = triangles * 12 + frames * 64 + skinCount * 128;
      if (fixed > limits.maximumDecodedBytes)
        invalid("MD2 exceeds maximumDecodedBytes.");
      const indices = new Uint32Array(triangles * 3),
        seams = new Map<number, number>(),
        sources: number[] = [],
        coords: number[] = [];
      for (let face = 0; face < triangles; face++) {
        const at = faceOffset + face * 12;
        for (let corner = 0; corner < 3; corner++) {
          const vertex = v.getUint16(at + 2 * corner, true),
            uv = v.getUint16(at + 6 + 2 * corner, true);
          if (vertex >= vertices || uv >= texCoords)
            invalid("Invalid MD2 triangle index.");
          const key = vertex * 65536 + uv;
          let out = seams.get(key);
          if (out === undefined) {
            out = sources.length;
            if (fixed + (out + 1) * 64 > limits.maximumDecodedBytes)
              invalid("MD2 seam vertices exceed maximumDecodedBytes.");
            seams.set(key, out);
            sources.push(vertex);
            coords.push(
              v.getInt16(uvOffset + 4 * uv, true) / width,
              1 - v.getInt16(uvOffset + 4 * uv + 2, true) / height,
            );
          }
          indices[face * 3 + corner] = out;
        }
      }
      const transforms = new Float32Array(frames * 6),
        frameNames: string[] = [];
      for (let i = 0; i < frames; i++) {
        const at = frameOffset + i * frameSize;
        frameNames.push(nameAt(buffer, at + 24, 16));
        for (let axis = 0; axis < 6; axis++) {
          const value = v.getFloat32(at + 4 * axis, true);
          if (!Number.isFinite(value))
            invalid("Non-finite MD2 frame transform.");
          transforms[i * 6 + axis] = value;
        }
        for (let j = 0; j < vertices; j++) {
          const off = at + 40 + j * 4;
          if (buffer[off + 3] >= md2Normals.length)
            invalid("Invalid MD2 normal index.");
          for (let axis = 0; axis < 3; axis++)
            if (
              !Number.isFinite(
                Math.fround(
                  buffer[off + axis] * transforms[i * 6 + axis] +
                    transforms[i * 6 + 3 + axis],
                ),
              )
            )
              invalid("Unrepresentable MD2 vertex.");
        }
      }
      const positions = new Float32Array(sources.length * 3),
        normals = new Float32Array(positions.length);
      function sample(
        first: number,
        second: number,
        weight: number,
        out: Float32Array,
        directions: Float32Array,
      ) {
        if (
          !Number.isInteger(first) ||
          !Number.isInteger(second) ||
          first < 0 ||
          second < 0 ||
          first >= frames ||
          second >= frames ||
          !(weight >= 0 && weight <= 1) ||
          out.length !== positions.length ||
          directions.length !== out.length ||
          (out.buffer === directions.buffer &&
            Math.abs(out.byteOffset - directions.byteOffset) < out.byteLength)
        )
          throw new RangeError(
            "Invalid MD2 sample frames, weight or output buffers.",
          );
        const a = frameOffset + first * frameSize + 40,
          b = frameOffset + second * frameSize + 40,
          ta = first * 6,
          tb = second * 6;
        for (let i = 0; i < sources.length; i++) {
          const va = a + 4 * sources[i],
            vb = b + 4 * sources[i],
            na = md2Normals[buffer[va + 3]],
            nb = md2Normals[buffer[vb + 3]];
          for (let k = 0; k < 3; k++) {
            const axis = k === 0 ? 0 : 3 - k;
            const x =
                buffer[va + axis] * transforms[ta + axis] +
                transforms[ta + axis + 3],
              y =
                buffer[vb + axis] * transforms[tb + axis] +
                transforms[tb + axis + 3];
            out[i * 3 + k] = x + (y - x) * weight;
            directions[i * 3 + k] = na[axis] + (nb[axis] - na[axis]) * weight;
          }
          if (weight > 0 && weight < 1) {
            const offset = i * 3,
              length = Math.hypot(
                directions[offset],
                directions[offset + 1],
                directions[offset + 2],
              );
            if (length > 0)
              for (let k = 0; k < 3; k++) directions[offset + k] /= length;
            else
              for (let k = 0; k < 3; k++)
                directions[offset + k] = na[k === 0 ? 0 : 3 - k];
          }
        }
      }
      sample(0, 0, 0, positions, normals);
      return {
        mode: "triangles",
        indices,
        uvs: new Float32Array(coords),
        positions,
        normals,
        frameNames,
        skins: Array.from({ length: skinCount }, (_, i) =>
          nameAt(buffer, skinOffset + 64 * i, 64),
        ),
        sample,
      };
    },
  };
  return {
    name: "md2",
    async load(response) {
      return decoder.read(
        await readBoundedBytes(response, limits.maximumBytes, () =>
          invalid("Invalid MD2 file length."),
        ),
      );
    },
    parse(file) {
      if (file.byteLength > limits.maximumBytes)
        invalid("Invalid MD2 file length.");
      return decoder.read(file.slice(0));
    },
  };
}
