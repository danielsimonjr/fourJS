/**
 * The shadow-atlas receiver GLSL (§69, W6.3): cascade selection over the
 * atlas, point-light cube-face lookup and spot-light tiles, each ending in the
 * same nine-tap PCF as the single map. Reached only through
 * {@link registerGlShadowAtlas}; `WebglRenderer` never imports this module
 * (see `gl-shadow-atlas-registry.ts`).
 */

import { SHADOW_CUBE_FACES, type SceneLights } from "@fourjs/render";

import {
  requireUniform,
  setAtlasUniformBinder,
  type WebglContext,
  type GlProgramHandle,
} from "./gl-program.js";
import { setShadowAtlasGlsl } from "./gl-shadow-atlas-registry.js";

/** A `vec3` literal list of one face axis per cube face, for the shaders. */
function faceTable(axis: "forward" | "up" | "right"): string {
  return SHADOW_CUBE_FACES.map(
    (face) => `vec3(${face[axis].map((v) => v.toFixed(1)).join(", ")})`,
  ).join(", ");
}

const ATLAS_CHUNK = `uniform bool shadowExtended;
uniform int shadowCascadeCount;
uniform mat4 shadowCascadeMatrix[4];
uniform vec4 shadowCascadeSplits;
uniform vec4 shadowViewDepth;
uniform vec4 shadowCascadeFade;
uniform vec4 shadowAtlas;
uniform vec4 shadowPunctualSlot[3];
uniform vec4 shadowPunctualParams[4];
uniform vec4 shadowPunctualRange[4];
uniform mat4 shadowSpotMatrix[4];
const vec3 SHADOW_FACE_FORWARD[6] = vec3[6](${faceTable("forward")});
const vec3 SHADOW_FACE_UP[6] = vec3[6](${faceTable("up")});
const vec3 SHADOW_FACE_RIGHT[6] = vec3[6](${faceTable("right")});

float shadowTileTaps(float tile, vec2 uv, float receiver) {
  float row = floor((tile + 0.5) / shadowAtlas.x);
  float col = tile - row * shadowAtlas.x;
  vec2 grid = shadowAtlas.xy;
  vec2 origin = vec2(col, row) / grid;
  vec2 texel = shadowAtlas.zw;
  vec2 lo = origin + 0.5 * texel;
  vec2 hi = origin + 1.0 / grid - 0.5 * texel;
  vec2 base = origin + uv / grid;
  float lit = 0.0;
  for (int y = -1; y <= 1; y += 1) {
    for (int x = -1; x <= 1; x += 1) {
      vec2 tap = clamp(base + vec2(x, y) * texel, lo, hi);
      float occluder = texture(shadowMap, tap).r;
      lit += receiver <= occluder ? 1.0 : 0.0;
    }
  }
  return lit / 9.0;
}

float shadowReceiverDepth(float z, float near, float far, float bias) {
  float zb = max(z - bias * (far - near), near);
  return far * (zb - near) / ((far - near) * zb);
}

float sampleDirectionalCascade(int cascade, vec3 worldPosition, vec3 n) {
  vec4 lightSpace = shadowCascadeMatrix[cascade] * vec4(worldPosition + n * shadowNormalBias, 1.0);
  vec3 c = (lightSpace.xyz / lightSpace.w) * 0.5 + 0.5;
  if (any(lessThan(c, vec3(0.0))) || any(greaterThan(c, vec3(1.0)))) {
    return 1.0;
  }
  return shadowTileTaps(float(cascade), c.xy, c.z - shadowBias);
}

float directionalShadowAtlas(vec3 worldPosition, vec3 n) {
  if (shadowCascadeCount < 1) {
    return 1.0;
  }
  float depth = dot(shadowViewDepth.xyz, worldPosition) + shadowViewDepth.w;
  int cascade = 0;
  if (shadowCascadeCount > 1) {
    cascade = -1;
    for (int i = 0; i < 4; i += 1) {
      if (cascade < 0 && i < shadowCascadeCount && depth <= shadowCascadeSplits[i]) {
        cascade = i;
      }
    }
    if (cascade < 0) {
      return 1.0;
    }
  }
  float visibility = sampleDirectionalCascade(cascade, worldPosition, n);
  if (shadowCascadeCount > 1 && shadowCascadeFade.x > 0.0) {
    float end = shadowCascadeSplits[cascade];
    float start = cascade > 0 ? shadowCascadeSplits[cascade - 1] : shadowCascadeFade.y;
    float blend = 1.0 - (end-depth)/((end-start)*shadowCascadeFade.x);
    if (blend > 0.0) {
      float next = 1.0;
      if (cascade + 1 < shadowCascadeCount) next = sampleDirectionalCascade(cascade + 1, worldPosition, n);
      return mix(visibility, next, shadowCascadeFade.y > 0.0 ? smoothstep(0.0, 1.0, blend) : blend);
    }
  }
  return visibility;
}

#if !defined(FOUR_DIRECTIONAL_NODE) || defined(FOUR_SELECTED_SUN) || defined(FOUR_PACKED_LIGHT)
#define FOUR_EXTRA_SUN_MAPS
float sampleExtraSun(int k, vec3 position, vec3 n) {
  vec4 params = shadowPunctualParams[k];
  vec4 clip = shadowSpotMatrix[k] * vec4(position + n * params.z, 1.0);
  vec3 c = clip.xyz / clip.w * 0.5 + 0.5;
  if (any(lessThan(c, vec3(0))) || any(greaterThan(c, vec3(1)))) return 1.0;
  return mix(shadowTileTaps(params.x, c.xy, c.z - params.y), 1.0, shadowPunctualRange[k].w);
}

float extraSunVisibility(vec3 settings, int first, vec3 position, vec3 n) {
  int count = int(settings.x);
  if (count == 1) return sampleExtraSun(first, position, n);
  float depth = dot(shadowViewDepth, vec4(position, 1.0));
  for (int j = 0; j < count; j++) {
    int k = first + j;
    vec2 range = shadowPunctualRange[k].xy;
    if (depth > range.y) continue;
    float visibility = sampleExtraSun(k, position, n);
    if (settings.y > 0.0) {
      float blend = 1.0 - (range.y - depth) / ((range.y - range.x) * settings.y);
      if (blend > 0.0) {
        float next = 1.0;
        if (j + 1 < count) next = sampleExtraSun(k + 1, position, n);
        return mix(visibility, next, settings.z > 0.0 ? smoothstep(0.0, 1.0, blend) : blend);
      }
    }
    return visibility;
  }
  return 1.0;
}

#endif
#if !defined(FOUR_DIRECTIONAL_NODE) || defined(FOUR_PACKED_LIGHT)
float punctualShadowFactor(int i, vec3 worldPosition, vec3 n) {
  if (!shadowExtended) {
    return 1.0;
  }
  float entry = shadowPunctualSlot[i / 4][i - (i / 4) * 4];
  if (entry < 0.5) {
    return 1.0;
  }
  int k = int(entry) - 1;
  vec4 params = shadowPunctualParams[k];
  if (params.w == 3.0) return extraSunVisibility(punctualParams[i].xyz, k, worldPosition, n);
  vec4 range = shadowPunctualRange[k];
  vec3 p = worldPosition + n * params.z;
  if (params.w < 1.5) {
    vec4 lightSpace = shadowSpotMatrix[k] * vec4(p, 1.0);
    if (lightSpace.w <= 0.0) {
      return 1.0;
    }
    vec3 c = (lightSpace.xyz / lightSpace.w) * 0.5 + 0.5;
    if (any(lessThan(c, vec3(0.0))) || any(greaterThan(c, vec3(1.0)))) {
      return 1.0;
    }
    return mix(shadowTileTaps(
      params.x, c.xy,
      shadowReceiverDepth(lightSpace.w, range.x, range.y, params.y)), 1.0, shadowPunctualRange[k].w);
  }
  vec3 d = p - punctualPosition[i];
  vec3 a = abs(d);
  int f;
  if (a.x >= a.y && a.x >= a.z) {
    f = d.x >= 0.0 ? 0 : 1;
  } else if (a.y >= a.z) {
    f = d.y >= 0.0 ? 2 : 3;
  } else {
    f = d.z >= 0.0 ? 4 : 5;
  }
  float vz = dot(d, SHADOW_FACE_FORWARD[f]);
  if (vz <= range.x || vz >= range.y) {
    return 1.0;
  }
  vec2 uv = vec2(dot(d, SHADOW_FACE_RIGHT[f]), dot(d, SHADOW_FACE_UP[f])) / vz * 0.5 + 0.5;
  return mix(shadowTileTaps(
    params.x + float(f), uv,
    shadowReceiverDepth(vz, range.x, range.y, params.y)), 1.0, shadowPunctualRange[k].w);
}
#endif
`;

