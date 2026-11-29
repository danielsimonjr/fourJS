import { FourError } from "@fourjs/core";
import { DEFAULT_MAXIMUM_BYTES, type AssetLoader } from "./asset-manager.js";
import {
  resolveGlobalTextDecoder,
  type TextDecodeLike,
} from "./content-hash.js";

/** A named, contiguous range of vertices from one ASCII STL solid. */
export interface StlSolid {
  readonly name: string;
  readonly firstVertex: number;
  readonly vertexCount: number;
}

/** Indexless triangle streams accepted directly by the native BufferGeometry constructor. */
export interface StlAsset {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  /** Linear RGB and straight alpha from Materialise Magics binary colors. */
  readonly colors?: Float32Array;
  /** Nonempty named or unnamed ASCII solids in file order; empty for binary STL. */
  readonly solids: readonly StlSolid[];
}

/** Independent limits on encoded input and decoded attribute arrays. */
export interface StlLoaderOptions {
  /** Maximum bytes of STL input. Defaults to 64 MiB. */
  readonly maximumBytes?: number;
  /** Maximum total bytes of positions, normals and colors. Defaults to 64 MiB. */
  readonly maximumDecodedBytes?: number;
  /** Optional replacement for the runtime UTF-8 decoder on ASCII STL loads. */
  readonly decodeText?: TextDecodeLike;
}

/** Constructs the §96 rejection for malformed or oversized STL input. */
function invalidStl(reason: string): FourError {
  return new FourError("UNTRUSTED_INPUT_REJECTED", reason, {
    context: { loader: "stl" },
  });
}

/** Allocates output only after the complete facet count fits the decoded-byte limit. */
function allocateStreams(
  facets: number,
  colored: boolean,
  limit: number,
  solids: StlSolid[],
): StlAsset {
  const vertices = facets * 3;
  if (vertices * (colored ? 40 : 24) > limit)
    throw invalidStl("STL attribute streams exceed maximumDecodedBytes.");
  return {
    positions: new Float32Array(vertices * 3),
    normals: new Float32Array(vertices * 3),
    ...(colored ? { colors: new Float32Array(vertices * 4) } : {}),
    solids,
  };
}

