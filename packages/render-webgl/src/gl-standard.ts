import { GGX_ENERGY_WORDS, woodShaders } from "@fourjs/render";
import { glClusters } from "./gl-cluster-registry.js";
import { ALPHA_HASH_GLSL } from "./alpha-hash.js";
import { IRIDESCENCE_GLSL } from "./gl-iridescence.js";
import { useFogProgram } from "./gl-program.js";
/**
 * The metallic-roughness pipeline (§59, §68) — this backend's sixth program,
 * added by R-13 on 2026-08-08.
 *
 * `@fourjs/materials`' `StandardMaterial` says *what* the surface is; this module
 * says how WebGL 2 shades it. The division is `gl-program.ts`'s throughout:
 * the material carries numbers and a texture, the program carries the uniform
 * locations and the two shader stages, and `webgl-renderer.ts` carries the draw
 * loop that moves one into the other.
 *
 * It lives in a file of its own, as `gl-particles.ts` and `gl-effect.ts` do,
 * rather than joining the three pipelines in `gl-program.ts`: those three were
 * written together and share their vertex conventions with each other, while
 * every pipeline added since has been a separate concern with its own shader
 * pair. Its vertex arrays are still `gl-geometry.ts`'s — position at
 * `POSITION_ATTRIBUTE_LOCATION`, normal at `NORMAL_ATTRIBUTE_LOCATION`, uv at
 * `UV_ATTRIBUTE_LOCATION` — so
 * one geometry cache serves all six programs and a mesh can be moved between
 * the lit and the standard family without re-uploading anything.
 *
 * ## The BRDF, and why it is written this way (§59)
 *
 * Cook-Torrance over the metallic-roughness parameterization glTF defines:
 *
 * ```text
 * albedo   = baseColor × map
 * diffuse  = albedo × (1 − metalness)
 * F0       = mix(dielectricReflectance, albedo, metalness)
 * α        = roughness²
 * D        = α² / (NdotH²(α² − 1) + 1)²          GGX, with 1/π folded out
 * V        = 0.5 / (NdotL·√(NdotV²(1−α²)+α²) + NdotV·√(NdotL²(1−α²)+α²))
 * F        = F0 + (1 − F0)(1 − VdotH)⁵           Schlick
 * emit     = emissive × emissiveMap
 * direct   = (diffuse·(1−dielectricFresnel) + D·V·F·energyCompensation)·lightColor·NdotL
 * out.a    = albedo.a
 * ```
 *
 * Three choices in there are this engine's rather than the literature's, and
 * each is load-bearing:
 *
 * 1. **No `1/π` on either lobe.** The textbook diffuse BRDF is `albedo/π` and
 *    the textbook `D` carries a `1/π`; both are dropped here, which is the same
 *    thing as declaring that this engine's light colour × intensity is already
 *    an irradiance divided by π. That is exactly the convention `LitProgram`
 *    has used since 2026-08-04 (`fragment = color × lightColor × N·−L`), so a
 *    fully-rough dielectric `StandardMaterial` and a `LitMaterial` under the
 *    same light differ only by the specular lobe — which is what lets the two
 *    families sit in one scene and read as one lighting model. Dropping the
 *    `1/π` from *both* lobes also leaves the diffuse-to-specular ratio exactly
 *    where physics puts it; it is a change of light units, not of the BRDF.
 * 2. **Ambient reaches the diffuse lobe only.** There is no environment to
 *    reflect (§68's image-based lighting is staged), so a pure metal — which
 *    has no diffuse lobe at all — renders black under ambient light alone. That
 *    is physically what a mirror in a featureless void looks like; inventing an
 *    `F0 × ambient` term to avoid it would be a lie the day IBL lands and the
 *    real reflection replaces it.
 * 3. **Roughness is floored, not clamped.** `roughness: 0` makes `α² = 0` and
 *    `D` evaluate `0/0` at the exact highlight centre, i.e. NaN across a pixel.
 *    The floor is applied **in the shader**, where the division happens; the
 *    material itself deliberately does not clamp, because clamping authored
 *    data is the thing `UnlitMaterial` refused to do in WP-3.3.
 *
 * ## Colour space (§60a)
 *
 * The same **linear working space** every other pipeline in this backend works
 * in: plain 0…1 numbers, straight (non-premultiplied) alpha, and no encode of
 * its own. The note here used to say the space was "untagged" and that no
 * output transform existed anywhere; both halves are superseded by R-15
 * (2026-08-08) — §60a's working-space policy is written down (`@fourjs/math`'s
 * `color.ts`), and its output transform ships as the final render-graph pass
 * (`@fourjs/render`'s `OutputTransformEffect`), which is exactly why *this* stage
 * still encodes nothing. The standard and lit stages therefore write comparable
 * values into one framebuffer, which is the property that lets a scene mix
 * them. Tone mapping — §60a's other half — waits on HDR float targets.
 */

import type { Camera, Node } from "@fourjs/scene";
import type { TextureCache } from "./gl-texture.js";
import type { Disposable } from "@fourjs/core";
import type { Matrix4, Vector3 } from "@fourjs/math";
import {
  TransmissionCapture,
  getEnvironmentLight,
  type SceneLights,
  type StandardRenderItem,
} from "@fourjs/render";

import {
  GL,
  EMISSIVE_TEXTURE_UNIT,
  MAP_TEXTURE_UNIT,
  METAL_ROUGHNESS_TEXTURE_UNIT,
  HEMISPHERE_LIGHT_GLSL,
  HemisphereLightUniforms,
  PUNCTUAL_LIGHT_GLSL,
  PunctualLightUniforms,
  SHADOW_GLSL,
  ShadowUniforms,
  createLinkedProgram,
  uploadMatrix4,
  requireUniform,
  uploadNormalMatrix,
  type GlProgramHandle,
  type GlUniformLocation,
  type WebglContext,
} from "./gl-program.js";
import {
  ENVIRONMENT_TEXTURE_UNIT,
  setStandardPipelineFactory,
  type StandardPipeline,
  type BindStandardTexture,
} from "./gl-standard-registry.js";

/**
 * The vertex stage: object space → clip space, plus the world-space normal and
 * position the fragment stage needs, plus the uv.
 *
 * A **world position** is the one thing the lit pipeline's vertex stage does
 * not produce: a diffuse-only BRDF needs no view vector, and a specular one
 * cannot be evaluated without it. It is `(model × position).xyz`, and
 * `gl_Position` is then `viewProjection × world` — the same product the lit
 * stage forms as `viewProjection × model × position`, re-associated so the
 * world position is computed once rather than twice.
 *
 * The normal is transformed by the **inverse transpose** of the model matrix's
 * upper 3×3, the standard fix for non-uniform scale. That matrix is
 * `Matrix3.setNormalFromMatrix4` on the CPU, uploaded once per draw as
 * `uniform mat3 normalMatrix` — the same hoist `LIT_VERTEX_SHADER_SOURCE`
 * landed (2026-09-09), so both shaded stages stay in lockstep.
 *
 * `vUv` is written unconditionally: the fragment stage samples albedo, the
 * packed metallic-roughness map, and/or the emissive map from it under
 * uniform switches (R-19). A draw with *only* `emissiveMap` still interpolates
 * the stream, matching `useMetalRoughnessMap` without `useMap`.
 */
const STANDARD_VERTEX_SHADER_SOURCE = `#version 300 es
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 normal;
layout(location = 2) in vec4 uv;
layout(location = 3) in vec4 vertexColor;
layout(location = 15) in vec4 tangent;
out vec4 vTangent;
out vec4 vColor;

uniform mat4 viewProjection;
uniform mat4 model;
uniform mat3 normalMatrix;

out vec3 vNormal;
out vec3 vWorldPosition;
out vec3 vHashPosition;
out vec4 vUv;

void main() {
  vec4 world = model * vec4(position, 1.0);
  vWorldPosition = world.xyz;
  vHashPosition=position;
  vNormal = normalMatrix * normal;
  vTangent=vec4(mat3(model)*tangent.xyz,tangent.w*sign(determinant(mat3(model))));
  vUv = uv;
  vColor = vertexColor;
  gl_PointSize = 1.0;
  gl_Position = viewProjection * world;
}
`;

const woodEyeScratch = new Float32Array(3);
const IDENTITY_UV_ROWS = new Float32Array(168);

/**
 * The fragment stage: §59's metallic-roughness BRDF under §68's one directional
 * light plus the scene ambient term. See the module header for the equations
 * and for the three conventions this engine fixes.
 *
 * Two guards keep a legitimate scene out of the undefined-behaviour corners,
 * and both mirror guards the lit stage already carries:
 *
 * - **A zero-length normal shades ambient-only.** A geometry with no `normals`
 *   attribute reads GL's constant default `(0, 0, 0, 1)`, whose xyz would turn
 *   `normalize()` into NaN. Same guard, same documented fallback as
 *   `LIT_FRAGMENT_SHADER_SOURCE`.
 * - **A back-facing surface takes the ambient branch.** `NdotL ≤ 0` skips the
 *   whole direct term rather than multiplying a specular lobe by a negative
 *   cosine. With back-face culling off (see `webgl-renderer.ts`) that is the
 *   honest look for a plane's back.
 *
 * `useMap` is the uniform switch every textured pipeline in this backend uses
 * (R-19): a uniform rather than a shader variant, so a textured and an
 * untextured standard draw share one program and one pipeline binding. See
 * `FRAGMENT_SHADER_SOURCE` for the full argument.
 *
 * ## The light set (R-17, 2026-08-09)
 *
 * The direct term was one directional light; it is now that light plus a loop
 * over the frame's point and spot lights, and the BRDF it evaluates has moved
 * into `directLobe` so both consume the *same* one. The refactor is written to
 * be arithmetically inert on the pre-existing path: `directLobe` returns
 * `diffuseColor + specular` and each call site multiplies by
 * `lightColor * nDotL` in that order, so the directional term is the identical
 * expression, operation for operation, that this stage evaluated before. What
 * moved out of the `nDotL > 0.0` branch — the view vector and the two `alpha`
 * products — are values, not roundings: they depend on nothing the branch
 * decides.
 *
 * With `punctualCount` at GL's initial `0` the loop never runs, which is the
 * pixel half of the byte-identity claim `PunctualLightUniforms` makes about
 * the GL half.
 *
 * ## The shadow (R-18, 2026-08-09)
 *
 * §69's shadow attenuates the **directional** term only — the light set has no
 * shadow maps at this tier (`SHADOW_GLSL`) — and it does so exactly as R-17's
 * refactor added its loop: the pre-existing product is bound to a local, the
 * shadow multiplies *that*, and the result is added. With `useShadow` at GL's
 * initial `false` the term added to `shaded` is the identical expression this
 * stage evaluated before, operation for operation. The normal-bias offsets
 * along `n`, which is already normalized here — the same vector the BRDF
 * shades with, so a receiver's bias and its shading agree about which way its
 * surface faces.
 */
