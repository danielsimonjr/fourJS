import {
  channel,
  colorMap,
  detailNormal,
  hitUV,
  hitUVLod,
} from "./trace-material.js";
import { rayIndex, type SurfaceHit } from "./ray-index.js";
import {
  fogOpacity,
  incidentLight,
  sampleTraceMap,
} from "./trace-environment.js";
import type { TraceLight, TraceScene, TraceWorld } from "./trace-types.js";
import type { Vec, ViewSettings } from "./types.js";

/** A bounded still image request, with no DOM or renderer state. */
export interface TraceJob {
  scene: TraceScene;
  world?: TraceWorld;
  background: Vec;
  width: number;
  height: number;
  samples: number;
  exposure: number;
  shadows: boolean;
  toneMapping: ViewSettings["toneMapping"];
}

const scale = (a: Vec, t: number): Vec => [a[0] * t, a[1] * t, a[2] * t];
const mul = (a: Vec, b: Vec): Vec => [a[0] * b[0], a[1] * b[1], a[2] * b[2]];
const plus = (a: Vec, b: Vec, t = 1): Vec => [
  a[0] + b[0] * t,
  a[1] + b[1] * t,
  a[2] + b[2] * t,
];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v: Vec) => scale(v, 1 / Math.max(1e-18, Math.sqrt(dot(v, v))));
const white: Vec = [1, 1, 1];
const clamp = (x: number) => Math.min(1, Math.max(0, x));

function refract(d: Vec, n: Vec, eta: number): Vec | null {
  const cosI = clamp(-dot(n, d));
  const sinT2 = eta * eta * (1 - cosI * cosI);
  if (sinT2 >= 1) return null;
  const cosT = Math.sqrt(1 - sinT2);
  return unit(plus(scale(d, eta), n, eta * cosI - cosT));
}

function thinFilmFresnel(
  filmIOR: number,
  thicknessNm: number,
  cosTheta: number,
): Vec {
  const sinT2 = (1 - cosTheta * cosTheta) / Math.max(1, filmIOR * filmIOR);
  const cosT = Math.sqrt(Math.max(0, 1 - sinT2));
  const opd = 2 * filmIOR * thicknessNm * cosT;
  const r0 = ((filmIOR - 1) / (filmIOR + 1)) ** 2;
  const f = r0 + (1 - r0) * (1 - cosTheta) ** 5;
  // Constructive/destructive phase interference at red (650nm), green (532nm), blue (460nm).
  const wave = (nm: number) =>
    clamp(0.15 + 0.85 * (0.5 + 0.5 * Math.cos((2 * Math.PI * opd) / nm)));
  const amp = 0.35 + 0.65 * f;
  return [amp * wave(650), amp * wave(532), amp * wave(460)];
}

function volumeAttenuation(
  color: Vec,
  thickness: number,
  attenuationColor: Vec | undefined,
  attenuationDistance: number | undefined,
): Vec {
  if (
    !attenuationColor ||
    !attenuationDistance ||
    !Number.isFinite(attenuationDistance) ||
    attenuationDistance <= 0 ||
    thickness <= 0
  )
    return color;
  const factor = thickness / attenuationDistance;
  return [
    color[0] * Math.exp(Math.log(Math.max(1e-4, attenuationColor[0])) * factor),
    color[1] * Math.exp(Math.log(Math.max(1e-4, attenuationColor[1])) * factor),
    color[2] * Math.exp(Math.log(Math.max(1e-4, attenuationColor[2])) * factor),
  ];
}
const fallback: TraceLight = {
  kind: "directional",
  color: [1, 0.97, 0.93],
  position: [0, 0, 0],
  direction: unit([-0.42, -1, -0.6]),
  intensity: 2.25,
};