/** Converts an encoded Magics channel to linear light. */
function linearChannel(value: number): number {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

/** Reads 50-byte little-endian facet records after their exact total size has been verified. */
function binaryStl(view: DataView, count: number, limit: number): StlAsset {
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  const marker = [67, 79, 76, 79, 82, 61]; // COLOR=
  let colorOffset = -1;
  for (let i = 0; i <= 70; i++) {
    if (marker.every((byte, j) => bytes[i + j] === byte)) {
      colorOffset = i + marker.length;
      break;
    }
  }
  const mesh = allocateStreams(count, colorOffset >= 0, limit, []);
  for (let face = 0; face < count; face++) {
    const offset = 84 + face * 50;
    for (let axis = 0; axis < 3; axis++) {
      const normal = view.getFloat32(offset + axis * 4, true);
      if (!Number.isFinite(normal))
        throw invalidStl("Non-finite STL facet normal.");
      for (let corner = 0; corner < 3; corner++) {
        const position = view.getFloat32(
          offset + 12 + corner * 12 + axis * 4,
          true,
        );
        if (!Number.isFinite(position))
          throw invalidStl("Non-finite STL vertex.");
        const component = face * 9 + corner * 3 + axis;
        mesh.positions[component] = position;
        mesh.normals[component] = normal;
      }
    }
    if (mesh.colors) {
      const attribute = view.getUint16(offset + 48, true);
      for (let channel = 0; channel < 4; channel++) {
        const component =
          channel === 3 || (attribute & 0x8000) !== 0
            ? bytes[colorOffset + channel] / 255
            : ((attribute >> (channel * 5)) & 31) / 31;
        const value = channel === 3 ? component : linearChannel(component);
        for (let corner = 0; corner < 3; corner++)
          mesh.colors[face * 12 + corner * 4 + channel] = value;
      }
    }
  }
  return mesh;
}

const NUMBER = "([+-]?(?:[0-9]+(?:\\.[0-9]*)?|\\.[0-9]+)(?:[Ee][+-]?[0-9]+)?)";
const TRIPLE = [NUMBER, NUMBER, NUMBER].join("\\s+");
const FACET = [
  "facet",
  "normal",
  TRIPLE,
  "outer",
  "loop",
  "vertex",
  TRIPLE,
  "vertex",
  TRIPLE,
  "vertex",
  TRIPLE,
  "endloop",
  "endfacet\\b",
].join("\\s+");

/** Checks the ASCII grammar, writing numeric streams on the second pass. */
function scanSolids(
  text: string,
  limit: number,
  mesh?: StlAsset,
  solids?: StlSolid[],
): number {
  const facet = new RegExp(FACET, "iy");
  const header = /solid\b([^\r\n]*)/iy;
  const footer = /endsolid\b[^\r\n]*/iy;
  const space = /\s*/y;
  let cursor = 0;
  let faces = 0;
  let solidName: string | undefined;
  let start = 0;
  let hasSolid = false;
  while (true) {
    space.lastIndex = cursor;
    space.exec(text);
    cursor = space.lastIndex;
    if (cursor === text.length) break;
    if (solidName === undefined) {
      header.lastIndex = cursor;
      const result = header.exec(text);
      if (!result) throw invalidStl("Expected an ASCII STL solid header.");
      solidName = result[1].trim();
      start = faces;
      hasSolid = true;
      cursor = header.lastIndex;
      continue;
    }
    footer.lastIndex = cursor;
    if (footer.test(text)) {
      if (faces > start)
        solids?.push({
          name: solidName,
          firstVertex: start * 3,
          vertexCount: (faces - start) * 3,
        });
      solidName = undefined;
      cursor = footer.lastIndex;
      continue;
    }
    facet.lastIndex = cursor;
    const match = facet.exec(text);
    if (!match) throw invalidStl("Malformed ASCII STL facet.");
    if ((faces + 1) * 72 > limit)
      throw invalidStl("STL attribute streams exceed maximumDecodedBytes.");
    if (mesh) {
      for (let i = 0; i < 12; i++) {
        const value = Math.fround(Number(match[i + 1]));
        if (!Number.isFinite(value))
          throw invalidStl("STL component exceeds the finite float32 range.");
        if (i >= 3) mesh.positions[faces * 9 + i - 3] = value;
        else
          for (let corner = 0; corner < 3; corner++)
            mesh.normals[faces * 9 + corner * 3 + i] = value;
      }
    }
    faces++;
    cursor = facet.lastIndex;
  }
  if (!hasSolid || solidName !== undefined)
    throw invalidStl("Missing ASCII STL solid or endsolid.");
  return faces;
}

/** Prepares a bounded binary/ASCII STL decoder for an asset manager. */
export function createStlLoader(
  options: StlLoaderOptions = {},
): AssetLoader<StlAsset> {
  const maximumBytes = options.maximumBytes ?? DEFAULT_MAXIMUM_BYTES;
  const maximumDecodedBytes =
    options.maximumDecodedBytes ?? DEFAULT_MAXIMUM_BYTES;
  for (const limit of [maximumBytes, maximumDecodedBytes])
    if (!Number.isSafeInteger(limit) || limit < 1)
      throw new RangeError("STL byte limits must be positive safe integers.");
  const decode = options.decodeText ?? resolveGlobalTextDecoder();
  return {
    name: "stl",
    /** Detects binary STL by its exact record length, including headers beginning with "solid". */
    async load(response) {
      const data = await response.arrayBuffer();
      if (data.byteLength > maximumBytes)
        throw invalidStl("STL exceeds maximumBytes.");
      const view = new DataView(data);
      if (data.byteLength >= 84) {
        const count = view.getUint32(80, true);
        if (84 + count * 50 === data.byteLength)
          return binaryStl(view, count, maximumDecodedBytes);
      }
      if (!decode)
        throw new FourError(
          "ASSET_LOAD_FAILED",
          "ASCII STL needs a UTF-8 decoder.",
        );
      const text = decode(data);
      const count = scanSolids(text, maximumDecodedBytes);
      const solids: StlSolid[] = [];
      const mesh = allocateStreams(count, false, maximumDecodedBytes, solids);
      scanSolids(text, maximumDecodedBytes, mesh, solids);
      return mesh;
    },
  };
}