const STANDARD_FRAGMENT_SHADER_SOURCE = `#version 300 es
precision highp float;

uniform vec4 baseColor;
uniform sampler2D map;
uniform bool useMap;
uniform sampler2D metalRoughnessMap;
uniform bool useMetalRoughnessMap;
uniform sampler2D emissiveMap;
uniform bool useEmissiveMap;
uniform sampler2D normalMap;
uniform bool useNormalMap;
uniform sampler2D occlusionMap;
uniform bool useOcclusionMap;
uniform vec4 textureUvRows[42];
uniform mat4 viewProjection;
uniform mat4 model;
uniform vec4 transmissionParams;
uniform vec4 volumeAttenuation;
uniform vec4 diffuseTransmissionFactors;
uniform float retroreflectivity;
uniform float diffuseRoughness;
uniform float lightMapIntensity;
uniform sampler2D transmissionScene;
uniform sampler2D transmissionMap;
uniform vec4 sheenFactors;
uniform vec4 filmFactors;
uniform vec4 anisotropyFactors;
uniform sampler2D sheenColorMap;
uniform sampler2D sheenRoughnessMap;
uniform vec4 specularOffset;
uniform int specularMaps;
uniform sampler2D specularIntensityMap;
uniform sampler2D specularColorMap;
uniform sampler2D clearcoatMap;
uniform sampler2D clearcoatRoughnessMap;
uniform sampler2D clearcoatNormalMap;
uniform vec3 normalScaleOffset;
uniform float occlusionStrengthOffset;
uniform float alphaCutoff;
uniform bool alphaMaskEnabled;
uniform int unlitMode;
int surfaceMode() {
  // GLSL ES leaves integer remainder undefined when an operand is negative.
  return unlitMode >= 32 ? unlitMode-32 : unlitMode <= -32 ? unlitMode+32 : unlitMode;
}
${ALPHA_HASH_GLSL}
uniform bool useVertexColors;
in vec4 vColor;
uniform float metalness;
uniform float roughness;
uniform vec4 clearcoatFactors;
uniform float dielectricReflectanceOffset;
uniform vec3 emissive;
uniform vec3 ambientLight;
uniform vec3 lightDirection;
uniform vec3 lightColor;
uniform vec4 cameraPosition;
uniform samplerCube environmentMap;
uniform vec4 environmentOrientation;
uniform float environmentIntensity;
uniform float environmentMaxLod;

in vec3 vNormal;
in vec3 vWorldPosition;
in vec3 vHashPosition;
in vec4 vTangent;
in vec4 vUv;

out vec4 fragColor;

const float DIELECTRIC_F0 = 0.04;
const float MIN_ROUGHNESS = 0.045;

${PUNCTUAL_LIGHT_GLSL}
${HEMISPHERE_LIGHT_GLSL}
${SHADOW_GLSL}
// Cosine-weighted diffuse irradiance and a GGX-prefiltered reflection.
vec3 orientEnvironment(vec3 d) { vec4 q=environmentOrientation; return d+2.0*cross(q.xyz,cross(q.xyz,d)+q.w*d); }
vec3 environmentLobe(vec3 worldN, vec3 worldV, vec3 diffuse, vec3 backColor, vec3 f0, float f90, float alpha2, vec3 reflectionNormal) {
  vec3 n=orientEnvironment(worldN),v=orientEnvironment(worldV);
  vec3 r = orientEnvironment(reflect(-worldV, reflectionNormal));
  vec3 upN = abs(n.z) < 0.99 ? vec3(0,0,1) : vec3(1,0,0);
  vec3 upR = abs(r.z) < 0.99 ? vec3(0,0,1) : vec3(1,0,0);
  vec3 tN = normalize(cross(upN,n)), tR = normalize(cross(upR,r));
  vec3 bN = cross(n,tN), bR = cross(r,tR);
  vec3 irradiance = vec3(0), backIrradiance = vec3(0), radiance = vec3(0);
  float weight = 0.0;
  bool sampleDirections = environmentMaxLod == 0.0 || any(notEqual(diffuse+backColor, vec3(0)));
  for (int i = 0; i < 32 && sampleDirections; i++) {
    float u = (float(i) + 0.5) / 32.0;
    float phi = float(i) * 2.39996323;
    vec2 az = vec2(cos(phi),sin(phi));
    vec3 d = sqrt(u) * (tN * az.x + bN * az.y) + n * sqrt(1.0-u);
    irradiance += textureLod(environmentMap,d,0.0).rgb;
    if(any(notEqual(backColor,vec3(0)))) backIrradiance += textureLod(environmentMap,-d,0.0).rgb;
    if (environmentMaxLod > 0.0) continue;
    float hz = sqrt((1.0-u)/(1.0 + (alpha2-1.0)*u));
    vec3 h = sqrt(max(0.0,1.0-hz*hz)) * (tR*az.x + bR*az.y) + r*hz;
    vec3 l = reflect(-r,h);
    float w = max(dot(r,l),0.0);
    radiance += textureLod(environmentMap,l,0.0).rgb * w;
    weight += w;
  }
  if (environmentMaxLod > 0.0) {
    radiance = textureLod(environmentMap, r, sqrt(sqrt(alpha2)) * environmentMaxLod).rgb;
    weight = 1.0;
  }
  float nv = clamp(dot(n,v),0.0,1.0);
  vec3 fresnel = f0 + (max(vec3(f90*(1.0-sqrt(sqrt(alpha2)))),f0)-f0)*pow(1.0-nv,5.0);
  return environmentIntensity * ((irradiance * diffuse + backIrradiance * backColor) * (1.0-fresnel) / 32.0 + radiance * fresnel / max(weight,1e-5));
}

${IRIDESCENCE_GLSL}

vec4 surfaceTangent(vec3 n,vec4 authored,vec3 dx,vec3 dy,vec2 ux,vec2 uy){
  vec3 t = authored.xyz-n*dot(n,authored.xyz);
  float handed=authored.w;
  if(dot(t,t)<1e-10){
    float determinantUV=ux.x*uy.y-ux.y*uy.x;
    t=(dx*uy.y-dy*ux.y)*sign(determinantUV);
    t=t-n*dot(t,n);
    handed=sign(determinantUV*dot(cross(dx,dy),n));

  }
  if(dot(t,t)<1e-10){return vec4(0.0);}
  return vec4(normalize(t),handed);
}
vec4 anisotropyFrame(vec3 n,vec4 authored,vec3 dx,vec3 dy,vec2 ux,vec2 uy,vec3 sampleValue,vec4 factors){
  if(factors.x<=0.0){return vec4(0.0);}
  vec4 frame=surfaceTangent(n,authored,dx,dy,ux,uy);
  if(frame.w==0.0){frame=vec4(normalize(cross(n,abs(n.z)<0.9?vec3(0,0,1):vec3(0,1,0))),1.0);}
  vec3 t=frame.xyz;vec3 b=cross(n,t)*frame.w;
  vec2 dir=sampleValue.rg*2.0-vec2(1.0);
  if(dot(dir,dir)<1e-6){dir=vec2(1.0,0.0);}
  if(factors.w<0.0){dir.y=-dir.y;}
  dir=normalize(dir);
  vec2 rotated=vec2(factors.y*dir.x-factors.z*dir.y,factors.z*dir.x+factors.y*dir.y);
  return vec4(t*rotated.x+b*rotated.y,factors.x*sampleValue.b);
}
const uint ggxEnergyWords[64]=uint[64](${GGX_ENERGY_WORDS});
float ggxEnergyAt(uvec2 p){
  uint word=ggxEnergyWords[4u*p.y+p.x/4u];
  return float((word>>(8u*(p.x%4u)))&255u)/255.0;
}
float ggxEnergyLoss(float rough,float nv){
  vec2 uv=clamp(vec2(rough,nv)*16.0-0.5,0.0,15.0);
  uvec2 lo=uvec2(uv),hi=min(lo+1u,uvec2(15)); vec2 f=fract(uv);
  float energy=mix(mix(ggxEnergyAt(lo),ggxEnergyAt(uvec2(hi.x,lo.y)),f.x),
    mix(ggxEnergyAt(uvec2(lo.x,hi.y)),ggxEnergyAt(hi),f.x),f.y);
  return 1.0/energy-1.0;
}

vec4 directLobe(
  vec3 n,
  vec3 v,
  vec3 l,
  float nDotL,
  vec3 f0,
  float f90,
  float alpha2, vec4 film, vec4 aniso
) {
  vec3 h = normalize(l + v);
  float nDotV = max(dot(n, v), 1e-4);
  float nDotH = max(dot(n, h), 0.0);
  float vDotH = clamp(dot(v, h), 0.0, 1.0);

  float denominator = nDotH * nDotH * (alpha2 - 1.0) + 1.0;
  float distribution = alpha2 / max(denominator * denominator, 1e-8);

  float visibilityV = nDotL * sqrt(nDotV * nDotV * (1.0 - alpha2) + alpha2);
  float visibilityL = nDotV * sqrt(nDotL * nDotL * (1.0 - alpha2) + alpha2);
  float visibility = 0.5 / max(visibilityV + visibilityL, 1e-6);

  if(aniso.w>0.0){
    vec3 tangent=aniso.xyz;
    vec3 bitangent=cross(n,tangent);
    float alphaB=sqrt(alpha2);
    float alphaT=mix(alphaB,1.0,aniso.w*aniso.w);
    vec3 ellipse=vec3(dot(tangent,h)/alphaT,dot(bitangent,h)/alphaB,nDotH);
    float e=dot(ellipse,ellipse);
    distribution=1.0/max(alphaT*alphaB*e*e,1e-8);
    float lambdaV=nDotL*length(vec3(alphaT*dot(tangent,v),alphaB*dot(bitangent,v),nDotV));
    float lambdaL=nDotV*length(vec3(alphaT*dot(tangent,l),alphaB*dot(bitangent,l),nDotL));
    visibility=0.5/max(lambdaV+lambdaL,1e-6);
  }
  float grazing = exp2((-5.55473*vDotH-6.98316)*vDotH);
  vec3 fresnel = mix(f0,vec3(f90),grazing);
  vec3 specular = vec3(distribution * visibility) * mix(fresnel,film.rgb,film.a);

  return vec4(specular,grazing);
}

// A dielectric GGX top layer attenuates the base and adds a separate reflection.

// Portsmouth et al., EON (JCGT 2025). Lighting already incorporates 1/pi.
float fonAlbedo(float mu,float rough,float a) {
  float x=1.0-mu;
  return a*(1.0+rough*x*(0.0571085289+x*(0.491881867+x*(-0.332181442+x*0.0714429953))));
}
vec3 eonDiffuse(vec3 albedo,float rough,float nv,float nl,float lv) {
  if(rough<=1e-7){return albedo;}
  vec3 rho=clamp(albedo,0.0,1.0);
  float a=1.0/(1.0+0.2877934092*rough);
  float average=a*(1.0+0.0724882125*rough);
  float ev=fonAlbedo(nv,rough,a);
  vec3 multi=rho*rho*average/max(vec3(1e-7),vec3(1.0)-rho*(1.0-average));
  if(nl<0.0){return rho*ev+multi*(1.0-ev);}
  float el=fonAlbedo(nl,rough,a);
  float s=lv-nl*nv;
  float st=s;
  if(s>0.0){st=s/max(1e-7,max(nl,nv));}
  return rho*a*(1.0+rough*st)+multi*max(1e-7,1.0-ev)*max(1e-7,1.0-el)/max(1e-7,1.0-average);
}

vec3 layeredLobe(vec3 n, vec3 v, vec3 l, float nDotL, vec3 diffuseColor, vec3 dielectric, vec3 f0, float f90, float alpha2, float energyLoss, vec2 coat, vec3 coatNormal, vec4 sheen, vec4 film, vec4 aniso) {
  if (surfaceMode() < 0) {
    float u = nDotL * 0.5 + 0.5;
    float width = max(0.5 * fwidth(u), 1e-6);
    float band = useMetalRoughnessMap ? texture(metalRoughnessMap, vec2(u, 0.0)).r
      : mix(0.7, 1.0, smoothstep(0.7-width, 0.7+width, u));
    return diffuseColor * band;
  }
  nDotL=max(nDotL,0.0);
  vec4 lobe=directLobe(n,v,l,nDotL,f0,f90,alpha2,film,aniso);
  if (retroreflectivity > 0.0) lobe = mix(lobe, directLobe(n,reflect(-v,n),l,nDotL,f0,f90,alpha2,film,aniso), retroreflectivity);
  vec3 reflected=mix(dielectric,vec3(f90),lobe.a);
  vec3 base=nDotL*(diffuseColor*(1.0-reflected)+lobe.rgb*(1.0+f0*energyLoss));
  if (any(greaterThan(sheen.rgb,vec3(0.0))) && nDotL > 0.0) {
    float invAlpha=1.0/max(sheen.a*sheen.a,0.0049);
    vec3 h=normalize(v+l);
    float nh=clamp(dot(n,h),0.0,1.0), nv=max(dot(n,v),0.0);
    float d=(2.0+invAlpha)*pow(max(1.0-nh*nh,0.0),0.5*invAlpha)*0.5;
    base=base*(1.0-0.157*max(max(sheen.r,sheen.g),sheen.b))+
      sheen.rgb*nDotL*d/max(4.0*(nDotL+nv-nDotL*nv),1e-6);
  }
  float coatDotL=max(dot(coatNormal,l),0.0);
  if (coat.x == 0.0) return base;
  float fresnel = 0.04 + 0.96 * pow(1.0 - clamp(dot(coatNormal,v),0.0,1.0),5.0);
  float r = max(coat.y, MIN_ROUGHNESS);
  return base * (1.0 - coat.x * fresnel) + coat.x *
    coatDotL * directLobe(coatNormal,v,l,coatDotL,vec3(0.04),1.0,r*r*r*r,vec4(0.0),vec4(0.0)).rgb;
}

// Reconstruct the tangent frame from world-position and UV derivatives.
// Evaluate derivatives outside normal/light branches to preserve quad coherence.
vec2 slotUv(vec4 coordinates, int slot) {
  vec2 uv=textureUvRows[slot*2].w==1.0 ? coordinates.zw : coordinates.xy;
  vec3 inputUv = vec3(uv, 1.0);
  return uv + vec2(dot(textureUvRows[slot * 2].xyz, inputUv), dot(textureUvRows[slot * 2 + 1].xyz, inputUv));
}

vec3 mappedNormal(vec3 n,vec3 dx,vec3 dy,vec2 ux,vec2 uy,vec2 normalUv,sampler2D source,vec2 scale,bool flipY){
  vec4 frame=surfaceTangent(n,(specularMaps & 8192)!=0?vTangent:vec4(0.0),dx,dy,ux,uy);
  if(frame.w==0.0)return n;
  vec3 sampled=textureGrad(source,normalUv,ux,uy).xyz*2.0-1.0;
  vec3 result=frame.xyz*(sampled.x*scale.x)+cross(n,frame.xyz)*frame.w*(flipY?-1.0:1.0)*(sampled.y*scale.y)+n*sampled.z;
  return dot(result,result)>1e-20?normalize(result):n;
}

vec3 transmissionRay(vec3 v, vec3 n, vec3 scaledThickness, float rough, float eta) {
  vec3 ray = refract(-v,n,eta);
  vec3 path=ray*scaledThickness;
  vec4 exitClip = viewProjection * vec4(vWorldPosition + path,1.0);
  vec2 uv = 0.5 + 0.5 * exitClip.xy / exitClip.w;
  vec2 spread = vec2(rough*rough*(1.0-eta)*16.0)/vec2(textureSize(transmissionScene,0));
  vec3 transmittedColor = texture(transmissionScene,uv).rgb;
  if (spread.x > 0.0) {
    transmittedColor = 0.4*transmittedColor + 0.15*(texture(transmissionScene,uv+spread).rgb+texture(transmissionScene,uv-spread).rgb+
      texture(transmissionScene,uv+vec2(spread.x,-spread.y)).rgb+texture(transmissionScene,uv+vec2(-spread.x,spread.y)).rgb);
  }
  float absorption=length(path)*volumeAttenuation.w;
  if(absorption>0.0) transmittedColor*=pow(volumeAttenuation.rgb,vec3(absorption));
  return transmittedColor;
}

void main() {
  vec3 dpdx = dFdx(vWorldPosition);
  vec3 dpdy = dFdy(vWorldPosition);
  vec2 normalUv = slotUv(vUv, 3);
  vec2 duvdx = dFdx(normalUv);
  vec2 duvdy = dFdy(normalUv);
  if (surfaceMode()>=3) {
    float coverage=baseColor.a*(useVertexColors ? vColor.a : 1.0);
    if ((specularMaps & 1)!=0) coverage*=texture(specularIntensityMap,slotUv(vUv,0)).a;
    if (abs(unlitMode)>=32 && coverage<hashThreshold(vHashPosition)) discard;
    if (alphaMaskEnabled && coverage<alphaCutoff) discard;
    if(surfaceMode()==7) {
      vec3 irradiance=texture(sheenColorMap,(specularMaps&262144)!=0?vUv.zw:vUv.xy).rgb;
      float exponent=clamp(ceil(log2(max(1e-38,max(irradiance.r,max(irradiance.g,irradiance.b))))),-126.0,127.0);
      fragColor=vec4(irradiance*exp2(-exponent),(exponent+127.0)/255.0);return;
    }
    if(surfaceMode()==5) {
      vec3 tint=(specularMaps&128)!=0 ? texture(sheenColorMap,slotUv(vUv,18)).rgb : vec3(1);
      float weight=(specularMaps&256)!=0 ? texture(sheenRoughnessMap,slotUv(vUv,17)).a : 1.0;
      fragColor=vec4(tint,weight);return;
    }
    if(surfaceMode()==6) {
      float occlusion=(specularMaps&128)!=0 ? texture(sheenColorMap,slotUv(vUv,4)).r : 1.0;
      float distance=(specularMaps&256)!=0 ? texture(sheenRoughnessMap,slotUv(vUv,13)).g : 1.0;
      float rough=(specularMaps&2)!=0 ? texture(specularColorMap,slotUv(vUv,19)).r : 1.0;
      fragColor=vec4(occlusion,distance,rough,1);return;
    }
    if(surfaceMode()==4){
      vec3 direction=texture(sheenColorMap,slotUv(vUv,16)).rgb;
      float sheen=(specularMaps&256)!=0?texture(sheenRoughnessMap,slotUv(vUv,12)).a:1.0;
      fragColor=vec4(direction,sheen); return;
    }
    float weight=(specularMaps & 64)!=0 ? texture(transmissionMap,slotUv(vUv,10)).r : 1.0;
    // The optical pass reuses the two sheen units for independent film data maps.
    float filmWeight = (specularMaps & 128)!=0 ? texture(sheenColorMap,slotUv(vUv,14)).r : 1.0;
    float filmThickness = (specularMaps & 256)!=0 ? texture(sheenRoughnessMap,slotUv(vUv,15)).g : 1.0;
    fragColor=vec4(weight,useMap ? texture(map,slotUv(vUv,13)).g:1.0,filmWeight,filmThickness);
    return;
  }
  vec4 base = useVertexColors ? baseColor * vColor : baseColor;
  if (useMap) {
    base *= texture(map, slotUv(vUv, 0));
  }

  if(abs(unlitMode)>=32 && base.a<hashThreshold(vHashPosition)) discard;
  vec4 result = base;
  if (surfaceMode() <= 0) {
    float metal = metalness;
    float rough = roughness;
    if (useMetalRoughnessMap && surfaceMode() == 0) {
      vec4 mr = texture(metalRoughnessMap, slotUv(vUv, 1));
      int split = int(textureUvRows[41].w);
      if (split != 2) rough *= mr.g;
      if (split == 0) metal *= mr.b;
      else if ((split & 2) != 0) metal *= texture(metalRoughnessMap,slotUv(vUv,20)).b;
    }

    vec3 emit = emissive;
    if (useEmissiveMap) {
      emit *= texture(emissiveMap, slotUv(vUv, 2)).rgb;
    }

    vec3 albedo = base.rgb;
    float transmitted = transmissionParams.x;
    float thickness=transmissionParams.y;
    vec2 filmMaps=vec2(1.0);
    if ((specularMaps & 512)!=0) {
      vec4 entry=viewProjection*vec4(vWorldPosition,1);
      vec4 field=texture(transmissionMap,entry.xy/entry.w*0.5+0.5);
      filmMaps=field.ba;
      transmitted*=field.r;
      thickness*=field.g;
    } else if ((specularMaps & 64) != 0) transmitted *= texture(transmissionMap, slotUv(vUv,10)).r;
    vec4 scatter=diffuseTransmissionFactors;
    vec3 auxiliary=vec3(1);
    vec3 baked=vec3(0);
    bool lightMapped=(specularMaps&131072)!=0;
    if((specularMaps & 16384)!=0) {
      vec4 entry=viewProjection*vec4(vWorldPosition,1);
      vec2 projected=entry.xy/entry.w*0.5+0.5;
      bool paired=(specularMaps & 32768)!=0;
      float panels=1.0+float(paired)+float(lightMapped);
      projected.x/=panels;
      if(paired) auxiliary=texture(occlusionMap,projected+vec2(1.0/panels,0)).rgb;
      if(lightMapped){
        vec4 rgbe=texture(occlusionMap,projected+vec2(1.0-1.0/panels,0));
        baked=rgbe.rgb*exp2(round(rgbe.a*255.0)-127.0);
      }
      scatter*=texture(occlusionMap,projected);
    } else if(useOcclusionMap && lightMapped) baked=texture(occlusionMap,(specularMaps&262144)!=0?vUv.zw:vUv.xy).rgb;
    else if(useOcclusionMap) auxiliary.r=texture(occlusionMap,slotUv(vUv,4)).r;
    float diffuseWeight=(1.0-metal)*(1.0-transmitted);
    float frontWeight=diffuseWeight*(1.0-scatter.a);
    vec3 backColor=scatter.rgb*diffuseWeight*scatter.a;
    vec4 sheen=sheenFactors;
    if ((specularMaps & 128)!=0) sheen.rgb*=texture(sheenColorMap,slotUv(vUv,11)).rgb;
    vec3 directionSample=vec3(1,0.5,1);
    if((specularMaps & 1024)!=0){
      vec4 entry=viewProjection*vec4(vWorldPosition,1);
      vec4 packedDirection=texture(sheenRoughnessMap,entry.xy/entry.w*0.5+0.5);
      directionSample=packedDirection.rgb; sheen.a*=packedDirection.a;
    }else if ((specularMaps & 256)!=0) sheen.a*=texture(sheenRoughnessMap,slotUv(vUv,12)).a;
    vec4 specularFactors = vec4(1.0) + specularOffset;
    if ((specularMaps & 1) != 0) specularFactors.a *= texture(specularIntensityMap, slotUv(vUv, 5)).a;
    if ((specularMaps & 2) != 0) specularFactors.rgb *= texture(specularColorMap, slotUv(vUv, 6)).rgb;
    vec3 dielectric=min(vec3(1.0), (DIELECTRIC_F0 + dielectricReflectanceOffset) * specularFactors.rgb) * specularFactors.a;
    vec3 f0 = mix(dielectric, albedo, metal);
    float f90 = mix(specularFactors.a, 1.0, metal);
    bool flatSurface=(specularMaps & 1048576)!=0;
    vec3 surfaceNormal = flatSurface ? cross(dpdx,dpdy) : (gl_FrontFacing ? vNormal : -vNormal);
    float normalLength=length(surfaceNormal);
    vec3 n=normalLength>0.0 ? surfaceNormal/normalLength : vec3(0.0);
    vec2 coat = clearcoatFactors.xy;
    if ((specularMaps & 4)!=0) coat.x *= texture(clearcoatMap, slotUv(vUv,7)).r;
    if ((specularMaps & 8)!=0) coat.y *= texture(clearcoatRoughnessMap, slotUv(vUv,8)).g;
    vec3 coatNormal = n;
    vec2 coatUv=slotUv(vUv,9);
    vec2 coatDx=dFdx(coatUv), coatDy=dFdy(coatUv);
    if ((specularMaps & 16) != 0 && normalLength > 0.0) {
      coatNormal = mappedNormal(coatNormal, dpdx, dpdy, coatDx, coatDy, coatUv, clearcoatNormalMap, vec2(1.0) + clearcoatFactors.zw,(specularMaps&4096)!=0);
    }
    if (useNormalMap && normalLength > 0.0) {
      if ((specularMaps & 65536) != 0) {
        float h = textureGrad(normalMap, normalUv, duvdx, duvdy).r;
        float hx = textureGrad(normalMap, normalUv + duvdx, duvdx, duvdy).r - h;
        float hy = textureGrad(normalMap, normalUv + duvdy, duvdx, duvdy).r - h;
        vec3 r1 = cross(dpdy, n), r2 = cross(n, dpdx);
        float det = dot(dpdx, r1);
        if (abs(det) > 0.0) n = normalize(abs(det)*n - sign(det)*(1.0+normalScaleOffset.x)*(hx*r1 + hy*r2));
      } else n = mappedNormal(n, dpdx, dpdy, duvdx, duvdy, normalUv, normalMap, vec2(1.0) + normalScaleOffset.xy,(specularMaps&2048)!=0);
    }
    if(scatter.a>0.0 && dot(n,cameraPosition.xyz-vWorldPosition*cameraPosition.w)<0.0) n=-n;
    float occlusion=mix(1.0,auxiliary.r,1.0+occlusionStrengthOffset);
    if (scatter.a>0.0 && transmissionParams.y>0.0 && volumeAttenuation.w>0.0) {
      float distance=length(transpose(mat3(model))*n)*transmissionParams.y*auxiliary.g;
      if(distance>0.0) backColor*=pow(volumeAttenuation.rgb,vec3(distance*volumeAttenuation.w));
    }
    float diffuseRough=diffuseRoughness*auxiliary.b;
    float diffuseNV=clamp(dot(n,normalize(cameraPosition.xyz-vWorldPosition*cameraPosition.w)),0.0,1.0);
    vec3 diffuseColor=eonDiffuse(albedo,diffuseRough,diffuseNV,-1.0,0.0)*frontWeight;
    vec3 shaded = (ambientLight + hemisphereAmbient(normalLength, n) + baked * (lightMapIntensity / 3.14159265359)) * diffuseColor * occlusion;
    if (scatter.a > 0.0) shaded += (ambientLight + hemisphereAmbient(normalLength,-n)) * backColor * occlusion;

    if (normalLength > 0.0) {
      vec3 v = normalize(cameraPosition.xyz - vWorldPosition*cameraPosition.w);
      vec4 aniso=anisotropyFrame(n,abs(anisotropyFactors.w)>1.5?vTangent:vec4(0.0),dpdx,dpdy,dFdx(vUv.xy),dFdy(vUv.xy),directionSample,anisotropyFactors);
      vec4 film=vec4(0.0);
      vec3 indirectF0=f0;
      float filmWeight=filmFactors.x*filmMaps.x;
      float filmThickness=mix(filmFactors.z,filmFactors.w,filmMaps.y);
      if (filmWeight>0.0 && filmThickness>0.0) {
        float nv=clamp(dot(n,v),0.0,1.0);
        vec3 reflection=mix(filmReflectance(filmFactors.y,nv,filmThickness,dielectric),
                            filmReflectance(filmFactors.y,nv,filmThickness,albedo),metal);
        film=vec4(reflection,filmWeight);
        float grazing=pow(1.0-nv,5.0);
        indirectF0=mix(f0,clamp((reflection-vec3(grazing))/max(1.0-grazing,1e-5),0.0,1.0),filmWeight);
      }

      float coatTransmission = 1.0 - coat.x * (0.04 + 0.96 * pow(1.0-clamp(dot(coatNormal,v),0.0,1.0),5.0));
      shaded *= coatTransmission;
      emit *= coatTransmission;
      if (transmitted > 0.0) {
        vec3 scaledThickness=thickness*vec3(length(model[0].xyz),length(model[1].xyz),length(model[2].xyz));
        float eta=transmissionParams.z;
        vec3 transmittedColor=transmissionRay(v,n,scaledThickness,rough,eta);
        if (transmissionParams.w>0.0 && eta>0.0 && eta<1.0) {
          // KHR_materials_dispersion models half the red-blue IOR spread as (ior-1)*dispersion/40.
          float shift=(1.0-eta)*transmissionParams.w*0.025;
          transmittedColor.r=transmissionRay(v,n,scaledThickness,rough,eta/max(eta,1.0-shift)).r;
          transmittedColor.b=transmissionRay(v,n,scaledThickness,rough,eta/(1.0+shift)).b;
        }
        vec3 fresnel = mix(mix(f0,vec3(f90),pow(1.0-clamp(dot(n,v),0.0,1.0),5.0)),film.rgb,film.a);
        shaded += transmittedColor * albedo * (1.0-metal) * transmitted * (1.0-fresnel) * coatTransmission;
      }
      float alpha = max(rough, MIN_ROUGHNESS);
      alpha = alpha * alpha;
      float alpha2 = alpha * alpha;
      float energyLoss=ggxEnergyLoss(max(rough,MIN_ROUGHNESS),dot(n,v));

      if (surfaceMode() == 0 && environmentIntensity > 0.0) {
      float sr=sheen.a;
      float sr2=sr*sr;
      float inv=1.0/(sr+0.1);
      float a=-1.9362+1.0678*sr+0.4573*sr2-0.8469*inv;
      float b=-0.6014+0.5538*sr-0.4670*sr2-0.1255*inv;
      float sheenEnergy=clamp(exp(a*clamp(dot(n,v),0.0,1.0)+b),0.0,1.0);
            vec3 reflectionNormal=n;
    if(aniso.w>0.0){
      vec3 b=cross(n,aniso.xyz);
      vec3 projected=v-b*dot(b,v);
      float bend=1.0-aniso.w*(1.0-rough);
      if(dot(projected,projected)>1e-10){reflectionNormal=normalize(mix(normalize(projected),n,bend*bend*bend*bend));}
    }
vec3 indirect = environmentLobe(n,v,diffuseColor*(1.0-0.157*max(max(sheen.r,sheen.g),sheen.b))+sheen.rgb*sheenEnergy,backColor,indirectF0,f90,pow(rough,4.0),reflectionNormal) * coatTransmission;
        if (retroreflectivity > 0.0) indirect = mix(indirect, environmentLobe(n,v,diffuseColor*(1.0-0.157*max(max(sheen.r,sheen.g),sheen.b))+sheen.rgb*sheenEnergy,backColor,indirectF0,f90,pow(rough,4.0),v) * coatTransmission, retroreflectivity);
        if (coat.x > 0.0) {
          indirect += coat.x * environmentLobe(coatNormal,v,vec3(0),vec3(0),vec3(0.04),1.0,pow(coat.y,4.0),coatNormal);
        }
        shaded += indirect * occlusion;
      }
      vec3 l = -lightDirection;
      float nDotL = dot(n, l);
      if (nDotL < 0.0 && scatter.a > 0.0) {
        vec3 light = lightColor;
        if(useShadow) light *= shadowFactor(vWorldPosition,-n);
        shaded += backColor * (-nDotL) * light * coatTransmission;
      }
      if (surfaceMode() < 0 || nDotL > 0.0 || (coat.x>0.0 && dot(coatNormal,l)>0.0)) {
        vec3 direct = layeredLobe(n, v, l, nDotL, eonDiffuse(albedo,diffuseRough,diffuseNV,max(0.0,nDotL),dot(l,v))*frontWeight, dielectric, f0, f90, alpha2, energyLoss, coat, coatNormal,sheen,film,aniso)
          * lightColor;
        if (useShadow) {
          direct *= shadowFactor(vWorldPosition, n);
        }
        shaded += direct;
      }

      for (int i = 0; i < punctualCount; i += 1) {
      int samples = punctualParams[i].w < 0.0 ? 16 : 1;
      for (int sampleIndex = 0; sampleIndex < samples; sampleIndex++) {
        vec3 pl;
        vec3 irradiance = samplePunctualIrradiance(i, vWorldPosition, sampleIndex, pl);
        if (useShadow) {
          irradiance *= punctualShadowFactor(i, vWorldPosition, dot(n,pl)<0.0 && scatter.a>0.0 ? -n : n);
        }
        float pnDotL = dot(n, pl);
        if (pnDotL < 0.0) shaded += backColor * (-pnDotL) * irradiance * coatTransmission;
        if (surfaceMode() < 0 || pnDotL > 0.0 || (coat.x>0.0 && dot(coatNormal,pl)>0.0)) {
          shaded += layeredLobe(n, v, pl, pnDotL, eonDiffuse(albedo,diffuseRough,diffuseNV,max(0.0,pnDotL),dot(pl,v))*frontWeight, dielectric, f0, f90, alpha2, energyLoss, coat, coatNormal,sheen,film,aniso)
            * irradiance;
        }
      }
      }
    }
    result = vec4(shaded + emit, alphaMaskEnabled ? 1.0 : base.a);
  } else if (surfaceMode() == 1) {
    result.a = 1.0;
  }
  if (alphaMaskEnabled) {
    if (alphaCutoff < 0.0) {
      float edge = -1.0-alphaCutoff;
      result.a = smoothstep(edge,edge+max(fwidth(base.a),1e-6),base.a);
      if (result.a == 0.0) discard;
    } else if (base.a < alphaCutoff) discard;
  }
  if(abs(unlitMode)>=32) result.a=1.0;
  fragColor = result;
}
`;

