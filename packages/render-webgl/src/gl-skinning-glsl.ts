/**
 * The vertex-stage skinning chunk both the colour/caster programs
 * (`gl-skinning.ts`) and the picking id program (`gl-picking.ts`) splice in.
 *
 * Isolated so {@link registerPickingPipeline} can draw a deformed silhouette
 * without linking `gl-skinning.ts` (pipeline-cost law: that module is the
 * `registerSkinningPipeline` seam). The two consumers interpolate the same
 * exported string; they must not drift.
 *
 * Linear blend skinning, four influences summed in attribute order — a
 * fixed association order, though the result never re-enters the §33
 * envelope either way. Dual-quaternion skinning is deferred (RFC 0003 §8).
 * Joint indices arrive as non-normalized `UNSIGNED_SHORT` floats at
 * location 4 and weights at location 5 (`gl-geometry.ts`).
 */

import type { Disposable } from "@fourjs/core";
import { GL, type GlTexture, type WebglContext } from "./gl-program.js";
import {
  SKIN_PALETTE_FLOATS_PER_ROW,
  skinPaletteRows,
  stageSkinPalette,
  MAX_SKINNING_JOINTS,
  SKIN_PALETTE_TEXTURE_WIDTH,
} from "@fourjs/render";

/**
 * The two influence attributes at their fixed locations, the palette, and
 * the blended skin matrix. Spliced into every skinned vertex stage.
 */
export const SKINNING_GLSL = `const int MAX_SKINNING_JOINTS = ${String(
  MAX_SKINNING_JOINTS,
)};
layout(location = 4) in vec4 joints;
layout(location = 5) in vec4 weights;
uniform mat4 jointMatrices[MAX_SKINNING_JOINTS];

mat4 skinMatrix() {
  return weights.x * jointMatrices[int(joints.x)]
       + weights.y * jointMatrices[int(joints.y)]
       + weights.z * jointMatrices[int(joints.z)]
       + weights.w * jointMatrices[int(joints.w)];
}
`;

/** Texture unit the bone-texture palette is bound on (maps use 0; shadows 1). */
export const JOINT_TEXTURE_UNIT = 6;

/**
 * The bone-texture variant of {@link SKINNING_GLSL} (decision D7): the palette
 * is an `rgba32float` texture fetched with `texelFetch` at explicit integer
 * coordinates — no sampler state, no filtering, no `textureSize`. Joint `j`,
 * column `c` is texel `4 * j + c` of a row-major, ${"`"}SKIN_PALETTE_TEXTURE_WIDTH${"`"}-wide
 * texture (`skin-palette.ts`), so the four fetches are the uniform palette's
 * four columns. The sampler is `highp` explicitly: a vertex stage defaults to
 * `lowp`, which would quantise the matrices.
 */
export const SKINNING_TEXTURE_GLSL = `layout(location = 4) in vec4 joints;
layout(location = 5) in vec4 weights;
uniform highp sampler2D jointTexture;

mat4 jointMatrix(int joint) {
  int texel = joint * 4;
  int row = texel / ${String(SKIN_PALETTE_TEXTURE_WIDTH)};
  int column = texel - row * ${String(SKIN_PALETTE_TEXTURE_WIDTH)};
  return mat4(
    texelFetch(jointTexture, ivec2(column, row), 0),
    texelFetch(jointTexture, ivec2(column + 1, row), 0),
    texelFetch(jointTexture, ivec2(column + 2, row), 0),
    texelFetch(jointTexture, ivec2(column + 3, row), 0));
}

mat4 skinMatrix() {
  return weights.x * jointMatrix(int(joints.x))
       + weights.y * jointMatrix(int(joints.y))
       + weights.z * jointMatrix(int(joints.z))
       + weights.w * jointMatrix(int(joints.w));
}
`;

/** `GL_RGBA32F` — the palette texture's sized internal format. */
const RGBA32F = 0x8814;

