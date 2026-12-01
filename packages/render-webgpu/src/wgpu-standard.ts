import { GGX_ENERGY_WORDS, woodShaders } from "@fourjs/render";
import { ALPHA_HASH_WGSL } from "./alpha-hash.js";
import { IRIDESCENCE_WGSL } from "./wgpu-iridescence.js";
/**
 * The metallic-roughness pipeline in hand-written WGSL (§57
 * `StandardMaterial`, §59, WP-R1.5) — the WGSL port of `gl-standard.ts`'s
 * `StandardProgram`, plus the widened per-draw uniform block a standard draw
 * reads.
 *
 * ## The BRDF is the GL module's, conventions included
 *
 * Cook-Torrance over glTF's metallic-roughness parameterization — GGX `D`,
 * the Smith height-correlated visibility `V`, Schlick `F` — with the three
 * engine conventions `gl-standard.ts` records carried over verbatim, because
 * they are conventions of the *engine*, not of a backend:
 *
 * 1. **No `1/π` on either lobe** (R-13): light colour × intensity is already
 *    an irradiance over π, which is what lets a fully-rough dielectric
 *    `StandardMaterial` and a `LitMaterial` under one lamp read as one model.
 * 2. **Ambient reaches the diffuse lobe only** — a pure metal under ambient
 *    alone renders black until IBL exists, on both backends alike.
 * 3. **Roughness is floored in the shader** (`MIN_ROUGHNESS`), where the
 *    division lives, never clamped in the material.
 *
 * The guards are the GL stage's too: a zero-length normal shades
 * ambient-plus-emissive, `nDotL ≤ 0` skips the whole direct term, `nDotV` is
 * floored at `1e-4`, the `D` and `V` denominators at `1e-8`/`1e-6`. §69's
 * shadow multiply is a lazy variant (WP-R1.7, `wgpu-shadow.ts`): with
 * `shadow` false this arithmetic is exactly the GL stage with `useShadow` at
 * its initial `false`, and with it true the **directional lobe's** product is
 * bound to a local and multiplied by `shadowFactor` before joining `shaded` —
 * the R-17 shape `gl-standard.ts` records, with the same normalized `n` the
 * BRDF shades with fed to the normal bias.
 *
 * ## Why a second group-0 layout (the sprite precedent, second application)
 *
 * A standard draw needs two `vec4`s more than `DrawUniforms` carries — §59's
 * `emissive` term and the metalness/roughness pair — and widening the shared
 * block would move `minBindingSize` in every recorded initialization
 * transcript (`wgpu-sprite.ts`'s argument, byte for byte). So the standard
 * family declares a **third group-0 layout over the same strided uniform
 * buffer**: the same 256-byte blocks, the same dynamic offset per draw, a
 * binding size of {@link STANDARD_UNIFORM_BYTES}. The layout and its bind
 * group are created lazily by the first standard draw, so an application that
 * never shades a standard material records the transcript it always did. The
 * spare stride bytes were already allocated; a standard block reads 32 more of
 * them. The `normalMatrix` member sits at the same offset as
 * `DrawUniforms.normalMatrix` so `shadedVertexStageWgsl` can read
 * the same normal data on both structs. Standard names each padded column to
 * store the cutoff in column 1.w and its enable flag in column 2.w.
 *
 * ```text
 * offset  member          contents
 *      0  viewProjection  as DrawUniforms
 *     64  model           as DrawUniforms
 *    128  baseColor       §59 base colour × opacity   (DrawUniforms.color's slot)
 *    144  normalMatrix    as DrawUniforms             (3 columns × vec4 stride)
 *    192  emissive        rgb (§59);                   w dielectric reflectance minus 0.04
 *    208  surface         x metalness, y roughness;    z normalScale - 1, w occlusionStrength - 1
 *    224  clearcoat strength and roughness (vec4 padded)
 *    240  optional 2–4-target morph weights
 *    256  = STANDARD_UNIFORM_BYTES
 * ```
 *
 * 16-byte slots for `wgpu-lights.ts`'s alignment reason: every byte named,
 * none implied (`mat3x3` is three padded columns). The lights, the eye
 * position and §57's `map` bind exactly as the lit family's do
 * (`wgpu-lights.ts`).
 *
 * ## Packed metallic-roughness map (§59)
 *
 * `StandardMaterial.metalRoughnessMap` is sampled here as on WebGL: G is
 * roughness, B is metalness, each a multiply on the scalar factor. Bind-group
 * index is **not** a constant — WebGPU pipeline layouts are an array whose
 * index *is* the group, so an empty slot 2 would make `@group(3)` invalid.
 * Rule, documented also on `wgpu-lights.ts`: **MR at group 3 when albedo
 * occupies group 2, at group 2 when there is no albedo.**
 * `shadedMrBindingWgsl` is the one helper; {@link standardShaderSource}
 * passes `map ? 3 : 2`. Vertex uvs are written when *either* texture is
 * sampled (`shadedVertexStageWgsl(normals, map || metalRoughness || detail)`), matching
 * GL's `useMetalRoughnessMap` without `useMap`.
 *
 * ## Surface group (WP-W4.2): `normalMap` / `occlusionMap` / `emissiveMap`
 *
 * Groups 2 and 3 already hold albedo and metallic-roughness and the
 * four-group budget is full, so no fifth group is added; the three maps ride
 * a widened MR group instead. Final layout:
 *
 * ```text
 * group 0  StandardUniforms (dynamic offset)      group 1  lights (+ shadow)
 * group 2  albedo map (when map) | surface group when no albedo
 * group 3  surface group when albedo present
 * surface group = createSurfaceBindGroupLayout (wgpu-bindings.ts):
 *   binding 0 mrTexture   1 surfaceSampler (shared, filtering)
 *   binding 2 normalTexture  3 occlusionTexture  4 emissiveTexture
 *   bindings 5,6 dielectric weight/color textures, 7,8 their samplers
 * ```
 *
 * MR keeps bindings 0/1, so a draw with any of the three new maps binds this
 * layout *instead of* the 2-entry MR layout, at `map ? 3 : 2`. The shader
 * declares only the bindings its variant samples; the bind group supplies all
 * of them, absent textures as 1x1 defaults ({@link SURFACE_DEFAULT_TEXELS}: white for
 * mr/occlusion/emissive, flat `(0.5, 0.5, 1)` for normal). WebGL's switches
 * are runtime booleans; here each is a compile-time variant flag, so absent
 * maps cost nothing in the shader.
 *
 * Math is `gl-standard.ts`'s: derivative tangent frame from world-position and
 * uv derivatives (`mappedNormal`, derivatives taken before any branch for quad
 * coherence; the sample uses `textureSampleGrad`), `xy` scaled by
 * `1 + normalScaleOffset`; occlusion `mix(1, ao.r, 1 + occlusionStrengthOffset)`
 * multiplies the ambient diffuse term only; `emissive * emissiveMap.rgb`. The
 * two offsets travel in `surface.z` / `surface.w` (spare slots, previously
 * written 0, so a zero default is "no change" exactly as in GL).
 */