/** Standard material data maps occupy units above albedo, shadow, MR and emission. */
export const NORMAL_TEXTURE_UNIT = 4;
export const OCCLUSION_TEXTURE_UNIT = 5;
/** First unit of the five specular and clearcoat texture bindings. */
export const SPECULAR_TEXTURE_UNIT = 8;
/** Unit 6 is available in the standard program, where skinning is CPU-deformed. */
const physicalTextureUnit = (index: number): number =>
  index === 7 ? 6 : index === 8 ? 15 : SPECULAR_TEXTURE_UNIT + index;
const SURFACE_TEXTURE_UNITS = [
  ["metalRoughnessMap", METAL_ROUGHNESS_TEXTURE_UNIT],
  ["emissiveMap", EMISSIVE_TEXTURE_UNIT],
  ["normalMap", NORMAL_TEXTURE_UNIT],
  ["occlusionMap", OCCLUSION_TEXTURE_UNIT],
  ["specularIntensityMap", SPECULAR_TEXTURE_UNIT],
  ["specularColorMap", SPECULAR_TEXTURE_UNIT + 1],
  ["clearcoatMap", SPECULAR_TEXTURE_UNIT + 2],
  ["clearcoatRoughnessMap", SPECULAR_TEXTURE_UNIT + 3],
  ["clearcoatNormalMap", SPECULAR_TEXTURE_UNIT + 4],
  ["sheenColorMap", 6],
  ["sheenRoughnessMap", 15],
] as const;
function physicalMapFlags(units: number): number {
  return (
    ((units >> SPECULAR_TEXTURE_UNIT) & 127) |
    ((units & (1 << 6)) << 1) |
    ((units & (1 << 15)) >> 7)
  );
}
const WHITE_SPECULAR = [1, 1, 1];