function attribute(
  values: Float32Array,
  hit: SurfaceHit,
  size: number,
  k: number,
) {
  const { a, b, c, u, v } = hit;
  return (
    values[a * size + k] * (1 - u - v) +
    values[b * size + k] * u +
    values[c * size + k] * v
  );
}
function vertex(values: Float32Array, hit: SurfaceHit, size: number): Vec {
  return [
    attribute(values, hit, size, 0),
    attribute(values, hit, size, 1),
    attribute(values, hit, size, 2),
  ];
}
/** The share of light that passes through the surface, before the metal share. */
function transmitted(hit: SurfaceHit) {
  const { transmission = 0, maps } = hit.mesh;
  if (!(transmission > 0)) return 0;
  const map = maps?.transmission;
  return clamp(transmission * (map ? channel(map, ...hitUV(hit, map), 0) : 1));
}
function coverage(hit: SurfaceHit) {
  const {
    opacity,
    colors,
    positions,
    texture,
    maps,
    alphaCutoff,
    transparent,
  } = hit.mesh;
  let alpha = opacity;
  if (colors && colors.length * 3 === positions.length * 4)
    alpha *= attribute(colors, hit, 4, 3);
  if (texture) alpha *= channel(texture, ...hitUV(hit, texture), 3);
  if (maps?.alpha) alpha *= channel(maps.alpha, ...hitUV(hit, maps.alpha), 1);
  if (alphaCutoff && alpha < alphaCutoff) return 0;
  return transparent === false ? 1 : clamp(alpha);
}
function albedo(hit: SurfaceHit, dpdx: Vec, dpdy: Vec, lodBias: number) {
  const { colors, positions, texture } = hit.mesh;
  let color = hit.mesh.color;
  if (colors)
    color = mul(
      color,
      vertex(colors, hit, (3 * colors.length) / positions.length),
    );
  if (texture) {
    const lod = hitUVLod(hit, texture, dpdx, dpdy, lodBias);
    color = mul(color, colorMap(texture, ...hitUV(hit, texture), lod));
  }
  return color;
}
function srgbChannelToLinear(c: number): number {
  const x = clamp(c);
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
}

function linearToByte(value: number): number {
  const x = clamp(value);
  return (
    255 * (x < 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055)
  );
}

// Column-major 3x3 matrices matching native @fourjs/render filmicMatrices (r187 AgX).
const AGX_TO_2020: readonly (readonly number[])[] = [
  [0.6274, 0.0691, 0.0164],
  [0.3293, 0.9195, 0.088],
  [0.0433, 0.0113, 0.8956],
];
const AGX_INSET: readonly (readonly number[])[] = [
  [0.8566271533, 0.1373189729, 0.111898213],
  [0.0951212405, 0.7612419906, 0.0767994186],
  [0.0482516061, 0.1014390365, 0.8113023684],
];
const AGX_OUTSET: readonly (readonly number[])[] = [
  [1.1271005818, -0.1413297635, -0.1413297635],
  [-0.1106066431, 1.1578237022, -0.1106066431],
  [-0.0164939387, -0.0164939387, 1.2519364066],
];
const AGX_TO_SRGB: readonly (readonly number[])[] = [
  [1.6605, -0.1246, -0.0182],
  [-0.5876, 1.1329, -0.1006],
  [-0.0728, -0.0083, 1.1187],
];

function mulMat3Col(m: readonly (readonly number[])[], v: Vec): Vec {
  return [
    m[0][0] * v[0] + m[1][0] * v[1] + m[2][0] * v[2],
    m[0][1] * v[0] + m[1][1] * v[1] + m[2][1] * v[2],
    m[0][2] * v[0] + m[1][2] * v[1] + m[2][2] * v[2],
  ];
}