import { wgpuClusters, wgpuIes, wgpuProbeGrid } from "./wgpu-ies-registry.js";
import {
  SURFACE_EMISSIVE_BINDING,
  SURFACE_COAT_BINDING,
  SURFACE_COAT_SAMPLER,
  SURFACE_SPECULAR_INTENSITY_BINDING,
  SURFACE_SPECULAR_COLOR_BINDING,
  SURFACE_SPECULAR_INTENSITY_SAMPLER,
  SURFACE_SPECULAR_COLOR_SAMPLER,
  SURFACE_MR_BINDING,
  SURFACE_NORMAL_BINDING,
  SURFACE_OCCLUSION_BINDING,
  SURFACE_SAMPLER_BINDING,
} from "./wgpu-bindings.js";
import {
  GPU_SHADER_STAGE,
  type GpuBindGroupLayout,
  type GpuDevice,
} from "./webgpu-device.js";
import {
  LIGHT_UNIFORM_WGSL,
  HEMISPHERE_IRRADIANCE_WGSL,
  PUNCTUAL_LIGHT_WGSL,
  SHADED_MAP_BIND_GROUP_INDEX,
  SHADED_MAP_BINDING_WGSL,
  SHADED_MR_BIND_GROUP_INDEX,
  shadedMrBindingWgsl,
} from "./wgpu-lights.js";
import { shadedVertexStageWgsl } from "./wgpu-lit.js";
import {
  SHADOW_FACTOR_WGSL,
  SHADOW_LIGHT_UNIFORM_WGSL,
} from "./wgpu-shadow.js";
import {
  FRAGMENT_ENTRY_POINT,
  morphTargetCount,
  type WgpuMorph,
} from "./wgpu-unlit.js";

/** Which of the three surface-detail maps a standard variant samples. */
export interface SurfaceMaps {
  readonly normal: boolean;
  readonly occlusion: boolean;
  readonly emissive: boolean;
  /** Sample each slot with its material UV transform. */
  readonly uvTransform?: boolean;
  /** Selects the live procedural wood color function. */
  readonly wood?: boolean;
  /** Sample dielectric weight and color maps, using white for a missing slot. */
  readonly specularMaps?: boolean;
  readonly transmission?: boolean;
  readonly transmissionMap?: boolean;
  /** Sample independent coat strength, roughness and tangent-space normal. */
  readonly sheenMaps?: boolean;
  readonly clearcoatMaps?: boolean;
  readonly anisotropyFrame?: "uv" | "tangent";
  readonly secondaryUv?: boolean;
}

/** No detail maps — the landed variants, byte-identical. */
export const NO_SURFACE_MAPS: SurfaceMaps = Object.freeze({
  normal: false,
  occlusion: false,
  emissive: false,
});

/**
 * 1x1 RGBA8 texels bound for absent slots of the surface group: white for
 * mr / occlusion / emissive (multiplicative identity), flat tangent-space
 * normal for normal.
 */
export const SURFACE_DEFAULT_TEXELS = Object.freeze({
  metalRoughness: [255, 255, 255, 255],
  normal: [128, 128, 255, 255],
  occlusion: [255, 255, 255, 255],
  emissive: [255, 255, 255, 255],
  specularIntensity: [255, 255, 255, 255],
  specularColor: [255, 255, 255, 255],
  clearcoat: [255, 255, 255, 255],
  clearcoatRoughness: [255, 255, 255, 255],
  sheenColor: [255, 255, 255, 255],
  sheenRoughness: [255, 255, 255, 255],
  sceneColor: [0, 0, 0, 255],
  transmission: [255, 255, 255, 255],
  clearcoatNormal: [128, 128, 255, 255],
} as const);

/**
 * The surface group's WGSL declarations — only the bindings the variant
 * samples (the layout declares all five). The sampler is always declared.
 */
export function surfaceBindingWgsl(
  group: number,
  surface: SurfaceMaps,
  metalRoughness: boolean,
): string {
  const g = String(group);
  const decl = (binding: number, name: string): string =>
    `@group(${g}) @binding(${String(binding)}) var ${name} : texture_2d<f32>;`;
  const lines = [
    `@group(${g}) @binding(${String(SURFACE_SAMPLER_BINDING)}) var surfaceSampler : sampler;`,
  ];
  if (metalRoughness) lines.push(decl(SURFACE_MR_BINDING, "mrTexture"));
  if (surface.normal) lines.push(decl(SURFACE_NORMAL_BINDING, "normalTexture"));
  if (surface.occlusion) {
    lines.push(decl(SURFACE_OCCLUSION_BINDING, "occlusionTexture"));
  }
  if (surface.emissive) {
    lines.push(decl(SURFACE_EMISSIVE_BINDING, "emissiveTexture"));
  }
  if (surface.specularMaps)
    lines.push(
      decl(SURFACE_SPECULAR_INTENSITY_BINDING, "specularIntensityTexture"),
      decl(SURFACE_SPECULAR_COLOR_BINDING, "specularColorTexture"),
      `@group(${g}) @binding(${String(SURFACE_SPECULAR_INTENSITY_SAMPLER)}) var specularIntensitySampler : sampler;`,
      `@group(${g}) @binding(${String(SURFACE_SPECULAR_COLOR_SAMPLER)}) var specularColorSampler : sampler;`,
    );
  if (surface.clearcoatMaps)
    for (const [i, slot] of [
      "clearcoat",
      "clearcoatRoughness",
      "clearcoatNormal",
    ].entries()) {
      lines.push(
        decl(SURFACE_COAT_BINDING + i, slot + "Texture"),
        `@group(${g}) @binding(${SURFACE_COAT_SAMPLER + i}) var ${slot}Sampler : sampler;`,
      );
    }
  if (surface.sheenMaps) {
    for (const [i, name] of ["sheenColor", "sheenRoughness"].entries())
      lines.push(
        decl(19 + i, name + "Texture"),
        `@group(${g}) @binding(${21 + i}) var ${name}Sampler:sampler;`,
      );
  }
  if (surface.transmission)
    lines.push(
      decl(15, "sceneTexture"),
      `@group(${g}) @binding(17) var sceneSampler:sampler;`,
    );
  if (surface.transmissionMap)
    lines.push(
      decl(16, "transmissionTexture"),
      `@group(${g}) @binding(18) var transmissionSampler:sampler;`,
    );
  return lines.join("\n");
}

/** Tangent basis construction shared by native forward and reconstructed material normals. */
export const STANDARD_SURFACE_TANGENT_WGSL = `fn surfaceTangent(n:vec3<f32>,authored:vec4<f32>,dx:vec3<f32>,dy:vec3<f32>,ux:vec2<f32>,uy:vec2<f32>)->vec4<f32>{
  var t = authored.xyz-n*dot(n,authored.xyz);
  var handed=authored.w;
  if(dot(t,t)<1e-10){
    var determinantUV=ux.x*uy.y-ux.y*uy.x;
    t=(dx*uy.y-dy*ux.y)*sign(determinantUV);
    t=t-n*dot(t,n);
    handed=sign(determinantUV*dot(cross(dx,dy),n));

  }
  if(dot(t,t)<1e-10){return vec4<f32>(0.0);}
  return vec4<f32>(normalize(t),handed);
}
`;

/** `gl-standard.ts`'s `mappedNormal`, ported (derivatives passed in, uniform flow). */
export const MAPPED_NORMAL_WGSL = `fn mappedNormal(n:vec3<f32>,authored:vec4<f32>,dx:vec3<f32>,dy:vec3<f32>,ux:vec2<f32>,uy:vec2<f32>,sampled:vec3<f32>,scale:vec2<f32>,flipY:bool)->vec3<f32>{
  let frame=surfaceTangent(n,authored,dx,dy,ux,uy);
  if(frame.w==0.0){return n;}
  let sampledNormal=sampled*2.0-vec3<f32>(1.0);
  let result=frame.xyz*(sampledNormal.x*scale.x)+cross(n,frame.xyz)*frame.w*select(1.0,-1.0,flipY)*(sampledNormal.y*scale.y)+n*sampledNormal.z;
  return select(n,normalize(result),dot(result,result)>1e-20);
}`;

/** Byte offset of `StandardUniforms.viewProjection` — shared with `DrawUniforms`. */
export const STANDARD_VIEW_PROJECTION_OFFSET = 0;

/** Byte offset of `StandardUniforms.model` — shared with `DrawUniforms`. */
export const STANDARD_MODEL_OFFSET = 64;

