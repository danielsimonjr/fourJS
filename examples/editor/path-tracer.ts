import { channel, colorMap, detailNormal, hitUV } from "./trace-material.js";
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
function albedo(hit: SurfaceHit) {
  const { colors, positions, texture } = hit.mesh;
  let color = hit.mesh.color;
  if (colors)
    color = mul(
      color,
      vertex(colors, hit, (3 * colors.length) / positions.length),
    );
  if (texture) color = mul(color, colorMap(texture, ...hitUV(hit, texture)));
  return color;
}
function display(value: number, mode: ViewSettings["toneMapping"]) {
  let x = Math.max(0, value);
  if (mode === "reinhard") x /= 1 + x;
  else if (mode === "aces")
    x = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
  else if (mode !== "linear" && mode !== "none") x = 1 - Math.exp(-x);
  return (
    255 *
    clamp(x < 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055)
  );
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
    return hit.mesh.castShadow !== false && covered(hit);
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
      radiance: Vec = [0, 0, 0];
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
      if (!depth && world?.fog) {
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
      }
      const epsilon = Math.max(1e-5, distance * 1e-6);
      let n = mesh.normals ? vertex(mesh.normals, target, 3) : target.normal;
      if (dot(n, n) < 1e-14) n = target.normal;
      n = unit(n);
      if (dot(n, direction) > 0) n = scale(n, -1);
      const { maps } = mesh;
      const paint = albedo(target);
      const emission = maps?.emissive
        ? mul(
            mesh.emission,
            colorMap(maps.emissive, ...hitUV(target, maps.emissive)),
          )
        : mesh.emission;
      radiance = plus(radiance, mul(gain, emission));
      if (maps?.light) {
        const coords = hitUV(target, maps.light);
        radiance = plus(
          radiance,
          mul(
            gain,
            mul(paint, [
              channel(maps.light, ...coords, 0),
              channel(maps.light, ...coords, 1),
              channel(maps.light, ...coords, 2),
            ]),
          ),
          mesh.lightIntensity ?? 1,
        );
      }
      const occlusion = maps?.ao
        ? clamp(
            1 -
              (mesh.aoIntensity ?? 1) *
                (1 - channel(maps.ao, ...hitUV(target, maps.ao), 0)),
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
          ? channel(maps.metalness, ...hitUV(target, maps.metalness), 2)
          : 1);
      const roughness =
        mesh.roughness *
        (maps?.roughness
          ? channel(maps.roughness, ...hitUV(target, maps.roughness), 1)
          : 1);
      const ior = mesh.ior ?? 1.5;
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
      const fresnel = plus(
        f0,
        plus(white, f0, -1),
        (1 - clamp(-dot(n, direction))) ** 5,
      );
      const base = scale(mul(paint, plus(white, fresnel, -1)), 1 - metalness);
      for (const light of lights) {
        let power = light.intensity;
        if (light.kind === "ambient" || light.kind === "hemisphere") {
          const t = light.kind === "ambient" ? 1 : 0.5 + 0.5 * n[1];
          const color = plus(
            scale(light.color, t),
            light.groundColor ?? [0, 0, 0],
            1 - t,
          );
          radiance = plus(
            radiance,
            mul(gain, mul(color, base)),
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
        const shine = Math.max(1, 2 / Math.max(0.0002, roughness ** 4) - 2);
        const spec =
          ((shine + 2) * Math.pow(Math.max(0, dot(n, half)), shine)) / 8;
        const lightColor = mul(light.color, plus(base, fresnel, spec));
        radiance = plus(
          radiance,
          mul(gain, lightColor),
          (cosine * power) / Math.PI,
        );
      }
      // Pure metals have no diffuse lobe. Spending samples on it only adds
      // variance to reflections and can make a mirror black at one sample.
      const probability =
        metalness === 1
          ? 1
          : Math.min(0.95, Math.max(0.05, Math.max(...fresnel)));
      if (random() < probability) {
        const reflected = plus(direction, n, -2 * dot(direction, n));
        const mix = roughness ** 2;
        direction = unit(plus(scale(reflected, 1 - mix), diffuse(n), mix));
        gain = scale(mul(gain, fresnel), 1 / probability);
      } else {
        direction = diffuse(n);
        gain = scale(mul(gain, base), occlusion / (1 - probability));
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
      for (let i = 0; i < 3; i++) {
        const color = visible
          ? display((exposure * light[i]) / visible, toneMapping)
          : 0;
        const overlay =
          backdropSum[i] + fogWeight * (world?.fog?.color[i] ?? 0);
        pixels[index + i] = (visible * color + 255 * overlay) / samples;
      }
      pixels[index + 3] = 255;
    }
    if (y % 4 === 0 || y + 1 === height) progress?.(y + 1);
  }
  return pixels;
}
