import { readBoundedBytes } from "./bounded-body.js";
import { FourError } from "@fourjs/core";
import type { AssetLoader } from "./asset-manager.js";
import {
  linearMeshChannel,
  meshLoaderSettings,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";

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
export type StlLoaderOptions = MeshLoaderOptions;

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

const HOST_LITTLE_ENDIAN =
  new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;

/** Tight uncolored binary STL triangle reader (paired aligned Float32Array + DataView). */
function readBinaryStlUncolored(
  view: DataView,
  count: number,
  positions: Float32Array,
  normals: Float32Array,
): void {
  let normalAcc = 0;
  let posAcc = 0;
  let face = 0;
  let offset = 84;
  let out = 0;

  // On little-endian with 4-byte-aligned buffer start, even facets (84 + 2k*50 = 84 + 100k)
  // are 4-byte aligned and can be read directly from a Float32Array view.
  if (HOST_LITTLE_ENDIAN && (view.byteOffset & 3) === 0) {
    const f32 = new Float32Array(
      view.buffer,
      view.byteOffset + 84,
      (count * 50) >> 2,
    );
    const pairs = count >> 1;
    let fi = 0;
    for (let p = 0; p < pairs; p++, fi += 25, offset += 100, out += 18) {
      // Even face (aligned Float32Array)
      const nx0 = f32[fi],
        ny0 = f32[fi + 1],
        nz0 = f32[fi + 2];
      normalAcc += nx0 + ny0 + nz0;
      const ax0 = f32[fi + 3],
        ay0 = f32[fi + 4],
        az0 = f32[fi + 5];
      const bx0 = f32[fi + 6],
        by0 = f32[fi + 7],
        bz0 = f32[fi + 8];
      const cx0 = f32[fi + 9],
        cy0 = f32[fi + 10],
        cz0 = f32[fi + 11];
      posAcc += ax0 + ay0 + az0 + bx0 + by0 + bz0 + cx0 + cy0 + cz0;

      positions[out] = ax0;
      positions[out + 1] = ay0;
      positions[out + 2] = az0;
      positions[out + 3] = bx0;
      positions[out + 4] = by0;
      positions[out + 5] = bz0;
      positions[out + 6] = cx0;
      positions[out + 7] = cy0;
      positions[out + 8] = cz0;
      normals[out] = nx0;
      normals[out + 1] = ny0;
      normals[out + 2] = nz0;
      normals[out + 3] = nx0;
      normals[out + 4] = ny0;
      normals[out + 5] = nz0;
      normals[out + 6] = nx0;
      normals[out + 7] = ny0;
      normals[out + 8] = nz0;

      // Odd face (2-byte aligned, read via DataView)
      const off1 = offset + 50;
      const nx1 = view.getFloat32(off1, true),
        ny1 = view.getFloat32(off1 + 4, true),
        nz1 = view.getFloat32(off1 + 8, true);
      normalAcc += nx1 + ny1 + nz1;
      const ax1 = view.getFloat32(off1 + 12, true),
        ay1 = view.getFloat32(off1 + 16, true),
        az1 = view.getFloat32(off1 + 20, true);
      const bx1 = view.getFloat32(off1 + 24, true),
        by1 = view.getFloat32(off1 + 28, true),
        bz1 = view.getFloat32(off1 + 32, true);
      const cx1 = view.getFloat32(off1 + 36, true),
        cy1 = view.getFloat32(off1 + 40, true),
        cz1 = view.getFloat32(off1 + 44, true);
      posAcc += ax1 + ay1 + az1 + bx1 + by1 + bz1 + cx1 + cy1 + cz1;

      positions[out + 9] = ax1;
      positions[out + 10] = ay1;
      positions[out + 11] = az1;
      positions[out + 12] = bx1;
      positions[out + 13] = by1;
      positions[out + 14] = bz1;
      positions[out + 15] = cx1;
      positions[out + 16] = cy1;
      positions[out + 17] = cz1;
      normals[out + 9] = nx1;
      normals[out + 10] = ny1;
      normals[out + 11] = nz1;
      normals[out + 12] = nx1;
      normals[out + 13] = ny1;
      normals[out + 14] = nz1;
      normals[out + 15] = nx1;
      normals[out + 16] = ny1;
      normals[out + 17] = nz1;
    }
    face = pairs * 2;
  }

  for (; face < count; face++, offset += 50, out += 9) {
    const nx = view.getFloat32(offset, true);
    const ny = view.getFloat32(offset + 4, true);
    const nz = view.getFloat32(offset + 8, true);
    normalAcc += nx + ny + nz;

    const x0 = view.getFloat32(offset + 12, true);
    const y0 = view.getFloat32(offset + 16, true);
    const z0 = view.getFloat32(offset + 20, true);
    const x1 = view.getFloat32(offset + 24, true);
    const y1 = view.getFloat32(offset + 28, true);
    const z1 = view.getFloat32(offset + 32, true);
    const x2 = view.getFloat32(offset + 36, true);
    const y2 = view.getFloat32(offset + 40, true);
    const z2 = view.getFloat32(offset + 44, true);
    posAcc += x0 + y0 + z0 + x1 + y1 + z1 + x2 + y2 + z2;

    positions[out] = x0;
    positions[out + 1] = y0;
    positions[out + 2] = z0;
    positions[out + 3] = x1;
    positions[out + 4] = y1;
    positions[out + 5] = z1;
    positions[out + 6] = x2;
    positions[out + 7] = y2;
    positions[out + 8] = z2;

    normals[out] = nx;
    normals[out + 1] = ny;
    normals[out + 2] = nz;
    normals[out + 3] = nx;
    normals[out + 4] = ny;
    normals[out + 5] = nz;
    normals[out + 6] = nx;
    normals[out + 7] = ny;
    normals[out + 8] = nz;
  }

  // Verify finiteness once after the loop (exact message precedence: normal before vertex).
  if (!Number.isFinite(normalAcc + posAcc)) {
    for (let i = 0; i < count; i++) {
      const base = i * 9;
      if (
        !Number.isFinite(
          normals[base] + normals[base + 1] + normals[base + 2],
        )
      )
        throw invalidStl("Non-finite STL facet normal.");
      if (
        !Number.isFinite(
          positions[base] +
            positions[base + 1] +
            positions[base + 2] +
            positions[base + 3] +
            positions[base + 4] +
            positions[base + 5] +
            positions[base + 6] +
            positions[base + 7] +
            positions[base + 8],
        )
      )
        throw invalidStl("Non-finite STL vertex.");
    }
  }
}

/** Reads 50-byte little-endian facet records after their exact total size has been verified. */
function binaryStl(view: DataView, count: number, limit: number): StlAsset {
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  let colorOffset = -1;
  for (let i = 0; i <= 70; i++) {
    if (
      bytes[i] === 67 &&
      bytes[i + 1] === 79 &&
      bytes[i + 2] === 76 &&
      bytes[i + 3] === 79 &&
      bytes[i + 4] === 82 &&
      bytes[i + 5] === 61
    ) {
      colorOffset = i + 6;
      break;
    }
  }
  const mesh = allocateStreams(count, colorOffset >= 0, limit, []);
  const positions = mesh.positions;
  const normals = mesh.normals;
  const colors = mesh.colors;
  if (!colors) {
    readBinaryStlUncolored(view, count, positions, normals);
    return mesh;
  }
  const defaultR = linearMeshChannel(bytes[colorOffset] / 255);
  const defaultG = linearMeshChannel(bytes[colorOffset + 1] / 255);
  const defaultB = linearMeshChannel(bytes[colorOffset + 2] / 255);
  const defaultA = bytes[colorOffset + 3] / 255;

  let offset = 84;
  let out = 0;
  let colorOut = 0;
  for (let face = 0; face < count; face++, offset += 50, out += 9) {
    const nx = view.getFloat32(offset, true);
    const ny = view.getFloat32(offset + 4, true);
    const nz = view.getFloat32(offset + 8, true);
    if (!Number.isFinite(nx + ny + nz))
      throw invalidStl("Non-finite STL facet normal.");

    const x0 = view.getFloat32(offset + 12, true);
    const y0 = view.getFloat32(offset + 16, true);
    const z0 = view.getFloat32(offset + 20, true);
    const x1 = view.getFloat32(offset + 24, true);
    const y1 = view.getFloat32(offset + 28, true);
    const z1 = view.getFloat32(offset + 32, true);
    const x2 = view.getFloat32(offset + 36, true);
    const y2 = view.getFloat32(offset + 40, true);
    const z2 = view.getFloat32(offset + 44, true);
    if (!Number.isFinite(x0 + y0 + z0 + x1 + y1 + z1 + x2 + y2 + z2))
      throw invalidStl("Non-finite STL vertex.");

    positions[out] = x0;
    positions[out + 1] = y0;
    positions[out + 2] = z0;
    positions[out + 3] = x1;
    positions[out + 4] = y1;
    positions[out + 5] = z1;
    positions[out + 6] = x2;
    positions[out + 7] = y2;
    positions[out + 8] = z2;

    normals[out] = nx;
    normals[out + 1] = ny;
    normals[out + 2] = nz;
    normals[out + 3] = nx;
    normals[out + 4] = ny;
    normals[out + 5] = nz;
    normals[out + 6] = nx;
    normals[out + 7] = ny;
    normals[out + 8] = nz;

    const attribute = view.getUint16(offset + 48, true);
    let r: number, g: number, b: number;
    if ((attribute & 0x8000) !== 0) {
      r = defaultR;
      g = defaultG;
      b = defaultB;
    } else {
      r = linearMeshChannel((attribute & 31) / 31);
      g = linearMeshChannel(((attribute >> 5) & 31) / 31);
      b = linearMeshChannel(((attribute >> 10) & 31) / 31);
    }
    colors[colorOut] = r;
    colors[colorOut + 1] = g;
    colors[colorOut + 2] = b;
    colors[colorOut + 3] = defaultA;
    colors[colorOut + 4] = r;
    colors[colorOut + 5] = g;
    colors[colorOut + 6] = b;
    colors[colorOut + 7] = defaultA;
    colors[colorOut + 8] = r;
    colors[colorOut + 9] = g;
    colors[colorOut + 10] = b;
    colors[colorOut + 11] = defaultA;
    colorOut += 12;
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
): AssetLoader<StlAsset> & {
  /** Parses in-memory binary or ASCII STL with the configured output limits. */
  parse(data: ArrayBuffer | string): StlAsset;
} {
  const { maximumBytes, maximumDecodedBytes, decode } = meshLoaderSettings(
    options,
    "STL",
  );
  function parseText(text: string): StlAsset {
    const count = scanSolids(text, maximumDecodedBytes);
    const solids: StlSolid[] = [];
    const mesh = allocateStreams(count, false, maximumDecodedBytes, solids);
    scanSolids(text, maximumDecodedBytes, mesh, solids);
    return mesh;
  }
  function parse(data: ArrayBuffer | string): StlAsset {
    if (typeof data === "string") return parseText(data);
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
    return parseText(decode(data));
  }
  return {
    name: "stl",
    parse,
    /** Detects binary STL by its exact record length, including headers beginning with "solid". */
    async load(response) {
      const data = await readBoundedBytes(response, maximumBytes, () => {
        throw invalidStl("STL exceeds maximumBytes.");
      });

      return parse(data);
    },
  };
}