/** One palette texture, shaped by its row count. */
interface PaletteTextureEntry {
  readonly texture: GlTexture;
  readonly staging: Float32Array;
  readonly rows: number;
  used: boolean;
}

/**
 * The bone-texture palette store (decision D7; `skin-palette.ts`): one
 * `RGBA32F` texture (and one staging `Float32Array`) per distinct row count,
 * shared by the lit and unlit texture programs and **re-filled with
 * `texSubImage2D` per draw** — in GL a draw reads the texture as it stands at
 * the call, so one texture serves every skinned draw of the same size and the
 * working set is bounded by the number of distinct rig sizes, not the number
 * of meshes. Each completed pass releases sizes unused by all of its draws.
 * The texel stream is the skeleton's own `Float32Array` (§33: the same bytes
 * the uniform path uploads), zero-padded to whole rows.
 */
export class JointPaletteTextures implements Disposable {
  readonly #gl: WebglContext;

  readonly #entries = new Map<number, PaletteTextureEntry>();

  #disposed = false;

  constructor(gl: WebglContext) {
    this.#gl = gl;
  }

  /** Texture units' state is left as found: unit 0 active, unit 6 bound. */
  upload(palette: Float32Array): boolean {
    const gl = this.#gl;
    const rows = skinPaletteRows(palette.length / 16);
    let entry = this.#entries.get(rows);
    gl.activeTexture(GL.TEXTURE0 + JOINT_TEXTURE_UNIT);
    if (entry === undefined) {
      const texture = gl.createTexture();
      if (texture === null) {
        gl.activeTexture(GL.TEXTURE0);
        return false;
      }
      gl.bindTexture(GL.TEXTURE_2D, texture);
      gl.texParameteri(GL.TEXTURE_2D, GL.TEXTURE_MIN_FILTER, GL.NEAREST);
      gl.texParameteri(GL.TEXTURE_2D, GL.TEXTURE_MAG_FILTER, GL.NEAREST);
      gl.texParameteri(GL.TEXTURE_2D, GL.TEXTURE_WRAP_S, GL.CLAMP_TO_EDGE);
      gl.texParameteri(GL.TEXTURE_2D, GL.TEXTURE_WRAP_T, GL.CLAMP_TO_EDGE);
      gl.texImage2D(
        GL.TEXTURE_2D,
        0,
        RGBA32F,
        SKIN_PALETTE_TEXTURE_WIDTH,
        rows,
        0,
        GL.RGBA,
        GL.FLOAT,
        null,
      );
      entry = {
        texture,
        rows,
        used: false,
        staging: new Float32Array(rows * SKIN_PALETTE_FLOATS_PER_ROW),
      };
      this.#entries.set(rows, entry);
    } else {
      gl.bindTexture(GL.TEXTURE_2D, entry.texture);
    }
    entry.used = true;
    stageSkinPalette(palette, entry.staging);
    // A single-row rig (up to 512 joints) uploads only the texels it fills
    // rather than the whole 32 KiB row; the unread tail keeps stale bytes.
    const texels = palette.length / 4;
    const width =
      entry.rows === 1
        ? Math.max(1, Math.min(texels, SKIN_PALETTE_TEXTURE_WIDTH))
        : SKIN_PALETTE_TEXTURE_WIDTH;
    gl.texSubImage2D?.(
      GL.TEXTURE_2D,
      0,
      0,
      0,
      width,
      entry.rows,
      GL.RGBA,
      GL.FLOAT,
      entry.staging,
    );
    gl.activeTexture(GL.TEXTURE0);
    return true;
  }

  /** End a complete pass across all views, including any shadow draws. */
  finishPass(): void {
    for (const entry of this.#entries.values()) {
      if (entry.used) {
        entry.used = false;
      } else {
        this.#entries.delete(entry.rows);
        this.#gl.deleteTexture(entry.texture);
      }
    }
  }

  /** Deletes every palette texture (§83). Idempotent; live context only. */
  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    for (const entry of this.#entries.values()) {
      this.#gl.deleteTexture(entry.texture);
    }
    this.#entries.clear();
  }
}