/**
 * The atlas-only uniform names, in the order `ShadowUniforms` indexes them —
 * present only in programs compiled after `registerGlShadowAtlas()`.
 */
const SHADOW_ATLAS_UNIFORM_NAMES = [
  "shadowExtended",
  "shadowCascadeCount",
  "shadowCascadeMatrix",
  "shadowCascadeSplits",
  "shadowViewDepth",
  "shadowAtlas",
  "shadowPunctualSlot",
  "shadowPunctualParams",
  "shadowPunctualRange",
  "shadowSpotMatrix",
  "shadowCascadeFade",
] as const;

/** Scratch for the atlas `vec4` upload (never per frame allocation, §7b). */
const atlasScratch = new Float32Array(4);

function bindUniforms(
  gl: WebglContext,
  program: GlProgramHandle,
  label: string,
) {
  const first = gl.getUniformLocation(program, SHADOW_ATLAS_UNIFORM_NAMES[0]);
  if (first === null) return;
  const atlas = [
    first,
    ...SHADOW_ATLAS_UNIFORM_NAMES.slice(
      1,
      label === "node-material" ? 6 : undefined,
    ).map((name) => requireUniform(gl, program, name, label)),
  ];
  const fade =
    atlas[10] ?? requireUniform(gl, program, "shadowCascadeFade", label);
  let extended = false;
  return (lights: SceneLights) => {
    // W6.3: the atlas path. A frame with one cascade and no punctual shadow
    // uploads none of this (and mirrors `shadowExtended` at GL's initial
    // `false`), so it emits the pre-W6.3 sequence call for call.

    if (!lights.shadowExtended) {
      if (extended) {
        gl.uniform1i(atlas[0], 0);
        extended = false;
      }
      return;
    }
    if (!extended) {
      gl.uniform1i(atlas[0], 1);
      extended = true;
    }
    gl.uniform1i(atlas[1], lights.shadowCascadeCount);
    gl.uniformMatrix4fv(atlas[2], false, lights.shadowCascadeMatrices);
    gl.uniform4fv(atlas[3], lights.shadowCascadeSplits);
    gl.uniform4fv(atlas[4], lights.shadowViewDepth);
    atlasScratch[0] = lights.shadowCascadeFade;
    atlasScratch[1] = lights.shadowPunctualRange[6];
    gl.uniform4fv(fade, atlasScratch);
    atlasScratch[0] = lights.shadowAtlasColumns;
    atlasScratch[1] = lights.shadowAtlasRows;
    atlasScratch[2] = 1 / lights.shadowAtlasWidth;
    atlasScratch[3] = 1 / lights.shadowAtlasHeight;
    gl.uniform4fv(atlas[5], atlasScratch);
    // Directional-only node graphs have no live punctual tile uniforms.
    if (atlas.length === 6) return;
    gl.uniform4fv(atlas[6], lights.shadowPunctualSlot);
    gl.uniform4fv(atlas[7], lights.shadowPunctualParams);
    gl.uniform4fv(atlas[8], lights.shadowPunctualRange);
    gl.uniformMatrix4fv(atlas[9], false, lights.shadowSpotMatrices);
  };
}

/**
 * Opts this process's `WebglRenderer`s into the shadow atlas receiver (§69):
 * cascaded directional shadows and point/spot shadow tiles.
 *
 * ```ts
 * import { registerGlShadowAtlas, registerShadowPipeline } from "@fourjs/render-webgl";
 * registerShadowPipeline();
 * registerGlShadowAtlas();      // before the renderer initializes
 * ```
 *
 * Calling it links this module's GLSL into the bundle; a build that never
 * calls it carries none. Idempotent. Without it a light that needs the atlas
 * degrades to the first cascade's single map, with one development warning.
 */
export function registerGlShadowAtlas(): void {
  setAtlasUniformBinder(bindUniforms);
  setShadowAtlasGlsl({
    chunk: ATLAS_CHUNK,
    branch: `if (shadowExtended) {
    return directionalShadowAtlas(worldPosition, n);
  }`,
  });
}