/** Byte offset of `StandardUniforms.baseColor` — `DrawUniforms.color`'s slot, renamed. */
export const STANDARD_BASE_COLOR_OFFSET = 128;

/** Byte offset of `StandardUniforms.normalMatrix` — `DrawUniforms.normalMatrix`'s slot. */
export const STANDARD_NORMAL_OFFSET = 144;

/** Byte offset of `StandardUniforms.emissive` (rgb; w dielectric reflectance minus 0.04). */
export const STANDARD_EMISSIVE_OFFSET = 192;

/** Byte offset of `StandardUniforms.surface` (x metalness, y roughness; z normalScale - 1, w occlusionStrength - 1). */
export const STANDARD_SURFACE_OFFSET = 208;

/**
 * Size of the `StandardUniforms` block in bytes — the binding size, not the
 * 256-byte stride (`SPRITE_UNIFORM_BYTES`' distinction, restated).
 */
export const STANDARD_UNIFORM_BYTES = 256;

/** Byte offset of clearcoat strength and roughness in the physical material block. */
export const STANDARD_COAT_OFFSET = 224;

/** Three aligned blocks hold the base draw, ten UV transforms and dielectric factors. */
export const STANDARD_UV_UNIFORM_BYTES = 1024;

/**
 * The standard draw's group-0 layout: binding 0, a dynamically-offset uniform
 * buffer of {@link STANDARD_UNIFORM_BYTES}, visible to both stages (the vertex
 * stage reads the matrices, the fragment stage the colour and surface).
 *
 * Created lazily by the renderer's first standard draw — see the module header
 * for why this is a third layout rather than a widened `DrawUniforms`.
 */
export function createStandardBindGroupLayout(
  device: GpuDevice,
  uvTransform = false,
): GpuBindGroupLayout {
  return device.createBindGroupLayout({
    label: "fourJS:standard-uniforms",
    entries: [
      {
        binding: 0,
        visibility: GPU_SHADER_STAGE.VERTEX | GPU_SHADER_STAGE.FRAGMENT,
        buffer: {
          type: "uniform",
          hasDynamicOffset: true,
          minBindingSize: uvTransform
            ? STANDARD_UV_UNIFORM_BYTES
            : STANDARD_UNIFORM_BYTES,
        },
      },
    ],
  });
}

/**
 * The WGSL declaration of the block above — `DRAW_UNIFORM_WGSL`'s discipline:
 * declared layout and read layout side by side in one module.
 *
 * The variable is named `draw`, as every group-0 block in this package is, so
 * the shared vertex stage (`shadedVertexStageWgsl`) splices in unchanged.
 */
export const STANDARD_UNIFORM_WGSL = `struct StandardUniforms {
  viewProjection : mat4x4<f32>,
  model : mat4x4<f32>,
  baseColor : vec4<f32>,
  normalColumn0 : vec4<f32>,
  normalColumn1 : vec4<f32>,
  normalColumn2 : vec4<f32>,
  emissive : vec4<f32>,
  surface : vec4<f32>,
  coat : vec4<f32>,
};

@group(0) @binding(0) var<uniform> draw : StandardUniforms;`;

/** One-target morphs use column zero's padding word in the common standard layout. */
export const MORPH_STANDARD_UNIFORM_WGSL = STANDARD_UNIFORM_WGSL;

/**
 * {@link MORPH_STANDARD_UNIFORM_WGSL} plus the trailing `morphWeights` vec4
 * the 2..4-target variants read (byte offset
 * {@link STANDARD_MORPH_WEIGHTS_OFFSET}, within the 256-byte stride).
 */
export const MORPH_N_STANDARD_UNIFORM_WGSL =
  MORPH_STANDARD_UNIFORM_WGSL.replace(
    "\n};",
    "\n  morphWeights : vec4<f32>,\n};",
  );

/** Byte offset of `morphWeights` in {@link MORPH_N_STANDARD_UNIFORM_WGSL}. */
export const STANDARD_MORPH_WEIGHTS_OFFSET = 240;

const ENVIRONMENT_WGSL = `
@group(1) @binding(3) var environmentMap : texture_cube<f32>;
@group(1) @binding(4) var environmentSampler : sampler;
fn orientEnvironment(d:vec3f,q:vec4f)->vec3f { return d+2.0*cross(q.xyz,cross(q.xyz,d)+q.w*d); }
fn environmentLobe(worldN: vec3<f32>, worldV: vec3<f32>, diffuse: vec3<f32>, backColor:vec3<f32>, f0: vec3<f32>, f90: f32, alpha2: f32, reflectionNormal:vec3<f32>) -> vec3<f32> {
  let q=vec4f(lights.probe[0].w,lights.probe[1].w,lights.probe[2].w,lights.probe[3].w);
  let n=orientEnvironment(worldN,q); let v=orientEnvironment(worldV,q);
  let r = orientEnvironment(reflect(-worldV,reflectionNormal),q);
  let upN = select(vec3<f32>(1,0,0), vec3<f32>(0,0,1), abs(n.z)<0.99);
  let upR = select(vec3<f32>(1,0,0), vec3<f32>(0,0,1), abs(r.z)<0.99);
  let tN = normalize(cross(upN,n));
  let tR = normalize(cross(upR,r));
  let bN = cross(n,tN);
  let bR = cross(r,tR);
  var irradiance = vec3<f32>(0);
  var backIrradiance = vec3<f32>(0);
  var radiance = vec3<f32>(0);
  var weight = 0.0;
  let sampleDirections = lights.counts.w == 0.0 || any(diffuse+backColor != vec3<f32>(0));
  for (var i = 0; i < 32 && sampleDirections; i++) {
    let u = (f32(i)+0.5)/32.0;
    let phi = f32(i)*2.39996323;
    let az = vec2<f32>(cos(phi),sin(phi));
    let d = sqrt(u)*(tN*az.x + bN*az.y) + n*sqrt(1.0-u);
    irradiance += textureSampleLevel(environmentMap,environmentSampler,d,0).rgb;
    if(any(backColor!=vec3<f32>(0.0))){backIrradiance+=textureSampleLevel(environmentMap,environmentSampler,-d,0).rgb;}
    if (lights.counts.w > 0.0) { continue; }
    let hz = sqrt((1.0-u)/(1.0+(alpha2-1.0)*u));
    let h = sqrt(max(0.0,1.0-hz*hz))*(tR*az.x+bR*az.y) + r*hz;
    let l = reflect(-r,h);
    let w = max(dot(r,l),0.0);
    radiance += textureSampleLevel(environmentMap,environmentSampler,l,0).rgb*w;
    weight += w;
  }
  if (lights.counts.w > 0.0) {
    radiance = textureSampleLevel(environmentMap, environmentSampler, r, sqrt(sqrt(alpha2)) * lights.counts.w).rgb;
    weight = 1.0;
  }
  let nv = clamp(dot(n,v),0.0,1.0);
  let fresnel = f0 + (max(vec3<f32>(f90*(1.0-sqrt(sqrt(alpha2)))),f0)-f0)*pow(1.0-nv,5.0);
  return lights.counts.y*((irradiance*diffuse+backIrradiance*backColor)*(1.0-fresnel)/32.0 + radiance*fresnel/max(weight,1e-5));
}`;