function displayRgb(rgb: Vec, mode: ViewSettings["toneMapping"]): Vec {
  const r0 = Math.max(0, rgb[0]);
  const g0 = Math.max(0, rgb[1]);
  const b0 = Math.max(0, rgb[2]);
  if (mode === "linear" || mode === "none") {
    return [linearToByte(r0), linearToByte(g0), linearToByte(b0)];
  }
  if (mode === "reinhard") {
    return [
      linearToByte(r0 / (1 + r0)),
      linearToByte(g0 / (1 + g0)),
      linearToByte(b0 / (1 + b0)),
    ];
  }
  if (mode === "cineon") {
    const mapCineon = (v: number) => {
      const x = Math.max(0, v - 0.004);
      const s = x * 6.2;
      return Math.pow((x * (s + 0.5)) / (x * (s + 1.7) + 0.06), 2.2);
    };
    return [
      linearToByte(mapCineon(r0)),
      linearToByte(mapCineon(g0)),
      linearToByte(mapCineon(b0)),
    ];
  }
  if (mode === "aces") {
    const mapAces = (x: number) =>
      (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
    return [
      linearToByte(mapAces(r0)),
      linearToByte(mapAces(g0)),
      linearToByte(mapAces(b0)),
    ];
  }
  if (mode === "agx") {
    const inset = mulMat3Col(AGX_INSET, mulMat3Col(AGX_TO_2020, [r0, g0, b0]));
    const poly = (v: number) => {
      const x = clamp((Math.log2(Math.max(v, 1e-10)) + 12.47393) / 16.499999);
      const x2 = x * x;
      const x4 = x2 * x2;
      return (
        15.5 * x4 * x2 -
        40.14 * x4 * x +
        31.96 * x4 -
        6.868 * x2 * x +
        0.4298 * x2 +
        0.1191 * x -
        0.00232
      );
    };
    const contrast: Vec = [poly(inset[0]), poly(inset[1]), poly(inset[2])];
    const out = mulMat3Col(AGX_OUTSET, contrast);
    const wide: Vec = [
      Math.pow(Math.max(0, out[0]), 2.2),
      Math.pow(Math.max(0, out[1]), 2.2),
      Math.pow(Math.max(0, out[2]), 2.2),
    ];
    const mapped = mulMat3Col(AGX_TO_SRGB, wide);
    return [
      linearToByte(mapped[0]),
      linearToByte(mapped[1]),
      linearToByte(mapped[2]),
    ];
  }
  if (mode === "neutral") {
    const minC = Math.min(r0, g0, b0);
    const offset = minC < 0.08 ? minC - 6.25 * minC * minC : 0.04;
    let r = r0 - offset;
    let g = g0 - offset;
    let b = b0 - offset;
    const peak = Math.max(r, g, b);
    if (peak >= 0.76) {
      const d = 1 - 0.76;
      const newPeak = 1 - (d * d) / (peak + d - 0.76);
      const ratio = newPeak / peak;
      r *= ratio;
      g *= ratio;
      b *= ratio;
      const weight = 1 - 1 / (0.15 * (peak - newPeak) + 1);
      r += (newPeak - r) * weight;
      g += (newPeak - g) * weight;
      b += (newPeak - b) * weight;
    }
    return [linearToByte(r), linearToByte(g), linearToByte(b)];
  }
  return [
    linearToByte(1 - Math.exp(-r0)),
    linearToByte(1 - Math.exp(-g0)),
    linearToByte(1 - Math.exp(-b0)),
  ];
}

/**
 * Estimator weight of the transmission lobe: its share of the light that the
 * specular lobe did not reflect, divided by the probability of picking it. A
 * refracted ray and a totally reflected ray carry the same share.
 */
export function transmissionWeight(
  fresnel: readonly [number, number, number],
  transmission: number,
  coatAtten: number,
  probability: number,
): [number, number, number] {
  const share = (transmission * coatAtten) / probability;
  return [
    (1 - fresnel[0]) * share,
    (1 - fresnel[1]) * share,
    (1 - fresnel[2]) * share,
  ];
}

/** Deterministic CPU path tracer with direct light sampling and four surface bounces. */
export function traceImage(job: TraceJob, progress?: (done: number) => void) {
  const {
    scene,
    world,
    background,
    width,
    height,
    samples,
    exposure,
    shadows,
    toneMapping,
  } = job;
  if (
    ![width, height, samples].every((n) => Number.isInteger(n) && n > 0) ||
    width > 4096 ||
    height > 4096 ||
    samples > 128
  )
    throw Error("Invalid path tracing resolution or sample count.");
  const { camera } = scene;
  // Keep standalone jobs compatible. An explicit world, including a dark
  // scene, owns the lighting instead of an unconditional fallback sun.
  const lights =
    world || scene.lights.length ? scene.lights.slice() : [fallback];
  if (world?.sun && !lights.some((light) => light.kind === "directional"))
    lights.push({
      ...fallback,
      direction: unit([-4, -8, -5]),
      color: white,
      intensity: world.sun,
    });
  const backdropSum: Vec = [0, 0, 0];
  let backdropWeight = 0,
    fogWeight = 0;
  const black: Vec = [0, 0, 0];
  const hit = rayIndex(scene.meshes);
  let seed = 14931;
  function random() {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  }
  function diffuse(normal: Vec) {
    const angle = 2 * Math.PI * random(),
      z = 2 * random() - 1,
      r = Math.sqrt(1 - z * z);
    return unit(plus(normal, [Math.cos(angle) * r, Math.sin(angle) * r, z]));
  }
  function covered(hit: SurfaceHit) {
    const alpha = coverage(hit);
    return alpha >= 1 || (alpha > 0 && random() < alpha);
  }
  function occludes(hit: SurfaceHit) {
    if (hit.mesh.castShadow === false) return false;
    if (!covered(hit)) return false;
    const trans = transmitted(hit);
    return trans <= 0 || random() >= trans * 0.85;
  }
  function path(x: number, y: number) {
    const primary = plus(
      plus(camera.direction, camera.directionX, x),
      camera.directionY,
      y,
    );
    // The camera plane is one view unit forward. Convert axial clip depths
    // to distances along this normalized ray (orthographic rays stay unit length).
    const clipScale = Math.sqrt(dot(primary, primary));
    let direction = unit(primary);
    let origin = plus(
      plus(camera.origin, camera.originX, x),
      camera.originY,
      y,
    );
    let gain: Vec = white,
      radiance: Vec = [0, 0, 0],
      lodBias = 0;
    const zeroVec: Vec = [0, 0, 0];
    const pixelStep = (
      dOrig: Vec,
      dDir: Vec,
      invRes: number,
      dist: number,
      nrm: Vec,
    ): Vec => {
      const ox = dOrig[0] * invRes;
      const oy = dOrig[1] * invRes;
      const oz = dOrig[2] * invRes;
      const px = dDir[0] * invRes;
      const py = dDir[1] * invRes;
      const pz = dDir[2] * invRes;
      if (ox === 0 && oy === 0 && oz === 0 && px === 0 && py === 0 && pz === 0)
        return zeroVec;
      const proj = direction[0] * px + direction[1] * py + direction[2] * pz;
      const invScale = 1 / Math.max(1e-18, clipScale);
      const ddx = (px - direction[0] * proj) * invScale;
      const ddy = (py - direction[1] * proj) * invScale;
      const ddz = (pz - direction[2] * proj) * invScale;
      const rx = ox + dist * ddx;
      const ry = oy + dist * ddy;
      const rz = oz + dist * ddz;
      const dn =
        direction[0] * nrm[0] + direction[1] * nrm[1] + direction[2] * nrm[2];
      const denom = Math.abs(dn) < 0.05 ? (dn < 0 ? -0.05 : 0.05) : dn;
      const dt = -(rx * nrm[0] + ry * nrm[1] + rz * nrm[2]) / denom;
      return [
        rx + dt * direction[0],
        ry + dt * direction[1],
        rz + dt * direction[2],
      ];
    };
    for (let depth = 0; depth < 4; depth++) {
      const target = hit(
        origin,
        direction,
        depth ? 0.00001 : (camera.near ?? 0.00001) * clipScale,
        depth ? Infinity : (camera.far ?? Infinity) * clipScale,
        covered,
      );
      if (!target) {
        if (!depth) {
          if (!world?.backdrop) return background;
          const backdrop = sampleTraceMap(world.backdrop, direction, x, y);
          for (let i = 0; i < 3; i++) backdropSum[i] += clamp(backdrop[i]);
          backdropWeight++;
          return black;
        }
        const sky = world
          ? incidentLight(world, direction)
          : scale(background, 0.28 + 0.36 * (direction[1] + 1));
        return plus(radiance, mul(gain, sky));
      }
      const { distance, mesh } = target;
      origin = plus(origin, direction, distance);
      if (world?.fog) {
        if (!depth) {
          // Orthographic rays start on a plane, so their distance to the eye
          // also includes the perpendicular offset of the individual ray.
          const eye = camera.eye;
          const range = eye
            ? Math.hypot(
                origin[0] - eye[0],
                origin[1] - eye[1],
                origin[2] - eye[2],
              )
            : distance;
          const opacity = fogOpacity(world.fog, range);
          fogWeight += opacity;
          if (opacity >= 1) return black;
          gain = scale(gain, 1 - opacity);
        } else {
          // Apply Beer-Lambert distance fog along secondary bounces (mirrors,
          // glossy reflections, refractions) in linear working space.
          const segOpacity = fogOpacity(world.fog, distance);
          if (segOpacity > 0) {
            const fogLinear: Vec = [
              srgbChannelToLinear(world.fog.color[0]),
              srgbChannelToLinear(world.fog.color[1]),
              srgbChannelToLinear(world.fog.color[2]),
            ];
            radiance = plus(radiance, mul(gain, fogLinear), segOpacity);
            if (segOpacity >= 1) return radiance;
            gain = scale(gain, 1 - segOpacity);
          }
        }
      }
      const epsilon = Math.max(1e-5, distance * 1e-6);
      const surfacePoint = origin;
      let n = mesh.normals ? vertex(mesh.normals, target, 3) : target.normal;
      if (dot(n, n) < 1e-14) n = target.normal;
      n = unit(n);
      const frontFace = dot(n, direction) <= 0;
      if (!frontFace) n = scale(n, -1);
      const { maps } = mesh;
      const dpdx = !depth
        ? pixelStep(camera.originX, camera.directionX, 1 / width, distance, n)
        : zeroVec;
      const dpdy = !depth
        ? pixelStep(camera.originY, camera.directionY, 1 / height, distance, n)
        : zeroVec;
      const paint = albedo(target, dpdx, dpdy, lodBias);
      const emission = maps?.emissive
        ? mul(
            mesh.emission,
            colorMap(
              maps.emissive,
              ...hitUV(target, maps.emissive),
              hitUVLod(target, maps.emissive, dpdx, dpdy, lodBias),
            ),
          )
        : mesh.emission;
      radiance = plus(radiance, mul(gain, emission));
      if (maps?.light) {
        const coords = hitUV(target, maps.light);
        const lightLod = hitUVLod(target, maps.light, dpdx, dpdy, lodBias);
        radiance = plus(
          radiance,
          mul(
            gain,
            mul(paint, [
              channel(maps.light, ...coords, 0, false, lightLod),
              channel(maps.light, ...coords, 1, false, lightLod),
              channel(maps.light, ...coords, 2, false, lightLod),
            ]),
          ),
          mesh.lightIntensity ?? 1,
        );
      }
      const occlusion = maps?.ao
        ? clamp(
            1 -
              (mesh.aoIntensity ?? 1) *
                (1 -
                  channel(
                    maps.ao,
                    ...hitUV(target, maps.ao),
                    0,
                    false,
                    hitUVLod(target, maps.ao, dpdx, dpdy, lodBias),
                  )),
          )
        : 1;
      if (mesh.unlit) return plus(radiance, mul(gain, paint), occlusion);
      if (maps?.normal || maps?.bump) {
        // A perturbed normal affects lighting, never the geometric ray offset.
        const geometric = unit(target.normal);
        origin = plus(
          origin,
          geometric,
          dot(geometric, direction) > 0 ? -epsilon : epsilon,
        );
        const detail = detailNormal(target, n);
        if (dot(detail, direction) <= 0) n = detail;
      } else origin = plus(origin, n, epsilon);
      const metalness =
        mesh.metalness *
        (maps?.metalness
          ? channel(
              maps.metalness,
              ...hitUV(target, maps.metalness),
              2,
              false,
              hitUVLod(target, maps.metalness, dpdx, dpdy, lodBias),
            )
          : 1);
      const roughness =
        mesh.roughness *
        (maps?.roughness
          ? channel(
              maps.roughness,
              ...hitUV(target, maps.roughness),
              1,
              false,
              hitUVLod(target, maps.roughness, dpdx, dpdy, lodBias),
            )
          : 1);
      lodBias = Math.min(4, lodBias + roughness * 2);
      const ior = mesh.ior ?? 1.5;
      const ndotv = clamp(-dot(n, direction));
      const dielectric =
        ((ior - 1) / (ior + 1)) ** 2 * (mesh.specularIntensity ?? 1);
      const tint = mesh.specularColor ?? white;
      const f0 = plus(
        scale(
          maps?.specular
            ? mul(
                tint,
                colorMap(maps.specular, ...hitUV(target, maps.specular)),
              )
            : tint,
          dielectric * (1 - metalness),
        ),
        paint,
        metalness,
      );
      let fresnel = plus(f0, plus(white, f0, -1), (1 - ndotv) ** 5);

      const iridescence =
        mesh.iridescence && mesh.iridescence > 0
          ? clamp(
              mesh.iridescence *
                (maps?.iridescence
                  ? channel(
                      maps.iridescence,
                      ...hitUV(target, maps.iridescence),
                      0,
                    )
                  : 1),
            )
          : 0;
      if (iridescence > 0) {
        const range = mesh.iridescenceThicknessRange ?? [100, 400];
        const tSample = maps?.iridescenceThickness
          ? channel(
              maps.iridescenceThickness,
              ...hitUV(target, maps.iridescenceThickness),
              1,
            )
          : 1;
        const thicknessNm = range[0] + (range[1] - range[0]) * tSample;
        const film = thinFilmFresnel(
          mesh.iridescenceIOR ?? 1.3,
          thicknessNm,
          ndotv,
        );
        fresnel = plus(scale(fresnel, 1 - iridescence), film, iridescence);
      }

      const clearcoat =
        mesh.clearcoat && mesh.clearcoat > 0
          ? clamp(
              mesh.clearcoat *
                (maps?.clearcoat
                  ? channel(maps.clearcoat, ...hitUV(target, maps.clearcoat), 0)
                  : 1),
            )
          : 0;
      const clearcoatRoughness =
        clearcoat > 0
          ? clamp(
              (mesh.clearcoatRoughness ?? 0.1) *
                (maps?.clearcoatRoughness
                  ? channel(
                      maps.clearcoatRoughness,
                      ...hitUV(target, maps.clearcoatRoughness),
                      1,
                    )
                  : 1),
            )
          : 0;
      const coatFresnel =
        clearcoat > 0 ? clearcoat * (0.04 + 0.96 * (1 - ndotv) ** 5) : 0;
      const coatAtten = 1 - coatFresnel;

      const sheenColor = mesh.sheenColor
        ? maps?.sheenColor
          ? mul(
              mesh.sheenColor,
              colorMap(maps.sheenColor, ...hitUV(target, maps.sheenColor)),
            )
          : mesh.sheenColor
        : undefined;
      const hasSheen =
        sheenColor !== undefined &&
        (sheenColor[0] > 0 || sheenColor[1] > 0 || sheenColor[2] > 0);
      const sheenRoughness = hasSheen
        ? Math.max(
            0.07,
            clamp(
              (mesh.sheenRoughness ?? 0.5) *
                (maps?.sheenRoughness
                  ? channel(
                      maps.sheenRoughness,
                      ...hitUV(target, maps.sheenRoughness),
                      3,
                    )
                  : 1),
            ),
          )
        : 0;
      const sheenGrazing = hasSheen
        ? Math.pow(1 - ndotv, 1 / Math.max(0.25, sheenRoughness))
        : 0;
      const sheenScale = hasSheen
        ? 1 - clamp(Math.max(...sheenColor) * sheenGrazing * 0.5)
        : 1;

      const transmission = transmitted(target) * (1 - metalness);

      const base = scale(
        mul(paint, plus(white, fresnel, -1)),
        (1 - metalness) * (1 - transmission) * coatAtten * sheenScale,
      );
      for (const light of lights) {
        let power = light.intensity;
        if (light.kind === "ambient" || light.kind === "hemisphere") {
          const t = light.kind === "ambient" ? 1 : 0.5 + 0.5 * n[1];
          const color = plus(
            scale(light.color, t),
            light.groundColor ?? [0, 0, 0],
            1 - t,
          );
          const ambientSurface = hasSheen
            ? plus(base, sheenColor, sheenGrazing * coatAtten * 0.5)
            : base;
          radiance = plus(
            radiance,
            mul(gain, mul(color, ambientSurface)),
            power * occlusion,
          );
          continue;
        }
        let to = scale(light.direction, -1),
          range = Infinity;
        if (light.kind !== "directional") {
          const diff = plus(light.position, origin, -1);
          range = Math.sqrt(dot(diff, diff));
          if (range < epsilon || (light.distance && range > light.distance))
            continue;
          to = scale(diff, 1 / range);
          power /= Math.max(0.001, range ** (light.decay ?? 2));
          if (light.kind === "spot") {
            const edge = Math.cos(light.angle ?? Math.PI / 3);
            const fade = Math.max(
              1e-6,
              Math.cos(light.innerAngle ?? light.angle ?? Math.PI / 3) - edge,
            );
            power *= clamp((-dot(to, light.direction) - edge) / fade);
          }
        }
        const cosine = dot(n, to);
        if (cosine <= 0 || power <= 0) continue;
        const shadow = light.shadowIntensity ?? 1;
        if (
          shadows &&
          shadow > 0 &&
          mesh.receiveShadow !== false &&
          hit(origin, to, epsilon, range - epsilon, occludes)
        ) {
          if (shadow === 1) continue;
          power *= 1 - shadow;
        }
        const half = unit(plus(to, direction, -1));
        const ndoth = Math.max(0, dot(n, half));
        const shine = Math.max(1, 2 / Math.max(0.0002, roughness ** 4) - 2);
        const spec = ((shine + 2) * Math.pow(ndoth, shine)) / 8;
        let brdf = plus(base, fresnel, spec * coatAtten);
        if (clearcoat > 0) {
          const coatShine = Math.max(
            1,
            2 / Math.max(0.0002, clearcoatRoughness ** 4) - 2,
          );
          const coatSpec = ((coatShine + 2) * Math.pow(ndoth, coatShine)) / 8;
          brdf = plus(brdf, white, coatFresnel * coatSpec);
        }
        if (hasSheen) {
          const invR = 1 / sheenRoughness;
          const sin2 = Math.max(0, 1 - ndoth * ndoth);
          const charlie =
            ((2 + invR) * Math.pow(sin2, invR * 0.5)) / (2 * Math.PI);
          brdf = plus(
            brdf,
            sheenColor,
            (charlie * 0.5 + sheenGrazing) * coatAtten,
          );
        }
        const lightColor = mul(light.color, brdf);
        radiance = plus(
          radiance,
          mul(gain, lightColor),
          (cosine * power) / Math.PI,
        );
      }
      // Pure metals have no diffuse lobe. Spending samples on it only adds
      // variance to reflections and can make a mirror black at one sample.
      const pCoat = clearcoat > 0 ? Math.min(0.5, coatFresnel) : 0;
      const pSpec =
        metalness === 1
          ? 1 - pCoat
          : Math.min(
              0.95 - pCoat,
              Math.max(0.05, Math.max(...fresnel) * coatAtten),
            );
      const pTrans = transmission > 0 ? (1 - pCoat - pSpec) * transmission : 0;
      const uSample = random();
      if (pCoat > 0 && uSample < pCoat) {
        const reflected = plus(direction, n, -2 * dot(direction, n));
        const mix = clearcoatRoughness ** 2;
        direction = unit(plus(scale(reflected, 1 - mix), diffuse(n), mix));
        gain = scale(gain, coatFresnel / pCoat);
      } else if (uSample < pCoat + pSpec) {
        const reflected = plus(direction, n, -2 * dot(direction, n));
        const mix = roughness ** 2;
        direction = unit(plus(scale(reflected, 1 - mix), diffuse(n), mix));
        gain = scale(mul(gain, fresnel), coatAtten / pSpec);
      } else if (pTrans > 0 && uSample < pCoat + pSpec + pTrans) {
        const eta = ior > 0 ? (frontFace ? 1 / ior : ior) : 1;
        const refracted = refract(direction, n, eta);
        if (refracted) {
          const mix = roughness ** 2;
          const into = scale(n, -1);
          direction =
            mix > 0
              ? unit(plus(scale(refracted, 1 - mix), diffuse(into), mix))
              : refracted;
          origin = plus(surfacePoint, n, -epsilon);
          const thickness =
            (mesh.thickness ?? 0) *
            (maps?.thickness
              ? channel(maps.thickness, ...hitUV(target, maps.thickness), 1)
              : 1);
          const transmitted = volumeAttenuation(
            paint,
            thickness,
            mesh.attenuationColor,
            mesh.attenuationDistance,
          );
          gain = mul(
            gain,
            mul(
              transmitted,
              transmissionWeight(fresnel, transmission, coatAtten, pTrans),
            ),
          );
        } else {
          // Total internal reflection.
          direction = plus(direction, n, -2 * dot(direction, n));
          gain = mul(
            gain,
            transmissionWeight(fresnel, transmission, coatAtten, pTrans),
          );
        }
      } else {
        const pDiff = Math.max(1e-6, 1 - pCoat - pSpec - pTrans);
        direction = diffuse(n);
        const diffuseTint = hasSheen
          ? plus(base, sheenColor, sheenGrazing * coatAtten * 0.35)
          : base;
        gain = scale(mul(gain, diffuseTint), occlusion / pDiff);
      }
      if (Math.max(...gain) < 0.00001) break;
    }
    return radiance;
  }
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let light: Vec = [0, 0, 0];
      backdropWeight = fogWeight = 0;
      backdropSum.fill(0);
      for (let i = 0; i < samples; i++)
        light = plus(
          light,
          path((x + random()) / width, (y + random()) / height),
        );
      const index = (y * width + x) * 4;
      // The viewport composites fog and texture backgrounds in display
      // space. Normalize visible radiance before applying exposure and tone
      // mapping so these overlays retain their color at anti-aliased edges.
      const visible = Math.max(0, samples - backdropWeight - fogWeight);
      const mapped = visible
        ? displayRgb(
            [
              (exposure * light[0]) / visible,
              (exposure * light[1]) / visible,
              (exposure * light[2]) / visible,
            ],
            toneMapping,
          )
        : ([0, 0, 0] as Vec);
      for (let i = 0; i < 3; i++) {
        const overlay =
          backdropSum[i] + fogWeight * (world?.fog?.color[i] ?? 0);
        pixels[index + i] = (visible * mapped[i] + 255 * overlay) / samples;
      }
      pixels[index + 3] = 255;
    }
    if (y % 4 === 0 || y + 1 === height) progress?.(y + 1);
  }
  return pixels;
}