/** Scratch for this pipeline's `vec4` uploads; see `matrixScratch`. */
const colorScratch = new Float32Array(4);

/** Scratch for this pipeline's `vec3` uploads; see `matrixScratch`. */
const vec3Scratch = new Float32Array(3);

/**
 * The metallic-roughness pipeline (§57's `StandardMaterial`, §59, §68).
 *
 * ```ts
 * const program = StandardProgram.create(gl);
 * program.use();
 * program.setViewProjection(viewProjection);       // once per viewport
 * program.setAmbientLight(lights.ambientColor);    // once per viewport
 * program.setDirectionalLight(lights.direction, lights.directionalColor);
 * program.setPunctualLights(lights);               // once per viewport
 * program.setCameraPosition(x, y, z);              // once per viewport
 * program.setFeatures(hasMap);                     // once per draw
 * program.setModel(item.worldMatrix);
 * program.setBaseColor(material.baseColor, material.opacity);
 * program.setSurface(material.metalness, material.roughness, material.emissive);
 * ```
 *
 * Light and camera uniforms are per-*frame* state uploaded per viewport — they
 * live in the program object, exactly like the view-projection, so one upload
 * holds for every standard draw into that view even when other pipelines run in
 * between.
 *
 * Owns its GL objects and nothing else; the renderer re-creates it on context
 * restore exactly as it re-creates the other five (§61).
 */