/** Direct GGX and Lambert lobes shared by the forward and visibility-buffer material evaluators. */
function directLobeSource(surfaceResponse = ""): string {
  return `const ggxEnergyWords=array<u32,64>(${GGX_ENERGY_WORDS});
fn ggxEnergyAt(p:vec2u)->f32{
  let word=ggxEnergyWords[4u*p.y+p.x/4u];
  return f32((word>>(8u*(p.x%4u)))&255u)/255.0;
}
fn ggxEnergyLoss(rough:f32,nv:f32)->f32{
  let uv=clamp(vec2f(rough,nv)*16.0-0.5,vec2f(0),vec2f(15));
  let lo=vec2u(uv); let hi=min(lo+1u,vec2u(15)); let f=fract(uv);
  let energy=mix(mix(ggxEnergyAt(lo),ggxEnergyAt(vec2u(hi.x,lo.y)),f.x),
    mix(ggxEnergyAt(vec2u(lo.x,hi.y)),ggxEnergyAt(hi),f.x),f.y);
  return 1.0/energy-1.0;
}

fn directLobe(
  n : vec3<f32>,
  v : vec3<f32>,
  l : vec3<f32>,
  nDotL : f32,
  f0 : vec3<f32>,
  f90 : f32,
  alpha2 : f32, film:vec4<f32>, aniso:vec4<f32>,
) -> vec4<f32> {
  let h = normalize(l + v);
  let nDotV = max(dot(n, v), 1e-4);
  let nDotH = max(dot(n, h), 0.0);
  let vDotH = clamp(dot(v, h), 0.0, 1.0);

  let denominator = nDotH * nDotH * (alpha2 - 1.0) + 1.0;
  var distribution = alpha2 / max(denominator * denominator, 1e-8);

  let visibilityV = nDotL * sqrt(nDotV * nDotV * (1.0 - alpha2) + alpha2);
  let visibilityL = nDotV * sqrt(nDotL * nDotL * (1.0 - alpha2) + alpha2);
  var visibility = 0.5 / max(visibilityV + visibilityL, 1e-6);

  if(aniso.w>0.0){
    let tangent=aniso.xyz;
    let bitangent=cross(n,tangent);
    let alphaB=sqrt(alpha2);
    let alphaT=mix(alphaB,1.0,aniso.w*aniso.w);
    let ellipse=vec3<f32>(dot(tangent,h)/alphaT,dot(bitangent,h)/alphaB,nDotH);
    let e=dot(ellipse,ellipse);
    distribution=1.0/max(alphaT*alphaB*e*e,1e-8);
    let lambdaV=nDotL*length(vec3<f32>(alphaT*dot(tangent,v),alphaB*dot(bitangent,v),nDotV));
    let lambdaL=nDotV*length(vec3<f32>(alphaT*dot(tangent,l),alphaB*dot(bitangent,l),nDotL));
    visibility=0.5/max(lambdaV+lambdaL,1e-6);
  }
  let grazing = exp2((-5.55473*vDotH-6.98316)*vDotH);
  let fresnel = mix(f0,vec3<f32>(f90),grazing);
  let specular = vec3<f32>(distribution * visibility) * mix(fresnel,film.rgb,film.a);

  return vec4f(specular,grazing);
}

// Portsmouth et al., EON (JCGT 2025). Lighting already incorporates 1/pi.
fn fonAlbedo(mu:f32, rough:f32, a:f32) -> f32 {
  let x=1.0-mu;
  return a*(1.0+rough*x*(0.0571085289+x*(0.491881867+x*(-0.332181442+x*0.0714429953))));
}
fn eonDiffuse(albedo:vec3<f32>, rough:f32, nv:f32, nl:f32, lv:f32) -> vec3<f32> {
  if(rough<=1e-7){return albedo;}
  let rho=clamp(albedo,vec3<f32>(0.0),vec3<f32>(1.0));
  let a=1.0/(1.0+0.2877934092*rough);
  let average=a*(1.0+0.0724882125*rough);
  let ev=fonAlbedo(nv,rough,a);
  let multi=rho*rho*average/max(vec3<f32>(1e-7),vec3<f32>(1.0)-rho*(1.0-average));
  if(nl<0.0){return rho*ev+multi*(1.0-ev);}
  let el=fonAlbedo(nl,rough,a);
  let s=lv-nl*nv;
  var st=s;
  if(s>0.0){st=s/max(1e-7,max(nl,nv));}
  return rho*a*(1.0+rough*st)+multi*max(1e-7,1.0-ev)*max(1e-7,1.0-el)/max(1e-7,1.0-average);
}

fn layeredLobe(n:vec3<f32>, v:vec3<f32>, l:vec3<f32>, nDotL:f32, diffuseColor:vec3<f32>, dielectric:vec3<f32>, f0:vec3<f32>, f90:f32, alpha2:f32, energyLoss:f32, coat:vec2<f32>,coatNormal:vec3<f32>,sheen:vec4<f32>,film:vec4<f32>,aniso:vec4<f32>,retro:f32) -> vec3<f32> {
  ${surfaceResponse}
  let baseDot=max(nDotL,0.0);
  let coatDot=max(dot(coatNormal,l),0.0);
  var lobe = directLobe(n,v,l,baseDot,f0,f90,alpha2,film,aniso);
  if (retro > 0.0) { lobe=mix(lobe,directLobe(n,reflect(-v,n),l,baseDot,f0,f90,alpha2,film,aniso),retro); }
  let reflected=mix(dielectric,vec3f(f90),lobe.a);
  var base=baseDot*(diffuseColor*(1.0-reflected)+lobe.rgb*(1.0+f0*energyLoss));
  if (any(sheen.rgb>vec3<f32>(0.0)) && baseDot>0.0) {
    let invAlpha=1.0/max(sheen.a*sheen.a,0.0049);
    let nh=clamp(dot(n,normalize(v+l)),0.0,1.0);
    let nv=max(dot(n,v),0.0);
    let d=(2.0+invAlpha)*pow(max(1.0-nh*nh,0.0),0.5*invAlpha)*0.5;
    base=base*(1.0-0.157*max(max(sheen.r,sheen.g),sheen.b))+
      sheen.rgb*baseDot*d/max(4.0*(baseDot+nv-baseDot*nv),1e-6);
  }
  if(coat.x==0.0) { return base; }
  let fresnel = 0.04 + 0.96 * pow(1.0 - clamp(dot(coatNormal,v),0.0,1.0),5.0);
  let r=max(coat.y,MIN_ROUGHNESS);
  return base*(1.0-coat.x*fresnel) + coat.x*
    coatDot * directLobe(coatNormal,v,l,coatDot,vec3<f32>(0.04),1.0,r*r*r*r,vec4<f32>(0.0),vec4<f32>(0.0)).rgb;
}`;
}

/** Physical direct lighting shared by forward and visibility passes. */
export const STANDARD_DIRECT_LOBE_WGSL = directLobeSource();

/**
 * The standard WGSL module for one variant quadruple — the lit family's
 * (`normals`, `map`, WP-R1.7's `shadow`) plus §59's packed metallic-roughness
 * map. `metalRoughness` defaults false so every landed scalar-only module is
 * byte-identical. The vertex stage is the lit family's, over this module's
 * own uniform block, and writes uvs when *either* texture is sampled; both
 * structs carry `normalMatrix` at the same offset so the shared vertex stage
 * reads `draw.normalMatrix` unchanged.
 *
 * The fragment stage is `STANDARD_FRAGMENT_SHADER_SOURCE`'s arithmetic in its
 * order: the base sample, the diffuse/F0 split, ambient into the diffuse lobe,
 * then — under the normal-length guard — the shared `directLobe` evaluated
 * once for the directional light and once per punctual light, each multiplied
 * by its irradiance and cosine *at the call site*, exactly as the GL refactor
 * keeps the directional term the pre-R-17 expression. Emissive is added last,
 * outside every guard, so a normal-less or back-facing surface still glows.
 */