export class StandardProgram implements Disposable {
  readonly woodReady = Boolean(woodShaders);
  #uvLocation: GlUniformLocation | null = null;
  #uvRows: Float32Array | null = null;
  #legacyUvRows?: Float32Array;
  #uvVersion = -1;

  readonly #gl: WebglContext;

  readonly #program: GlProgramHandle;

  readonly #viewProjectionLocation: GlUniformLocation;

  readonly #modelLocation: GlUniformLocation;

  readonly #normalMatrixLocation: GlUniformLocation;

  readonly #baseColorLocation: GlUniformLocation;
  #vertexColors = false;
  readonly #vertexColorsLocation: GlUniformLocation;
  readonly #cutoffLocation: GlUniformLocation;
  #unlitMode = 0;
  readonly #unlitLocation: GlUniformLocation;
  readonly #maskLocation: GlUniformLocation;
  #alphaCutoff: number | null = null;

  readonly #metalnessLocation: GlUniformLocation;

  readonly #roughnessLocation: GlUniformLocation;

  readonly #coatLocation: GlUniformLocation;
  #coat = 0;
  #coatNormalScale = 1;
  #coatNormalScaleY = 1;
  #coatRoughness = 0;
  readonly #emissiveLocation: GlUniformLocation;

  readonly #ambientLightLocation: GlUniformLocation;

  readonly #lightDirectionLocation: GlUniformLocation;

  readonly #lightColorLocation: GlUniformLocation;

  readonly #cameraPositionLocation: GlUniformLocation;

  readonly #environmentMap: GlUniformLocation;
  readonly #environmentIntensity: GlUniformLocation;
  #environmentUnitSet = false;
  #environmentStrength = 0;
  #orientation: Float32Array | undefined;
  readonly #orientationLocation: GlUniformLocation;
  readonly #environmentMaxLod: GlUniformLocation;
  #environmentLod = 0;
  readonly #mapLocation: GlUniformLocation;

  readonly #useMapLocation: GlUniformLocation;

  readonly #metalRoughnessMapLocation: GlUniformLocation;

  readonly #useMetalRoughnessMapLocation: GlUniformLocation;

  readonly #emissiveMapLocation: GlUniformLocation;

  readonly #useEmissiveMapLocation: GlUniformLocation;

  readonly #normalMapLocation: GlUniformLocation;
  readonly #useNormalMapLocation: GlUniformLocation;
  readonly #occlusionMapLocation: GlUniformLocation;
  readonly #useOcclusionMapLocation: GlUniformLocation;
  readonly #normalScaleLocation: GlUniformLocation;
  #lastDielectricReflectance = 0.04;
  readonly #dielectricReflectanceLocation: GlUniformLocation;
  readonly #occlusionStrengthLocation: GlUniformLocation;
  #normalScale = 1;
  #normalScaleY = 1;
  #occlusionStrength = 1;
  #useNormalMap = false;
  #normalSamplerUploaded = false;
  #useOcclusionMap = false;
  #occlusionSamplerUploaded = false;

  readonly #punctual: PunctualLightUniforms;

  readonly #hemisphere: HemisphereLightUniforms;

  readonly #shadow: ShadowUniforms;

  /** CPU mirror of `useMap`; see `UnlitProgram`'s for the contract. */
  #useMap = false;

  #samplerUploaded = false;

  #useMetalRoughnessMap = false;

  #metalRoughnessSamplerUploaded = false;

  #useEmissiveMap = false;

  #emissiveSamplerUploaded = false;

  #specularMaps = 0;
  readonly #specularMirror = [1, 1, 1, 1];
  readonly #specularLocation: GlUniformLocation;
  readonly #specularMapsLocation: GlUniformLocation;
  readonly #sheenLocation: GlUniformLocation;
  #anisotropyActive = false;
  readonly #anisotropyLocation: GlUniformLocation;
  readonly #filmLocation: GlUniformLocation;
  #filmActive = false;
  readonly #volumeLocation: GlUniformLocation;
  #absorbing = false;
  #diffusing = false;
  #lightMapIntensity = 0;
  #lightMapLocation: GlUniformLocation | null = null;
  #retroreflectivity = 0;
  #retroLocation: GlUniformLocation | null = null;
  #diffuseRoughness = 0;
  #diffuseRoughnessLocation: GlUniformLocation | null = null;
  #diffuseLocation: GlUniformLocation | null = null;
  readonly #transmissionLocation: GlUniformLocation;
  #transmitting = false;
  readonly #specularSamplerLocations: readonly GlUniformLocation[];
  #disposed = false;

  /**
   * CPU mirror of the last colour this program uploaded (audit A5,
   * 2026-09-11) — four numbers plus a validity bit. A draw whose colour and
   * opacity resolve to the four values already in the program object uploads
   * nothing: with N items sharing one material that is one `uniform4fv` per
   * program per frame instead of N. Invalidated by {@link use}, so a switch
   * away and back re-uploads (uniform values do survive a switch, but the
   * mirror does not claim to know what ran in between); a context restore
   * builds a new program and therefore a fresh mirror.
   *
   * Plain doubles, **not** a `Float32Array`: the comparison is against the
   * material's own doubles, and a float32 mirror rounds `0.2` to
   * `0.2000000029…` and never matches — the skip silently never fires for
   * any colour that is not float32-exact (found on the render-batching
   * benchmark scene: 5 000 shapes over one `[0.2, 0.6, 1, 1]` material still
   * uploaded 5 000 times). The scratch `Float32Array` is filled from the
   * mirror for the upload itself.
   */
  readonly #colorMirror: [number, number, number, number] = [0, 0, 0, 0];

  #colorMirrorValid = false;