export function standardShaderSource(
  normals: boolean,
  map: boolean,
  shadow = false,
  metalRoughness = false,
  surface: SurfaceMaps = NO_SURFACE_MAPS,
  morph?: WgpuMorph,
  instanced = false,
  environment = false,
  vertexColors = false,
): string {
  const detail =
    surface.normal ||
    surface.occlusion ||
    surface.emissive ||
    surface.specularMaps === true ||
    surface.sheenMaps === true ||
    surface.clearcoatMaps === true ||
    surface.transmissionMap === true;
  const surfaceGroupUsed = detail || surface.transmission;
  const surfaceGroup = map
    ? SHADED_MR_BIND_GROUP_INDEX
    : SHADED_MAP_BIND_GROUP_INDEX;
  let drawBlock =
    morph === undefined
      ? STANDARD_UNIFORM_WGSL
      : morphTargetCount(morph) === 1
        ? MORPH_STANDARD_UNIFORM_WGSL
        : MORPH_N_STANDARD_UNIFORM_WGSL;
  if (surface.uvTransform) {
    drawBlock = drawBlock.replace(
      "\n};",
      "\n  @align(256) uvRows : array<vec4<f32>, 40>,\n  specularFactors : vec4<f32>,\n  transmissionParams:vec4<f32>,\n  sheenFactors:vec4<f32>,\n  volumeAttenuation:vec4<f32>,\n  filmFactors:vec4<f32>,\n  anisotropyFactors:vec4<f32>,\n  dispersion:f32,\n diffuseFlags:f32,\n diffuseRoughness:f32,\n lightMapIntensity:f32,\n diffuseTransmissionFactors:vec4<f32>,\n};",
    );
    drawBlock += `
fn materialUv(${surface.secondaryUv ? "primary: vec2<f32>, secondary: vec2<f32>" : "uv: vec2<f32>"}, row: u32) -> vec2<f32> {
  ${surface.secondaryUv ? "let uv=select(primary,secondary,draw.uvRows[row].w==1.0);" : ""}
  let p = vec3<f32>(uv, 1.0);
  return uv + vec2<f32>(dot(draw.uvRows[row].xyz, p), dot(draw.uvRows[row + 1u].xyz, p));
}`;
  }
  const uv = (slot: number): string =>
    surface.uvTransform
      ? `materialUv(input.uv, ${surface.secondaryUv ? "input.uv1, " : ""}${slot * 2}u)`
      : "input.uv";
  const lightUv = surface.secondaryUv
    ? "select(input.uv,input.uv1,(u32(draw.diffuseFlags)&8u)!=0u)"
    : "input.uv";
  const source = `${drawBlock}

${shadow ? SHADOW_LIGHT_UNIFORM_WGSL : LIGHT_UNIFORM_WGSL}${
    map
      ? `

${SHADED_MAP_BINDING_WGSL}`
      : ""
  }${
    metalRoughness
      ? `

${
  surfaceGroupUsed
    ? surfaceBindingWgsl(surfaceGroup, surface, true)
    : shadedMrBindingWgsl(surfaceGroup)
}`
      : surfaceGroupUsed
        ? `

${surfaceBindingWgsl(surfaceGroup, surface, false)}`
        : ""
  }

${shadedVertexStageWgsl(normals, map || metalRoughness || detail || surface.anisotropyFrame === "uv", morph, instanced, true, vertexColors, surface.secondaryUv, surface.anisotropyFrame === "tangent", true)}

${wgpuIes?.shader(PUNCTUAL_LIGHT_WGSL) ?? PUNCTUAL_LIGHT_WGSL}

${wgpuProbeGrid?.shader(HEMISPHERE_IRRADIANCE_WGSL) ?? HEMISPHERE_IRRADIANCE_WGSL}${
    shadow
      ? `

${SHADOW_FACTOR_WGSL}`
      : ""
  }

const DIELECTRIC_F0 : f32 = 0.04;
const MIN_ROUGHNESS : f32 = 0.045;${surface.normal || surface.clearcoatMaps ? `\n\n${MAPPED_NORMAL_WGSL}` : ""}

${environment ? ENVIRONMENT_WGSL : ""}

${IRIDESCENCE_WGSL}

${STANDARD_SURFACE_TANGENT_WGSL}
fn anisotropyFrame(n:vec3<f32>,authored:vec4<f32>,dx:vec3<f32>,dy:vec3<f32>,ux:vec2<f32>,uy:vec2<f32>,sampleValue:vec3<f32>,factors:vec4<f32>)->vec4<f32>{
  if(factors.x<=0.0){return vec4<f32>(0.0);}
  var frame=surfaceTangent(n,authored,dx,dy,ux,uy);
  if(frame.w==0.0){frame=vec4<f32>(normalize(cross(n,select(vec3<f32>(0,1,0),vec3<f32>(0,0,1),abs(n.z)<0.9))),1.0);}
  let t=frame.xyz; let b=cross(n,t)*frame.w;
  var dir=sampleValue.rg*2.0-vec2<f32>(1.0);
  if(dot(dir,dir)<1e-6){dir=vec2<f32>(1.0,0.0);}
  if(factors.w<0.0){dir.y=-dir.y;}
  dir=normalize(dir);
  var rotated=vec2<f32>(factors.y*dir.x-factors.z*dir.y,factors.z*dir.x+factors.y*dir.y);
  return vec4<f32>(t*rotated.x+b*rotated.y,factors.x*sampleValue.b);
}
@diagnostic(off, derivative_uniformity)
fn toonResponse(nDotL:f32) -> f32 {
  let u = nDotL * 0.5 + 0.5;
  ${metalRoughness ? `return textureSample(mrTexture, ${surfaceGroupUsed ? "surfaceSampler" : "mrSampler"}, vec2<f32>(u,0.0)).r;` : `let width=max(0.5*fwidth(u),1e-6); return mix(0.7,1.0,smoothstep(0.7-width,0.7+width,u));`}
}
${directLobeSource("if (draw.normalColumn2.w < 0.0) { return diffuseColor * toonResponse(nDotL); }")}

${
  surface.transmission
    ? `
fn transmissionRay(position:vec3<f32>,v:vec3<f32>,n:vec3<f32>,scaledThickness:vec3<f32>,rough:f32,eta:f32)->vec3<f32> {
  let ray=refract(-v,n,eta);
  let path=ray*scaledThickness;
  let exitClip=draw.viewProjection*vec4<f32>(position+path,1.0);
  let sceneUv=vec2<f32>(0.5)+vec2<f32>(0.5,-0.5)*exitClip.xy/exitClip.w;
  let spread=vec2<f32>(rough*rough*(1.0-eta)*16.0)/vec2<f32>(textureDimensions(sceneTexture));
  var transmittedColor=textureSampleLevel(sceneTexture,sceneSampler,sceneUv,0.0).rgb;
  if (spread.x>0.0) {
    transmittedColor=0.4*transmittedColor+0.15*(textureSampleLevel(sceneTexture,sceneSampler,sceneUv+spread,0.0).rgb+textureSampleLevel(sceneTexture,sceneSampler,sceneUv-spread,0.0).rgb+
      textureSampleLevel(sceneTexture,sceneSampler,sceneUv+vec2<f32>(spread.x,-spread.y),0.0).rgb+textureSampleLevel(sceneTexture,sceneSampler,sceneUv+vec2<f32>(-spread.x,spread.y),0.0).rgb);
  }
  let absorption=length(path)*draw.volumeAttenuation.w;
  if(absorption>0.0){transmittedColor*=pow(draw.volumeAttenuation.rgb,vec3<f32>(absorption));}
  return transmittedColor;
}
`
    : ""
}
${ALPHA_HASH_WGSL}
${map && surface.wood ? (woodShaders?.wgsl ?? "") : ""}
@fragment
fn ${FRAGMENT_ENTRY_POINT}(input : VertexOutput, @builtin(front_facing) front:bool) -> @location(0) vec4<f32> {
  // Y increases downwards in WebGPU fragment coordinates.
  let surfaceNormal=select(input.normal*select(-1.0,1.0,front),cross(dpdy(input.worldPosition),dpdx(input.worldPosition)),(u32(draw.coat.w)&16u)!=0u);
${
  surface.normal || surface.clearcoatMaps
    ? `  let wpdx = dpdx(input.worldPosition);
  let wpdy = dpdy(input.worldPosition);
  let uvdx = dpdx(${uv(3)});
  let uvdy = dpdy(${uv(3)});
`
    : ""
}${
    surface.uvTransform
      ? `
  let anisoDx=dpdx(input.worldPosition); let anisoDy=dpdy(input.worldPosition);
  ${map || metalRoughness || detail || surface.anisotropyFrame === "uv" ? "let anisoU=dpdx(input.uv); let anisoV=dpdy(input.uv);" : "let anisoU=vec2<f32>(0.0); let anisoV=vec2<f32>(0.0);"}`
      : ""
  }  var base = draw.baseColor${vertexColors ? " * input.color" : ""};${
    map
      ? `
  ${
    surface.wood
      ? `let eye=vec3f(lights.probe[4].w,lights.probe[5].w,lights.probe[6].w);
    base=vec4f(base.rgb*woodAlbedo(input.hashPosition,distance(eye,input.worldPosition)),base.a);`
      : `base = base * textureSample(mapTexture, mapSampler, ${uv(0)});`
  }`
      : ""
  }
  var result = base;
  let hashed=abs(draw.normalColumn2.w)>=32.0;
  let mode = select(draw.normalColumn2.w,draw.normalColumn2.w-sign(draw.normalColumn2.w)*32.0,hashed);
  if (mode>=5.0) {
    let coverage=draw.baseColor.a${vertexColors ? " * input.color.a" : ""}${surface.specularMaps ? ` * textureSample(specularIntensityTexture,specularIntensitySampler,${uv(0)}).a` : ""};
    if(hashed && coverage<hashThreshold(input.hashPosition)){discard;}
    if((u32(mode)%2u)==0u && coverage<draw.normalColumn1.w){discard;}
    if(mode>=13.0){
      let rgb=${surface.sheenMaps ? `textureSample(sheenColorTexture,sheenColorSampler,${lightUv}).rgb` : "vec3f(0)"};
      let exponent=clamp(ceil(log2(max(1e-38,max(rgb.r,max(rgb.g,rgb.b))))),-126.0,127.0);
      return vec4f(rgb*exp2(-exponent),(exponent+127.0)/255.0);
    }
    if(mode>=11.0){return vec4<f32>(${surface.sheenMaps ? `textureSample(sheenColorTexture,sheenColorSampler,${uv(4)}).r,textureSample(sheenRoughnessTexture,sheenRoughnessSampler,${uv(13)}).g` : "1.0,1.0"},${map ? `textureSample(mapTexture,mapSampler,${uv(19)}).r` : "1.0"},1.0);}
    if(mode>=9.0){return ${surface.sheenMaps ? `vec4<f32>(textureSample(sheenColorTexture,sheenColorSampler,${uv(18)}).rgb,textureSample(sheenRoughnessTexture,sheenRoughnessSampler,${uv(17)}).a)` : "vec4<f32>(1.0)"};}
    if(mode>=7.0){ return ${surface.sheenMaps ? `vec4<f32>(textureSample(sheenColorTexture,sheenColorSampler,${uv(16)}).rgb,textureSample(sheenRoughnessTexture,sheenRoughnessSampler,${uv(12)}).a)` : "vec4<f32>(1.0)"}; }
    return vec4<f32>(${surface.transmissionMap ? `textureSample(transmissionTexture,transmissionSampler,${uv(10)}).r` : "1.0"}, ${map ? `textureSample(mapTexture,mapSampler,${uv(13)}).g` : "1.0"},${surface.sheenMaps ? `textureSample(sheenColorTexture,sheenColorSampler,${uv(14)}).r,textureSample(sheenRoughnessTexture,sheenRoughnessSampler,${uv(15)}).g` : "1.0,1.0"});
  }
  if(hashed && base.a<hashThreshold(input.hashPosition)){discard;}
  if (mode < 2.0) {
  let albedo = base.rgb;${
    metalRoughness
      ? `
  var metalness = draw.surface.x;
  var roughness = draw.surface.y;
  let mr = textureSample(mrTexture, ${surfaceGroupUsed ? "surfaceSampler" : "mrSampler"}, ${uv(1)});
  ${
    surface.uvTransform
      ? `let split = u32(draw.uvRows[21].w);
  if (split != 2u) { roughness *= mr.g; }
  if (split == 0u) { metalness *= mr.b; }
  else if ((split & 2u) != 0u) {
    let coord = ${surface.secondaryUv ? "select(input.uv,input.uv1,draw.uvRows[13].w==1.0)" : "input.uv"};
    let p = vec3f(coord,1.0);
    let adjusted = coord + vec2f(dot(vec3f(draw.uvRows[7].w,draw.uvRows[9].w,draw.uvRows[11].w),p),dot(vec3f(draw.uvRows[15].w,draw.uvRows[17].w,draw.uvRows[19].w),p));
    metalness *= textureSample(mrTexture, ${surfaceGroupUsed ? "surfaceSampler" : "mrSampler"}, adjusted).b;
  }`
      : `metalness = metalness * mr.b;
  roughness = roughness * mr.g;`
  }`
      : `
  let metalness = draw.surface.x;`
  }
  var filmMaps=vec2<f32>(1.0);
  ${surface.transmission ? `var transmitted=draw.transmissionParams.x; var thickness=draw.transmissionParams.y;` : ""}
  ${
    surface.transmissionMap && surface.uvTransform
      ? `
    let entry=draw.viewProjection*vec4<f32>(input.worldPosition,1.0);
    let projected=vec2<f32>(0.5)+vec2<f32>(0.5,-0.5)*entry.xy/entry.w;
    let isField=draw.transmissionParams.w>0.0;
    let field=textureSample(transmissionTexture,transmissionSampler,select(${uv(10)},projected,isField));
    filmMaps=select(vec2<f32>(1.0),field.ba,isField);
    ${surface.transmission ? "transmitted*=field.r; thickness*=select(1.0,field.g,isField);" : ""}`
      : ""
  }
  var scatter=${surface.uvTransform ? "draw.diffuseTransmissionFactors" : "vec4<f32>(0.0)"};
  var auxiliary=vec3<f32>(1.0);
  var baked=vec3f(0);
  ${
    surface.occlusion
      ? surface.uvTransform
        ? `
  let flags=u32(draw.diffuseFlags);
  let field=flags&3u;
  let lightMapped=(flags&4u)!=0u;
  if(field!=0u) {
    let entry=draw.viewProjection*vec4<f32>(input.worldPosition,1.0);
    var projected=vec2<f32>(0.5)+vec2<f32>(0.5,-0.5)*entry.xy/entry.w;
    let panels=f32(field)+select(0.0,1.0,lightMapped);
    projected.x/=panels;
    if(field==2u){auxiliary=textureSampleLevel(occlusionTexture,surfaceSampler,projected+vec2f(1.0/panels,0),0.0).rgb;}
    if(lightMapped){
      let rgbe=textureSampleLevel(occlusionTexture,surfaceSampler,projected+vec2f(1.0-1.0/panels,0),0.0);
      baked=rgbe.rgb*exp2(round(rgbe.a*255.0)-127.0);
    }
    scatter*=textureSampleLevel(occlusionTexture,surfaceSampler,projected,0.0);
  } else if(lightMapped){baked=textureSample(occlusionTexture,surfaceSampler,${lightUv}).rgb;} else { auxiliary.r=textureSample(occlusionTexture,surfaceSampler,${uv(4)}).r; }`
        : `auxiliary.r=textureSample(occlusionTexture,surfaceSampler,${uv(4)}).r;`
      : ""
  }
  let diffuseWeight=(1.0-metalness)${surface.transmission ? "*(1.0-transmitted)" : ""};
  let frontWeight=diffuseWeight*(1.0-scatter.a);
  var backColor=scatter.rgb*diffuseWeight*scatter.a;
  var directionSample=vec3<f32>(1.0,0.5,1.0);
  var sheen = ${surface.uvTransform ? "draw.sheenFactors" : "vec4<f32>(0.0)"};
  ${
    surface.sheenMaps
      ? `let sheenColorValue=textureSample(sheenColorTexture,sheenColorSampler,${uv(11)}).rgb;
    ${
      surface.uvTransform
        ? `let entryDir=draw.viewProjection*vec4<f32>(input.worldPosition,1.0);
    let directional=draw.anisotropyFactors.w!=0.0;
    let coord=select(${uv(12)},vec2<f32>(0.5)+vec2<f32>(0.5,-0.5)*entryDir.xy/entryDir.w,directional);
    let field=textureSample(sheenRoughnessTexture,sheenRoughnessSampler,coord);
    directionSample=select(directionSample,field.rgb,directional);
    sheen*=vec4<f32>(sheenColorValue,field.a);`
        : `sheen*=vec4<f32>(sheenColorValue,textureSample(sheenRoughnessTexture,sheenRoughnessSampler,${uv(12)}).a);`
    }`
      : ""
  }
  var specularFactors = ${surface.uvTransform ? "draw.specularFactors" : "vec4<f32>(1.0)"};${
    surface.specularMaps
      ? `
  specularFactors *= vec4<f32>(textureSample(specularColorTexture, specularColorSampler, ${uv(6)}).rgb, textureSample(specularIntensityTexture, specularIntensitySampler, ${uv(5)}).a);`
      : ""
  }
  let dielectric=min(vec3<f32>(1.0), (DIELECTRIC_F0 + draw.emissive.w) * specularFactors.rgb) * specularFactors.a;
  let f0 = mix(dielectric, albedo, metalness);
  let f90 = mix(specularFactors.a, 1.0, metalness);
  let normalLength = length(surfaceNormal);
  var nHemi=select(vec3f(0),surfaceNormal/normalLength, normalLength>0.0);
  var coatNormal = nHemi;
  var coat = draw.coat.xy;${
    surface.clearcoatMaps
      ? `
  coat *= vec2<f32>(textureSample(clearcoatTexture,clearcoatSampler,${uv(7)}).r,textureSample(clearcoatRoughnessTexture,clearcoatRoughnessSampler,${uv(8)}).g);
  let coatUv=${uv(9)};
  let coatDx=dpdx(coatUv); let coatDy=dpdy(coatUv);
  let coatSample=textureSampleGrad(clearcoatNormalTexture,clearcoatNormalSampler,coatUv,coatDx,coatDy).xyz;
  if ((u32(draw.coat.w)&1u)!=0u && normalLength > 0.0) {
    coatNormal = mappedNormal(coatNormal, ${surface.anisotropyFrame === "tangent" ? "input.tangent" : "vec4<f32>(0.0)"}, wpdx, wpdy, coatDx, coatDy, coatSample, vec2f(draw.coat.z,${surface.uvTransform ? "draw.uvRows[5].w" : "draw.coat.z"}),(u32(draw.coat.w)&4u)!=0u);
  }`
      : ""
  }${
    surface.normal
      ? `
  if (normalLength > 0.0) {
    if ((u32(draw.coat.w)&8u)!=0u) {
      let uv = ${uv(3)};
      let h = textureSampleGrad(normalTexture,surfaceSampler,uv,uvdx,uvdy).r;
      let hx = textureSampleGrad(normalTexture,surfaceSampler,uv+uvdx,uvdx,uvdy).r-h;
      let hy = textureSampleGrad(normalTexture,surfaceSampler,uv+uvdy,uvdx,uvdy).r-h;
      let r1 = cross(wpdy,nHemi); let r2 = cross(nHemi,wpdx);
      let det = dot(wpdx,r1);
      if (abs(det)>0.0) { nHemi=normalize(abs(det)*nHemi-sign(det)*(1.0+draw.surface.z)*(hx*r1+hy*r2)); }
    } else {
    nHemi = mappedNormal(nHemi, ${surface.anisotropyFrame === "tangent" ? "input.tangent" : "vec4<f32>(0.0)"}, wpdx, wpdy, uvdx, uvdy, textureSampleGrad(normalTexture,surfaceSampler,${uv(3)},uvdx,uvdy).xyz,vec2f(1.0+draw.surface.z,${surface.uvTransform ? "draw.uvRows[3].w" : "1.0+draw.surface.z"}),(u32(draw.coat.w)&2u)!=0u);
    }
  }`
      : ""
  }${
    surface.occlusion
      ? `
  let occlusion = mix(1.0, auxiliary.r, 1.0 + draw.surface.w);`
      : ""
  }
  if(scatter.a>0.0 && dot(nHemi,lights.cameraPosition.xyz-input.worldPosition*(1.0-lights.hemisphereGround.w))<0.0){nHemi=-nHemi;}
  ${
    surface.uvTransform
      ? `if(scatter.a>0.0 && draw.transmissionParams.y>0.0 && draw.volumeAttenuation.w>0.0){
    let localProjection=vec3<f32>(dot(draw.model[0].xyz,nHemi),dot(draw.model[1].xyz,nHemi),dot(draw.model[2].xyz,nHemi));
    let distance=length(localProjection)*draw.transmissionParams.y*auxiliary.g;
    if(distance>0.0) {backColor*=pow(draw.volumeAttenuation.rgb,vec3<f32>(distance*draw.volumeAttenuation.w));}
  }`
      : ""
  }
  var coatTransmission = 1.0;
  let diffuseRough= ${surface.uvTransform ? "draw.diffuseRoughness" : "0.0"}*auxiliary.b;
  let diffuseNV=clamp(dot(nHemi,normalize(lights.cameraPosition.xyz-input.worldPosition*(1.0-lights.hemisphereGround.w))),0.0,1.0);
  let diffuseColor=eonDiffuse(albedo,diffuseRough,diffuseNV,-1.0,0.0)*frontWeight;
  var shaded = (lights.ambientColor.xyz + hemisphereAmbient(normalLength, nHemi,input.worldPosition)${surface.uvTransform && surface.occlusion ? " + baked * (draw.lightMapIntensity / 3.14159265359)" : ""}) * diffuseColor${surface.occlusion ? " * occlusion" : ""};
  if(scatter.a>0.0){shaded += (lights.ambientColor.xyz + hemisphereAmbient(normalLength,-nHemi,input.worldPosition))*backColor${surface.occlusion ? " * occlusion" : ""};}
  if (normalLength > 0.0) {
    let n = nHemi;
    let v = normalize(lights.cameraPosition.xyz - input.worldPosition*(1.0-lights.hemisphereGround.w));
    var aniso=vec4<f32>(0.0);
    ${surface.uvTransform ? `aniso=anisotropyFrame(n,${surface.anisotropyFrame === "tangent" ? "input.tangent" : "vec4<f32>(0.0)"},anisoDx,anisoDy,anisoU,anisoV,directionSample,draw.anisotropyFactors);` : ""}
    var film=vec4<f32>(0.0);
    var indirectF0=f0;
    ${
      surface.uvTransform
        ? `
    let filmWeight=draw.filmFactors.x*filmMaps.x;
    let filmThickness=mix(draw.filmFactors.z,draw.filmFactors.w,filmMaps.y);
    if (filmWeight>0.0 && filmThickness>0.0) {
      let nv=clamp(dot(n,v),0.0,1.0);
      let reflection=mix(filmReflectance(draw.filmFactors.y,nv,filmThickness,dielectric),filmReflectance(draw.filmFactors.y,nv,filmThickness,albedo),metalness);
      film=vec4<f32>(reflection,filmWeight);
      let grazing=pow(1.0-nv,5.0);
      indirectF0=mix(f0,clamp((reflection-vec3<f32>(grazing))/max(1.0-grazing,1e-5),vec3<f32>(0.0),vec3<f32>(1.0)),filmWeight);
    }`
        : ""
    }

    coatTransmission = 1.0 - coat.x * (0.04 + 0.96 * pow(1.0-clamp(dot(coatNormal,v),0.0,1.0),5.0));
    shaded *= coatTransmission;${
      surface.transmission
        ? `
    let scale=vec3<f32>(length(draw.model[0].xyz),length(draw.model[1].xyz),length(draw.model[2].xyz));
    let rough = ${metalRoughness ? "roughness" : "draw.surface.y"};
    let eta=draw.transmissionParams.z;
    let scaledThickness=scale*thickness;
    var transmittedColor=transmissionRay(input.worldPosition,v,n,scaledThickness,rough,eta);
    if(draw.dispersion>0.0 && eta>0.0 && eta<1.0) {
      let shift=(1.0-eta)*draw.dispersion*0.025;
      transmittedColor.r=transmissionRay(input.worldPosition,v,n,scaledThickness,rough,eta/max(eta,1.0-shift)).r;
      transmittedColor.b=transmissionRay(input.worldPosition,v,n,scaledThickness,rough,eta/(1.0+shift)).b;
    }
    let fresnel=mix(mix(f0,vec3<f32>(f90),pow(1.0-clamp(dot(n,v),0.0,1.0),5.0)),film.rgb,film.a);
    shaded+=transmittedColor*albedo*(1.0-metalness)*transmitted*(1.0-fresnel)*coatTransmission;`
        : ""
    }
    var alpha = max(${metalRoughness ? "roughness" : "draw.surface.y"}, MIN_ROUGHNESS);
    let energyLoss=ggxEnergyLoss(alpha,dot(n,v));
    alpha = alpha * alpha;
    let alpha2 = alpha * alpha;${
      environment
        ? `
      if (mode >= 0.0) {
      let sr=sheen.a;
      let sr2=sr*sr;
      let inv=1.0/(sr+0.1);
      let a=-1.9362+1.0678*sr+0.4573*sr2-0.8469*inv;
      let b=-0.6014+0.5538*sr-0.4670*sr2-0.1255*inv;
      let sheenEnergy=clamp(exp(a*clamp(dot(n,v),0.0,1.0)+b),0.0,1.0);
        var reflectionNormal=n;
    if(aniso.w>0.0){
      var b=cross(n,aniso.xyz);
      var projected=v-b*dot(b,v);
      let bend=1.0-aniso.w*(1.0-${metalRoughness ? "roughness" : "draw.surface.y"});
      if(dot(projected,projected)>1e-10){reflectionNormal=normalize(mix(normalize(projected),n,bend*bend*bend*bend));}
    }
var indirect = environmentLobe(n, v, diffuseColor*(1.0-0.157*max(max(sheen.r,sheen.g),sheen.b))+sheen.rgb*sheenEnergy, backColor, indirectF0, f90, pow(${metalRoughness ? "roughness" : "draw.surface.y"},4.0),reflectionNormal) * coatTransmission;
    ${surface.uvTransform ? `if (draw.uvRows[1].w > 0.0) { indirect=mix(indirect, environmentLobe(n, v, diffuseColor*(1.0-0.157*max(max(sheen.r,sheen.g),sheen.b))+sheen.rgb*sheenEnergy, backColor, indirectF0, f90, pow(${metalRoughness ? "roughness" : "draw.surface.y"},4.0),v) * coatTransmission, draw.uvRows[1].w); }` : ""}
    if (coat.x > 0.0) {
      indirect += coat.x * environmentLobe(coatNormal,v,vec3<f32>(0),vec3<f32>(0),vec3<f32>(0.04),1.0,pow(coat.y,4.0),coatNormal);
    }
    shaded += indirect${surface.occlusion ? " * occlusion" : ""}; }`
        : ""
    }


    let l = -lights.lightDirection.xyz;
    let nDotL = dot(n, l);
    if(nDotL<0.0 && scatter.a>0.0){
      shaded+=backColor*(-nDotL)*lights.lightColor.xyz*coatTransmission${shadow ? "*shadowFactor(input.worldPosition,-n)" : ""};
    }
    if (mode < 0.0 || nDotL > 0.0 || (coat.x>0.0 && dot(coatNormal,l)>0.0)) {
      ${
        shadow
          ? `var direct = layeredLobe(n, v, l, nDotL, eonDiffuse(albedo,diffuseRough,diffuseNV,max(0.0,nDotL),dot(l,v))*frontWeight, dielectric, f0, f90, alpha2,energyLoss,coat,coatNormal,sheen,film,aniso,${surface.uvTransform ? "draw.uvRows[1].w" : "0.0"})
        * lights.lightColor.xyz;
      direct = direct * shadowFactor(input.worldPosition, n);
      shaded = shaded + direct;`
          : `shaded = shaded + layeredLobe(n, v, l, nDotL, eonDiffuse(albedo,diffuseRough,diffuseNV,max(0.0,nDotL),dot(l,v))*frontWeight, dielectric, f0, f90, alpha2,energyLoss,coat,coatNormal,sheen,film,aniso,${surface.uvTransform ? "draw.uvRows[1].w" : "0.0"})
        * lights.lightColor.xyz;`
      }
    }

    let punctualCount = i32(lights.counts.x);
    for (var index = 0; index < punctualCount; index = index + 1) {
      let samples = select(1, 16, lights.punctualParams[index].w < 0.0);
      for (var sampleIndex = 0; sampleIndex < samples; sampleIndex++) {
      let punctual = samplePunctualLight(index, input.worldPosition, sampleIndex);
      let pnDotL = dot(n, punctual.direction);
      if(pnDotL<0.0 && scatter.a>0.0){
        shaded+=backColor*(-pnDotL)*punctual.irradiance*coatTransmission${shadow ? "*punctualShadowFactor(index,input.worldPosition,-n)" : ""};
      }
      if (mode < 0.0 || pnDotL > 0.0 || (coat.x>0.0 && dot(coatNormal,punctual.direction)>0.0)) {
        shaded = shaded
          + layeredLobe(n, v, punctual.direction, pnDotL, eonDiffuse(albedo,diffuseRough,diffuseNV,max(0.0,pnDotL),dot(punctual.direction,v))*frontWeight, dielectric, f0, f90, alpha2,energyLoss,coat,coatNormal,sheen,film,aniso,${surface.uvTransform ? "draw.uvRows[1].w" : "0.0"})
          * punctual.irradiance${
            shadow
              ? `
          * punctualShadowFactor(index, input.worldPosition, n)`
              : ""
          };
      }
      }
    }
  }

  result = vec4<f32>(shaded + coatTransmission * ${
    surface.emissive
      ? `draw.emissive.xyz * textureSample(emissiveTexture, surfaceSampler, ${uv(2)}).rgb`
      : "draw.emissive.xyz"
  }, base.a);
  }
  if (mode == -2.0 || mode == 1.0 || mode == 4.0) {
    let cutoff=draw.normalColumn1.w;
    if(cutoff<0.0){
      let edge=-1.0-cutoff;
      result.a=smoothstep(edge,edge+max(fwidth(base.a),1e-6),base.a);
      if(result.a==0.0){discard;}
    } else {
      if (base.a < cutoff) { discard; }
      result.a = 1.0;
    }
  } else if (mode == 2.0) {
    result.a = 1.0;
  }
  if(hashed){result.a=1.0;}
  return result;
}
`;
  return wgpuClusters?.shader(source) ?? source;
}