  private constructor(
    gl: WebglContext,
    program: GlProgramHandle,
    locations: readonly GlUniformLocation[],
    punctual: PunctualLightUniforms,
    hemisphere: HemisphereLightUniforms,
    shadow: ShadowUniforms,
  ) {
    this.#gl = gl;
    this.#program = program;
    this.#punctual = punctual;
    this.#hemisphere = hemisphere;
    this.#shadow = shadow;
    // Positionally, from the one array `create` builds: seventeen uniforms is
    // more than a constructor parameter list can carry without every call site
    // becoming a puzzle, and the array is written once, next to the names it
    // resolves.
    this.#cutoffLocation = requireUniform(
      gl,
      program,
      "alphaCutoff",
      "standard",
    );
    this.#unlitLocation = requireUniform(gl, program, "unlitMode", "standard");
    this.#maskLocation = requireUniform(
      gl,
      program,
      "alphaMaskEnabled",
      "standard",
    );
    this.#vertexColorsLocation = requireUniform(
      gl,
      program,
      "useVertexColors",
      "standard",
    );
    this.#viewProjectionLocation = locations[0];
    this.#modelLocation = locations[1];
    this.#normalMatrixLocation = locations[2];
    this.#baseColorLocation = locations[3];
    this.#metalnessLocation = locations[4];
    this.#roughnessLocation = locations[5];
    this.#coatLocation = requireUniform(
      gl,
      program,
      "clearcoatFactors",
      "standard",
    );
    this.#emissiveLocation = locations[6];
    this.#ambientLightLocation = locations[7];
    this.#lightDirectionLocation = locations[8];
    this.#lightColorLocation = locations[9];
    this.#cameraPositionLocation = locations[10];
    this.#mapLocation = locations[11];
    this.#useMapLocation = locations[12];
    this.#metalRoughnessMapLocation = locations[13];
    this.#useMetalRoughnessMapLocation = locations[14];
    this.#emissiveMapLocation = locations[15];
    this.#useEmissiveMapLocation = locations[16];
    this.#normalMapLocation = locations[17];
    this.#useNormalMapLocation = locations[18];
    this.#occlusionMapLocation = locations[19];
    this.#useOcclusionMapLocation = locations[20];
    this.#normalScaleLocation = locations[21];
    this.#occlusionStrengthLocation = locations[22];
    this.#dielectricReflectanceLocation = locations[23];
    this.#environmentMap = locations[24];
    this.#environmentIntensity = locations[25];
    this.#specularLocation = locations[26];
    this.#specularMapsLocation = locations[27];
    this.#specularSamplerLocations = [
      ...locations.slice(28, 35),
      ...locations.slice(38, 40),
    ];
    this.#volumeLocation = locations[40];
    this.#filmLocation = locations[41];
    this.#anisotropyLocation = locations[42];
    this.#sheenLocation = locations[37];
    this.#transmissionLocation = locations[35];
    this.#environmentMaxLod = locations[36];
    this.#orientationLocation = locations[43];
  }

  /**
   * Compiles and links the standard program on `gl`.
   *
   * Fails exactly as `UnlitProgram.create` does — see it, and
   * `createLinkedProgram`, for the contract; the messages name `"standard"` and
   * the §89 code is the same.
   */
  static create(gl: WebglContext): StandardProgram {
    const fragment = woodShaders
      ? STANDARD_FRAGMENT_SHADER_SOURCE.replace(
          "void main() {",
          "precision highp int;\n" + woodShaders.glsl + "\nvoid main() {",
        ).replace(
          "base *= texture(map, slotUv(vUv, 0));",
          "if ((specularMaps & 524288) != 0) base.rgb *= woodAlbedo(vHashPosition, distance(woodEye, vWorldPosition)); else base *= texture(map, slotUv(vUv, 0));",
        )
      : STANDARD_FRAGMENT_SHADER_SOURCE;
    const program = createLinkedProgram(
      gl,
      "standard",
      STANDARD_VERTEX_SHADER_SOURCE,
      glClusters?.shader(gl, fragment) ?? fragment,
    );
    try {
      glClusters?.bind(gl, program);
      const names = [
        "viewProjection",
        "model",
        "normalMatrix",
        "baseColor",
        "metalness",
        "roughness",
        "emissive",
        "ambientLight",
        "lightDirection",
        "lightColor",
        "cameraPosition",
        "map",
        "useMap",
        "metalRoughnessMap",
        "useMetalRoughnessMap",
        "emissiveMap",
        "useEmissiveMap",
        "normalMap",
        "useNormalMap",
        "occlusionMap",
        "useOcclusionMap",
        "normalScaleOffset",
        "occlusionStrengthOffset",
        "dielectricReflectanceOffset",
        "environmentMap",
        "environmentIntensity",
        "specularOffset",
        "specularMaps",
        "specularIntensityMap",
        "specularColorMap",
        "clearcoatMap",
        "clearcoatRoughnessMap",
        "clearcoatNormalMap",
        "transmissionScene",
        "transmissionMap",
        "transmissionParams",
        "environmentMaxLod",
        "sheenFactors",
        "sheenColorMap",
        "sheenRoughnessMap",
        "volumeAttenuation",
        "filmFactors",
        "anisotropyFactors",
        "environmentOrientation",
      ];
      return new StandardProgram(
        gl,
        program,
        names.map((name) => requireUniform(gl, program, name, "standard")),
        PunctualLightUniforms.resolve(gl, program, "standard"),
        HemisphereLightUniforms.resolve(gl, program, "standard"),
        ShadowUniforms.resolve(gl, program, "standard"),
      );
    } catch (error: unknown) {
      gl.deleteProgram(program);
      throw error;
    }
  }

  /** Whether {@link StandardProgram.dispose} has run. */
  get disposed(): boolean {
    return this.#disposed;
  }

  /** Makes this the current program. Call before any upload below. */
  use(): void {
    useFogProgram(this.#gl, this.#program);
    if (!this.#environmentUnitSet) {
      // A cube sampler needs its own unit even when the shader skips sampling.
      this.#gl.uniform1i(this.#environmentMap, ENVIRONMENT_TEXTURE_UNIT);
      this.#environmentUnitSet = true;
    }
    this.#colorMirrorValid = false;
  }

  /**
   * Uploads `projection * view` for the viewport being drawn. Column-major, so
   * `transpose` is false — the engine's `Matrix4` layout is already GL's (§7b).
   */
  setViewProjection(matrix: Matrix4): void {
    uploadMatrix4(this.#gl, this.#viewProjectionLocation, matrix);
  }

  /** Uploads one render item's world matrix and its derived normal matrix. */
  setModel(matrix: Matrix4): void {
    uploadMatrix4(this.#gl, this.#modelLocation, matrix);
    uploadNormalMatrix(this.#gl, this.#normalMatrixLocation, matrix);
  }

  /**
   * Uploads §59's `baseColor` as straight-alpha, linear-light RGBA, scaled by
   * the material's `opacity` exactly as `UnlitProgram.setColor` does — see it
   * for the multiply and for why the default reproduces an untouched material's
   * upload bit for bit. Accepts the material's own live array; the values are
   * copied into scratch, so the material keeps ownership of its array.
   */
  setBaseColor(
    color: readonly [number, number, number, number],
    opacity = 1,
    alphaCutoff: number | null = null,
    vertexColors = false,
    unlitMode = 0,
  ): void {
    if (unlitMode !== this.#unlitMode) {
      this.#gl.uniform1i(this.#unlitLocation, unlitMode);
      this.#unlitMode = unlitMode;
    }
    if (vertexColors !== this.#vertexColors) {
      this.#gl.uniform1i(this.#vertexColorsLocation, vertexColors ? 1 : 0);
      this.#vertexColors = vertexColors;
    }
    if (alphaCutoff !== this.#alphaCutoff) {
      this.#gl.uniform1i(this.#maskLocation, alphaCutoff === null ? 0 : 1);
      if (alphaCutoff !== null)
        this.#gl.uniform1f(this.#cutoffLocation, alphaCutoff);
      this.#alphaCutoff = alphaCutoff;
    }
    const alpha = color[3] * opacity;
    const mirror = this.#colorMirror;
    if (
      this.#colorMirrorValid &&
      mirror[0] === color[0] &&
      mirror[1] === color[1] &&
      mirror[2] === color[2] &&
      mirror[3] === alpha
    ) {
      return;
    }
    mirror[0] = color[0];
    mirror[1] = color[1];
    mirror[2] = color[2];
    mirror[3] = alpha;
    this.#colorMirrorValid = true;
    colorScratch[0] = mirror[0];
    colorScratch[1] = mirror[1];
    colorScratch[2] = mirror[2];
    colorScratch[3] = mirror[3];
    this.#gl.uniform4fv(this.#baseColorLocation, colorScratch);
  }

  /**
   * Uploads the three surface parameters §59 puts beside the base colour:
   * `metalness`, `roughness`, and the straight-RGB `emissive` term.
   *
   * One method rather than three, because they are one material's description
   * of one surface and every draw uploads all of them: splitting would triple
   * the call sites for no caller that wants two of the three. Values are
   * uploaded as authored — the material documents 0…1 and does not clamp, and
   * the *shader* applies the one floor it cannot survive without (see the
   * module header).
   */
  setSurface(
    metalness: number,
    roughness: number,
    emissive: readonly [number, number, number],
    dielectricReflectance = 0.04,
    clearcoat = 0,
    clearcoatRoughness = 0,
    clearcoatNormalScale = 1,
    clearcoatNormalScaleY = clearcoatNormalScale,
  ): void {
    if (
      clearcoat !== this.#coat ||
      clearcoatNormalScale !== this.#coatNormalScale ||
      clearcoatNormalScaleY !== this.#coatNormalScaleY ||
      clearcoatRoughness !== this.#coatRoughness
    ) {
      colorScratch[0] = clearcoat;
      colorScratch[1] = clearcoatRoughness;
      colorScratch[2] = clearcoatNormalScale - 1;
      colorScratch[3] = clearcoatNormalScaleY - 1;
      this.#gl.uniform4fv(this.#coatLocation, colorScratch);
      this.#coatNormalScaleY = clearcoatNormalScaleY;
      this.#coatNormalScale = clearcoatNormalScale;
      this.#coat = clearcoat;
      this.#coatRoughness = clearcoatRoughness;
    }
    if (dielectricReflectance !== this.#lastDielectricReflectance) {
      this.#gl.uniform1f(
        this.#dielectricReflectanceLocation,
        dielectricReflectance - 0.04,
      );
      this.#lastDielectricReflectance = dielectricReflectance;
    }
    this.#gl.uniform1f(this.#metalnessLocation, metalness);
    this.#gl.uniform1f(this.#roughnessLocation, roughness);
    vec3Scratch[0] = emissive[0];
    vec3Scratch[1] = emissive[1];
    vec3Scratch[2] = emissive[2];
    this.#gl.uniform3fv(this.#emissiveLocation, vec3Scratch);
  }

  /**
   * Uploads the scene ambient term (§68), straight RGB. Accepts the
   * `SceneLights` record's own live array — copied into scratch, as every
   * upload here is.
   */
  setAmbientLight(color: readonly [number, number, number]): void {
    vec3Scratch[0] = color[0];
    vec3Scratch[1] = color[1];
    vec3Scratch[2] = color[2];
    this.#gl.uniform3fv(this.#ambientLightLocation, vec3Scratch);
  }

  /**
   * Uploads the directional light (§68): the world-space unit vector the light
   * **travels along** (`SceneLights.direction` — the fragment stage negates it)
   * and its colour premultiplied by intensity (`SceneLights.directionalColor`).
   * A frame with no directional light uploads black, which zeroes the whole
   * direct term — one shader, no variants, exactly as in `LitProgram`.
   */
  setDirectionalLight(
    direction: Vector3,
    color: readonly [number, number, number],
  ): void {
    vec3Scratch[0] = direction.x;
    vec3Scratch[1] = direction.y;
    vec3Scratch[2] = direction.z;
    this.#gl.uniform3fv(this.#lightDirectionLocation, vec3Scratch);
    vec3Scratch[0] = color[0];
    vec3Scratch[1] = color[1];
    vec3Scratch[2] = color[2];
    this.#gl.uniform3fv(this.#lightColorLocation, vec3Scratch);
  }

  /**
   * Uploads the frame's point and spot lights (§68, R-17) — or nothing, for a
   * scene that has none. See `PunctualLightUniforms` for the contract and for
   * why "nothing" is load-bearing.
   */
  setPunctualLights(lights: SceneLights): void {
    this.#punctual.upload(lights);
  }

  /**
   * Uploads the frame's hemisphere (§68) — or nothing, for a scene that
   * has none. See `HemisphereLightUniforms` for the contract.
   */
  setHemisphereLight(lights: SceneLights): void {
    this.#hemisphere.upload(lights);
  }

  /**
   * Uploads the frame's shadow matrix, biases and tap size (§69, R-18) — or
   * nothing, for a frame in which no light casts. Call once per viewport; see
   * `ShadowUniforms` for the contract and for why "nothing" is load-bearing.
   */
  setShadow(lights: SceneLights): void {
    this.#shadow.uploadView(lights);
  }

  /**
   * Selects whether the draw about to be issued is shadowed (§49's
   * `receiveShadow`, §69) — see `ShadowUniforms.setReceiving`, whose contract
   * this is verbatim.
   */
  setReceivesShadow(receiving: boolean): void {
    this.#shadow.setReceiving(receiving);
  }

  /** Selects the cube sampler and indirect-light intensity for the active view. */
  setEnvironment(
    intensity: number,
    maxLod = 0,
    orientation?: Float32Array,
  ): void {
    if (orientation !== this.#orientation) {
      this.#gl.uniform4fv(
        this.#orientationLocation,
        orientation ?? colorScratch.fill(0),
      );
      this.#orientation = orientation;
    }
    if (maxLod !== this.#environmentLod) {
      this.#gl.uniform1f(this.#environmentMaxLod, maxLod);
      this.#environmentLod = maxLod;
    }
    if (intensity !== this.#environmentStrength) {
      this.#gl.uniform1f(this.#environmentIntensity, intensity);
      this.#environmentStrength = intensity;
    }
  }

  /**
   * Uploads a homogeneous eye. Perspective views supply a position (w=1);
   * orthographic views supply the camera's world-space backward axis (w=0).
   */
  #woodEye?: GlUniformLocation | null;
  setWoodEye(eye: ArrayLike<number>): void {
    if (this.#woodEye === undefined)
      this.#woodEye = this.#gl.getUniformLocation(this.#program, "woodEye");
    if (this.#woodEye !== null) {
      woodEyeScratch[0] = eye[12];
      woodEyeScratch[1] = eye[13];
      woodEyeScratch[2] = eye[14];
      this.#gl.uniform3fv(this.#woodEye, woodEyeScratch);
    }
  }
  setCameraPosition(x: number, y: number, z: number, w = 1): void {
    colorScratch[0] = x;
    colorScratch[1] = y;
    colorScratch[2] = z;
    colorScratch[3] = w;
    this.#gl.uniform4fv(this.#cameraPositionLocation, colorScratch);
  }

  /** Configures refraction by the dielectric layer in world space. */
  #sheenActive = false;
  setAnisotropy(
    strength = 0,
    rotation = 0,
    flipY = false,
    hasTangent = false,
  ): void {
    if (!strength && !this.#anisotropyActive) return;
    this.#anisotropyActive = strength > 0;
    colorScratch[0] = strength;
    colorScratch[1] = Math.cos(rotation);
    colorScratch[2] = Math.sin(rotation);
    colorScratch[3] = (flipY ? -1 : 1) * (hasTangent ? 2 : 1);
    this.#gl.uniform4fv(this.#anisotropyLocation, colorScratch);
  }
  setFilm(weight = 0, ior = 1.3, range?: readonly [number, number]): void {
    if (!weight && !this.#filmActive) return;
    this.#filmActive = weight > 0;
    colorScratch[0] = weight;
    colorScratch[1] = ior;
    colorScratch[2] = range?.[0] ?? 100;
    colorScratch[3] = range?.[1] ?? 400;
    this.#gl.uniform4fv(this.#filmLocation, colorScratch);
  }
  setSheen(color?: readonly number[], roughness = 0): void {
    const active = !!color && (color[0] > 0 || color[1] > 0 || color[2] > 0);
    if (!active && !this.#sheenActive) return;
    this.#sheenActive = active;
    colorScratch[0] = color?.[0] ?? 0;
    colorScratch[1] = color?.[1] ?? 0;
    colorScratch[2] = color?.[2] ?? 0;
    colorScratch[3] = roughness;
    this.#gl.uniform4fv(this.#sheenLocation, colorScratch);
  }
  /** Configures Beer–Lambert absorption over a world-space reference distance. */
  setDiffuseTransmission(
    weight = 0,
    color: readonly number[] = WHITE_SPECULAR,
    roughness = 0,
    lightMapIntensity = 0,
    retroreflectivity = 0,
  ): void {
    if (this.#retroreflectivity !== retroreflectivity) {
      this.#retroLocation ??= requireUniform(
        this.#gl,
        this.#program,
        "retroreflectivity",
        "standard",
      );
      this.#gl.uniform1f(this.#retroLocation, retroreflectivity);
      this.#retroreflectivity = retroreflectivity;
    }
    if (lightMapIntensity !== this.#lightMapIntensity) {
      this.#lightMapLocation ??= requireUniform(
        this.#gl,
        this.#program,
        "lightMapIntensity",
        "standard",
      );
      this.#gl.uniform1f(this.#lightMapLocation, lightMapIntensity);
      this.#lightMapIntensity = lightMapIntensity;
    }
    if (roughness !== this.#diffuseRoughness) {
      this.#diffuseRoughnessLocation ??= requireUniform(
        this.#gl,
        this.#program,
        "diffuseRoughness",
        "standard",
      );
      this.#gl.uniform1f(this.#diffuseRoughnessLocation, roughness);
      this.#diffuseRoughness = roughness;
    }
    if (!weight && !this.#diffusing) return;
    this.#diffusing = weight > 0;
    this.#diffuseLocation ??= requireUniform(
      this.#gl,
      this.#program,
      "diffuseTransmissionFactors",
      "standard",
    );
    colorScratch[0] = color[0];
    colorScratch[1] = color[1];
    colorScratch[2] = color[2];
    colorScratch[3] = weight;
    this.#gl.uniform4fv(this.#diffuseLocation, colorScratch);
  }
  setVolume(color: readonly number[] | undefined, distance = Infinity): void {
    const active = Number.isFinite(distance);
    if (!active && !this.#absorbing) return;
    this.#absorbing = active;
    for (let i = 0; i < 3; i++) colorScratch[i] = color?.[i] ?? 1;
    colorScratch[3] = 1 / distance;
    this.#gl.uniform4fv(this.#volumeLocation, colorScratch);
  }
  setTransmission(
    weight: number,
    thickness: number,
    ior: number,
    dispersion: number,
    diffuseWeight = 0,
  ): void {
    if (!weight && !diffuseWeight && !this.#transmitting) return;
    colorScratch[0] = weight;
    colorScratch[1] = thickness;
    colorScratch[2] = ior > 0 ? 1 / ior : 0;
    colorScratch[3] = dispersion;
    this.#gl.uniform4fv(this.#transmissionLocation, colorScratch);
    this.#transmitting = weight > 0 || diffuseWeight > 0;
  }
  capture?: TransmissionCapture;
  /** Uploads camera lighting and returns whether the environment used a texture unit. */
  applyViewLighting(
    program: StandardPipeline,
    lights: SceneLights,
    camera: Camera,
    root: Node,
    textures: TextureCache,
  ): boolean {
    const environment = getEnvironmentLight(root);
    let intensity = 0;
    if (environment) {
      this.#gl.activeTexture(GL.TEXTURE0 + ENVIRONMENT_TEXTURE_UNIT);
      const cube = textures.acquireResource(environment.texture);
      if (cube) {
        this.#gl.bindTexture(GL.TEXTURE_CUBE_MAP, cube.texture);
        intensity = environment.intensity;
      }
    }
    program.setEnvironment(
      intensity,
      environment?.texture.radianceMips?.length,
      environment?.orientation,
    );
    program.setAmbientLight(lights.ambientColor);
    program.setHemisphereLight(lights);
    program.setDirectionalLight(lights.direction, lights.directionalColor);
    program.setPunctualLights(lights);
    program.setShadow(lights);
    const eye = camera.transform.worldMatrix.elements;
    if (woodShaders) program.setWoodEye?.(eye);
    const start = camera.projectionMatrix.elements[11] === 0 ? 8 : 12;
    program.setCameraPosition(
      eye[start],
      eye[start + 1],
      eye[start + 2],
      eye[start + 3],
    );
    return environment !== undefined;
  }
  /** The optical pass uses the albedo binding for its independently transformed thickness map. */
  baseMap(
    material: StandardRenderItem["material"],
  ): StandardRenderItem["material"]["map"] {
    return (
      (this.capture?.directionPass || this.capture?.diffusePass
        ? null
        : this.capture?.opticalPass
          ? material.thicknessMap
          : material.map) ?? null
    );
  }
  /** Configures ordinary or instanced programs using the material's authored texture slots. */
  applyMaterial(
    program: StandardPipeline,
    material: StandardRenderItem["material"],
    hasMap: boolean,
    vertexColors: boolean,
    bind: BindStandardTexture,
    model: Matrix4,
    receivesShadow: boolean,
    view: Parameters<TransmissionCapture["texture"]>[0],
    hasTangent: boolean,
  ): void {
    const opacity = material.opacity ?? 1;
    const capture = this.capture;
    const opticalPass = capture?.opticalPass;
    const directionPass = capture?.directionPass;
    const diffusePass = capture?.diffusePass;
    const diffuseField = opticalPass
      ? null
      : capture?.diffuseTexture(view, material);
    const directionField = opticalPass
      ? null
      : capture?.directionTexture(view, material);
    const sceneColor = capture?.texture(view);
    const opticalField = capture?.opticalTexture(view, material);
    let maps = 0;
    if (!material.unlit && !opticalPass) {
      for (const [slot, unit] of SURFACE_TEXTURE_UNITS) {
        const source =
          slot === "metalRoughnessMap" && material.toon
            ? material.toon.gradientMap
            : slot === "occlusionMap"
              ? (diffuseField ?? material.lightMap ?? material.occlusionMap)
              : slot === "sheenRoughnessMap" && directionField
                ? directionField
                : material[slot];
        if (source && bind(unit, source)) maps |= 1 << unit;
      }
    }
    if (
      !material.unlit &&
      material.transmission > 0 &&
      !opticalPass &&
      sceneColor &&
      bind(13, sceneColor)
    ) {
      maps |= 1 << 13;
    }
    if (
      opticalPass &&
      material.alphaCutoff != null &&
      material.map &&
      bind(8, material.map)
    )
      maps |= 1 << 8;
    if (diffusePass) {
      const color =
        diffusePass === "color"
          ? material.diffuseTransmissionColorMap
          : diffusePass === "irradiance"
            ? material.lightMap
            : material.occlusionMap;
      const factor =
        diffusePass === "color"
          ? material.diffuseTransmissionMap
          : material.thicknessMap;
      if (
        diffusePass === "auxiliary" &&
        material.diffuseRoughnessMap &&
        bind(SPECULAR_TEXTURE_UNIT + 1, material.diffuseRoughnessMap)
      )
        maps |= 1 << (SPECULAR_TEXTURE_UNIT + 1);
      if (color && bind(6, color)) maps |= 1 << 6;
      if (factor && bind(15, factor)) maps |= 1 << 15;
    } else if (directionPass) {
      if (material.anisotropyMap && bind(6, material.anisotropyMap))
        maps |= 1 << 6;
      if (material.sheenRoughnessMap && bind(15, material.sheenRoughnessMap))
        maps |= 1 << 15;
    } else if (opticalPass) {
      if (material.iridescenceMap && bind(6, material.iridescenceMap))
        maps |= 1 << 6;
      if (
        material.iridescenceThicknessMap &&
        bind(15, material.iridescenceThicknessMap)
      )
        maps |= 1 << 15;
    }
    const weights = opticalPass
      ? material.transmissionMap
      : (opticalField ?? material.transmissionMap);
    if (
      (opticalPass || opticalField || maps & (1 << 13)) &&
      weights &&
      bind(14, weights)
    )
      maps |= 1 << 14;
    program.setAnisotropy?.(
      material.anisotropy,
      material.anisotropyRotation,
      material.anisotropyMapFlipY,
      hasTangent,
    );
    program.setFilm?.(
      material.iridescence,
      material.iridescenceIOR,
      material.iridescenceThicknessRange,
    );
    program.setDiffuseTransmission?.(
      material.diffuseTransmission,
      material.diffuseTransmissionColor,
      material.diffuseRoughness,
      material.lightMap ? material.lightMapIntensity : 0,
      material.retroreflectivity,
    );
    program.setVolume?.(
      material.attenuationColor,
      material.attenuationDistance,
    );
    program.setTransmission?.(
      maps & (1 << 13) ? material.transmission : 0,
      material.thickness,
      material.ior,
      material.dispersion ?? 0,
      material.diffuseTransmission,
    );
    program.setSheen?.(material.sheenColor, material.sheenRoughness);
    const mappedBase = !!(maps & (1 << NORMAL_TEXTURE_UNIT));
    const mappedCoat = !!(maps & (1 << 12));
    program.setSpecular?.(
      material.specularIntensity,
      material.specularColor,
      physicalMapFlags(maps) |
        (material.flatShading ? 1048576 : 0) |
        (material.liveWood ? 524288 : 0) |
        (material.lightMap ? 131072 : 0) |
        (material.lightMapChannel === 1 ? 262144 : 0) |
        (opticalField && !opticalPass ? 512 : 0) |
        (directionField ? 1024 : 0) |
        (diffuseField && maps & (1 << OCCLUSION_TEXTURE_UNIT) ? 16384 : 0) |
        (diffuseField &&
        (material.diffuseRoughnessMap ||
          material.occlusionMap ||
          (material.thickness > 0 && material.thicknessMap))
          ? 32768
          : 0) |
        (material.heightMapped && mappedBase ? 65536 : 0) |
        (material.normalMapFlipY && mappedBase ? 2048 : 0) |
        (material.clearcoatNormalMapFlipY && mappedCoat ? 4096 : 0) |
        (hasTangent && (mappedBase || mappedCoat) ? 8192 : 0),
    );
    program.setTextureTransforms?.(
      material.textureTransformRows ?? null,
      material.version,
    );
    program.setFeatures(
      hasMap,
      !!(maps & (1 << METAL_ROUGHNESS_TEXTURE_UNIT)),
      !!(maps & (1 << EMISSIVE_TEXTURE_UNIT)),
      !!(maps & (1 << NORMAL_TEXTURE_UNIT)),
      !!(maps & (1 << OCCLUSION_TEXTURE_UNIT)),
    );
    program.setMapFactors(
      material.normalScale,
      material.occlusionStrength,
      material.normalScaleY,
    );
    program.setReceivesShadow(receivesShadow);
    program.setModel(model);
    const mode = diffusePass
      ? diffusePass === "color"
        ? 5
        : diffusePass === "irradiance"
          ? 7
          : 6
      : opticalPass
        ? directionPass
          ? 4
          : 3
        : material.unlit
          ? (material.transparent || material.alphaToCoverage) &&
            material.alphaCutoff == null
            ? 2
            : 1
          : material.toon
            ? -1
            : 0;
    program.setBaseColor(
      material.baseColor,
      opacity,
      material.alphaToCoverage && material.alphaCutoff != null && !opticalPass
        ? -1 - material.alphaCutoff
        : material.alphaCutoff,
      vertexColors,
      material.alphaHash ? mode + (mode < 0 ? -32 : 32) : mode,
    );
    program.setSurface(
      material.metalness,
      material.roughness,
      material.emissive,
      material.dielectricReflectance,
      material.clearcoat,
      material.clearcoatRoughness,
      material.clearcoatNormalScale,
      material.clearcoatNormalScaleY,
    );
  }

  /** Restores the texture units touched by the standard pipeline, including on a failed draw. */
  releaseMaps(
    units: number,
    nodeUnitsBound: number,
    textureBound: boolean,
    mapUnitActive: boolean,
  ): void {
    const gl = this.#gl;
    const metalRoughnessBound = !!(units & (1 << METAL_ROUGHNESS_TEXTURE_UNIT));
    const emissiveBound = !!(units & (1 << EMISSIVE_TEXTURE_UNIT));
    const normalBound = !!(units & (1 << NORMAL_TEXTURE_UNIT));
    const occlusionBound = !!(units & (1 << OCCLUSION_TEXTURE_UNIT));
    const specularBound = physicalMapFlags(units);
    if (metalRoughnessBound && nodeUnitsBound === 0) {
      // Unit 2 is already active when this frame bound only the packed map.
      // If unit 0 was also borrowed, the restore above moved the active
      // unit back to 0 and we have to re-select 2 before unbinding. Binding
      // unit 3 after unit 2 does the same: the active unit is no longer 2.
      if (
        textureBound ||
        mapUnitActive ||
        emissiveBound ||
        normalBound ||
        occlusionBound ||
        specularBound !== 0
      ) {
        gl.activeTexture(GL.TEXTURE0 + METAL_ROUGHNESS_TEXTURE_UNIT);
      }
      gl.bindTexture(GL.TEXTURE_2D, null);
      if (!emissiveBound) {
        gl.activeTexture(GL.TEXTURE0);
      }
    }
    if (emissiveBound) {
      // Unit 3 is already active when this frame bound only the emissive
      // map. Restoring unit 0 and/or unit 2 first leaves a different unit
      // active, so re-select 3 before unbinding.
      if (
        textureBound ||
        metalRoughnessBound ||
        mapUnitActive ||
        normalBound ||
        occlusionBound ||
        specularBound !== 0
      ) {
        gl.activeTexture(GL.TEXTURE0 + EMISSIVE_TEXTURE_UNIT);
      }
      gl.bindTexture(GL.TEXTURE_2D, null);
      gl.activeTexture(GL.TEXTURE0);
    }
    if (normalBound) {
      gl.activeTexture(GL.TEXTURE0 + NORMAL_TEXTURE_UNIT);
      gl.bindTexture(GL.TEXTURE_2D, null);
    }
    if (occlusionBound) {
      gl.activeTexture(GL.TEXTURE0 + OCCLUSION_TEXTURE_UNIT);
      gl.bindTexture(GL.TEXTURE_2D, null);
    }
    for (let i = 0; i < 9; i++)
      if (specularBound & (1 << i)) {
        gl.activeTexture(GL.TEXTURE0 + physicalTextureUnit(i));
        gl.bindTexture(GL.TEXTURE_2D, null);
      }
    if (normalBound || occlusionBound || specularBound !== 0)
      gl.activeTexture(GL.TEXTURE0);
  }

  /** Selects dielectric Fresnel factors and the active specular and clearcoat maps. */
  setSpecular(
    intensity = 1,
    color: readonly number[] = WHITE_SPECULAR,
    maps = 0,
  ): void {
    const mirror = this.#specularMirror;
    if (
      mirror[0] !== color[0] ||
      mirror[1] !== color[1] ||
      mirror[2] !== color[2] ||
      mirror[3] !== intensity
    ) {
      for (let i = 0; i < 4; i++) {
        mirror[i] = i === 3 ? intensity : color[i];
        colorScratch[i] = mirror[i] - 1;
      }
      this.#gl.uniform4fv(this.#specularLocation, colorScratch);
    }
    if (maps !== this.#specularMaps) {
      this.#gl.uniform1i(this.#specularMapsLocation, maps);
      for (let i = 0; i < 9; i++)
        if (maps & (1 << i))
          this.#gl.uniform1i(
            this.#specularSamplerLocations[i],
            physicalTextureUnit(i),
          );
      this.#specularMaps = maps;
    }
  }
  /** Uploads per-slot UV rows on change and restores identity after a transformed draw. */
  setTextureTransforms(rows: Float32Array | null, version: number): void {
    if (rows === this.#uvRows && (rows === null || version === this.#uvVersion))
      return;
    this.#uvLocation ??= requireUniform(
      this.#gl,
      this.#program,
      "textureUvRows[0]",
      "standard",
    );
    let upload = rows ?? IDENTITY_UV_ROWS;
    if (rows && rows.length < IDENTITY_UV_ROWS.length) {
      upload = this.#legacyUvRows ??= new Float32Array(IDENTITY_UV_ROWS.length);
      upload.fill(0);
      upload.set(rows);
    }
    this.#gl.uniform4fv(this.#uvLocation, upload);
    this.#uvRows = rows;
    this.#uvVersion = version;
  }

  /**
   * Selects whether this draw samples the bound base-colour texture (§59's
   * `map`), the packed metallic-roughness map, and/or the emissive map.
   * Identical in contract to `LitProgram.setFeatures` — mirrored on the
   * CPU, uploaded only on change, sampler units uploaded lazily the first
   * time this program draws that texture at all. Extra booleans default
   * `false` so a one-argument call stays the untextured-MR/emissive draw
   * it was before those maps existed (R-19: a uniform switch, not a
   * shader variant).
   */
  setFeatures(
    useMap: boolean,
    useMetalRoughnessMap = false,
    useEmissiveMap = false,
    useNormalMap = false,
    useOcclusionMap = false,
  ): void {
    if (useMap !== this.#useMap) {
      if (useMap && !this.#samplerUploaded) {
        this.#gl.uniform1i(this.#mapLocation, MAP_TEXTURE_UNIT);
        this.#samplerUploaded = true;
      }
      this.#gl.uniform1i(this.#useMapLocation, useMap ? 1 : 0);
      this.#useMap = useMap;
    }
    if (useMetalRoughnessMap !== this.#useMetalRoughnessMap) {
      if (useMetalRoughnessMap && !this.#metalRoughnessSamplerUploaded) {
        this.#gl.uniform1i(
          this.#metalRoughnessMapLocation,
          METAL_ROUGHNESS_TEXTURE_UNIT,
        );
        this.#metalRoughnessSamplerUploaded = true;
      }
      this.#gl.uniform1i(
        this.#useMetalRoughnessMapLocation,
        useMetalRoughnessMap ? 1 : 0,
      );
      this.#useMetalRoughnessMap = useMetalRoughnessMap;
    }
    if (useEmissiveMap !== this.#useEmissiveMap) {
      if (useEmissiveMap && !this.#emissiveSamplerUploaded) {
        this.#gl.uniform1i(this.#emissiveMapLocation, EMISSIVE_TEXTURE_UNIT);
        this.#emissiveSamplerUploaded = true;
      }
      this.#gl.uniform1i(this.#useEmissiveMapLocation, useEmissiveMap ? 1 : 0);
      this.#useEmissiveMap = useEmissiveMap;
    }
    if (useNormalMap !== this.#useNormalMap) {
      if (useNormalMap && !this.#normalSamplerUploaded) {
        this.#gl.uniform1i(this.#normalMapLocation, NORMAL_TEXTURE_UNIT);
        this.#normalSamplerUploaded = true;
      }
      this.#gl.uniform1i(this.#useNormalMapLocation, useNormalMap ? 1 : 0);
      this.#useNormalMap = useNormalMap;
    }
    if (useOcclusionMap !== this.#useOcclusionMap) {
      if (useOcclusionMap && !this.#occlusionSamplerUploaded) {
        this.#gl.uniform1i(this.#occlusionMapLocation, OCCLUSION_TEXTURE_UNIT);
        this.#occlusionSamplerUploaded = true;
      }
      this.#gl.uniform1i(
        this.#useOcclusionMapLocation,
        useOcclusionMap ? 1 : 0,
      );
      this.#useOcclusionMap = useOcclusionMap;
    }
  }

  /** Offset encoding makes GL's zero-initialized uniforms the glTF defaults. */
  setMapFactors(
    normalScale = 1,
    occlusionStrength = 1,
    normalScaleY = normalScale,
  ): void {
    if (
      normalScale !== this.#normalScale ||
      normalScaleY !== this.#normalScaleY
    ) {
      vec3Scratch[0] = normalScale - 1;
      vec3Scratch[1] = normalScaleY - 1;
      vec3Scratch[2] = 0;
      this.#gl.uniform3fv(this.#normalScaleLocation, vec3Scratch);
      this.#normalScaleY = normalScaleY;
      this.#normalScale = normalScale;
    }
    if (occlusionStrength !== this.#occlusionStrength) {
      this.#gl.uniform1f(
        this.#occlusionStrengthLocation,
        occlusionStrength - 1,
      );
      this.#occlusionStrength = occlusionStrength;
    }
  }

  /**
   * Deletes the GL program (§83). Idempotent.
   *
   * **Only call this on a live context** — see `UnlitProgram.dispose`.
   */
  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    this.#gl.deleteProgram(this.#program);
  }
}

/**
 * Opts this process's `WebglRenderer`s into §59's metallic-roughness surfaces
 * (§62; 2026-09-11, owner decision).
 *
 * ```ts
 * import { registerStandardPipeline } from "@fourjs/render-webgl";
 * registerStandardPipeline();          // once, at application setup
 * ```
 *
 * Calling it is what links this module — the program and its two shaders —
 * into the bundle; a build that never calls it carries none of it. The
 * program still compiles **lazily, on each renderer's first `"standard"`
 * item**, never here and never at renderer initialize, so registration alone
 * changes no GL transcript. Without it, `StandardMaterial` draws are skipped
 * with one development warning. Idempotent.
 */
export function registerStandardPipeline(): void {
  setStandardPipelineFactory({
    createTransmissionCapture: () => new TransmissionCapture(),
    create(gl: WebglContext, capture?: TransmissionCapture): StandardProgram {
      const program = StandardProgram.create(gl);
      program.capture = capture;
      return program;
    },
  });
}
