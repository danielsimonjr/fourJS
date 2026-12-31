import { BufferGeometry } from "fourJS/geometry";
import {
  NodeMaterialBuilder,
  UnlitMaterial,
  type ShaderGraph,
} from "fourJS/materials";
import { Mesh, Texture, shaderToneMapRgb } from "fourJS/render";
import type { MapSlot } from "./material-options.js";
import type { Item, Vec, ViewSettings } from "./types.js";

/** RGB clear color shared by the camera and the fading grid. */
export const background: Vec = [0.91, 0.915, 0.945];

/** Subdivide ground lines so the grid fades smoothly into the horizon. */
export function workspaceGrid(clear: Vec = background, overImage = false) {
  const positions: number[] = [],
    colors: number[] = [];
  for (const alongX of [true, false]) {
    for (let i = -32; i <= 32; i++) {
      const rgb =
        i !== 0
          ? [0.706, 0.71, 0.771]
          : alongX
            ? [1, 0.27, 0.39]
            : [0.23, 0.34, 0.99];
      for (let step = -16; step < 16; step++) {
        for (const t of [step, step + 1]) {
          const offset = i * 0.5;
          const fraction = Math.max(
            0,
            Math.min(1, (Math.hypot(t, offset) - 3) / 11),
          );
          positions.push(alongX ? t : offset, 0, alongX ? offset : t);
          colors.push(
            ...(overImage
              ? rgb
              : rgb.map(
                  (channel, n) => channel + (clear[n] - channel) * fraction,
                )),
            overImage ? (1 - fraction) * (i === 0 ? 0.8 : 0.5) : 1,
          );
        }
      }
    }
  }
  const geometry = new BufferGeometry({
    mode: "lines",
    positions: new Float32Array(positions),
    colors: new Float32Array(colors),
  });
  return new Mesh(
    geometry,
    new UnlitMaterial({
      vertexColors: true,
      transparent: overImage,
      depthWrite: !overImage,
    }),
  );
}

/** Build a shared Gaussian texture for soft contact shadows outside the exported scene. */
export function shadowTexture() {
  const size = 96;
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const x = ((i % size) + 0.5) / size - 0.5,
      y = (Math.floor(i / size) + 0.5) / size - 0.5;
    data.set([255, 255, 255, 255 * Math.exp(-22 * (x * x + y * y))], 4 * i);
  }
  return new Texture({ width: size, height: size, data });
}

interface Features {
  mode: NonNullable<Item["material"]> | "solid";
  flat: boolean;
  slots: (MapSlot | "albedo" | "world")[];
  uvChannels?: Record<string, 0 | 1>;
  alphaTest: number;
  colors: boolean;
  fog: ViewSettings["fog"];
  tone: ViewSettings["toneMapping"];
  extra: number;
  shadows: boolean;
}

// Reuse programs across assemblies. Numeric property edits only touch uniforms.
const programs = new Map<string, ShaderGraph>();
/** Build the native material graph for an editor shading mode. */
export function studioLighting(features: Features) {
  const key = JSON.stringify(features);
  const cached = programs.get(key);
  if (cached) return cached;
  const b = new NodeMaterialBuilder();
  const model = b.modelMatrix();
  const has = (slot: MapSlot | "albedo" | "world") =>
    features.slots.includes(slot);
  const uv = b.attribute("uv");
  const scalar = (name: string) => b.uniform(name, "float");
  const mappedUV = (slot: MapSlot | "albedo") => {
    const channel = features.uvChannels?.[slot];
    if (channel === undefined) return uv;
    const source = channel === 1 ? b.attribute("uv1") : uv;
    return b
      .uniform("uvMatrix_" + slot, "mat3")
      .multiply(b.vec3(source, 1))
      .swizzle("xy");
  };
  const sample = (slot: MapSlot | "albedo", coords = mappedUV(slot)) =>
    b.sampler(slot, coords);
  const channel = (slot: MapSlot | "albedo", k = "x") =>
    has(slot) ? sample(slot).swizzle(k) : b.constant(1);
  let vertex = b.attribute("position");
  if (has("displacement")) {
    const height = sample("displacement")
      .level(0)
      .swizzle("x")
      .multiply(scalar("displacementScale"))
      .add(scalar("displacementBias"));
    b.output.positionOffset = b
      .attribute("normal")
      .normalize()
      .multiply(height);
    vertex = vertex.add(b.output.positionOffset);
  }
  const world = b.interpolate(model.multiply(b.vec4(vertex, 1)).swizzle("xyz"));
  let n = features.flat
    ? world.dFdx().cross(world.dFdy()).normalize()
    : b
        .interpolate(
          model
            .inverse()
            .transpose()
            .multiply(b.vec4(b.attribute("normal"), 0))
            .swizzle("xyz"),
        )
        .normalize()
        .multiply(b.faceDirection());
  if (has("normal") || has("bump") || has("clearcoatNormal")) {
    const frame = (slot: "normal" | "clearcoatNormal" | "bump") => {
      const coords = mappedUV(slot);
      const tangent = world
        .dFdx()
        .multiply(coords.dFdy().swizzle("y"))
        .subtract(world.dFdy().multiply(coords.dFdx().swizzle("y")))
        .normalize();
      return { coords, tangent, bitangent: n.cross(tangent).normalize() };
    };
    function mapped(slot: "normal" | "clearcoatNormal") {
      const { coords, tangent, bitangent } = frame(slot);
      const normal = sample(slot, coords)
        .swizzle("xyz")
        .multiply(2)
        .subtract(1);
      const slope = tangent
        .multiply(normal.swizzle("x").multiply(scalar("normalScale")))
        .add(
          bitangent.multiply(
            normal
              .swizzle("y")
              .multiply(
                scalar(slot === "normal" ? "normalScaleY" : "normalScale"),
              ),
          ),
        );
      return n.multiply(normal.swizzle("z")).add(slope).normalize();
    }
    if (has("normal")) n = mapped("normal");
    if (has("bump")) {
      const { coords, tangent, bitangent } = frame("bump");
      const h = sample("bump", coords).swizzle("x");
      n = n
        .subtract(
          tangent
            .multiply(h.dFdx())
            .add(bitangent.multiply(h.dFdy()))
            .multiply(scalar("bumpScale")),
        )
        .normalize();
    }
    if (has("clearcoatNormal"))
      n = n.mix(mapped("clearcoatNormal"), scalar("clearcoat")).normalize();
  }
  const eye = b.light("cameraPosition").subtract(world);
  const view = eye.normalize();
  let texel = b.uniform("tint", "vec4");
  if (has("albedo")) texel = texel.multiply(sample("albedo"));
  if (features.colors) texel = texel.multiply(b.attribute("color"));
  const color = texel.swizzle("xyz");
  let alpha = texel.swizzle("w").multiply(channel("alpha", "y"));
  if (features.alphaTest > 0) b.alphaDiscard = { cutoff: features.alphaTest };
  const metal = scalar("metal").multiply(channel("metalness", "z"));
  const rough = scalar("rough").multiply(channel("roughness", "y"));
  const gloss = rough.negate().add(1);
  const light = b.light("directionalDirection").negate();
  const sky = b
    .uniform("ground", "vec3")
    .mix(b.uniform("sky", "vec3"), n.swizzle("y").multiply(0.5).add(0.5));
  let diffuse = b.light("ambient").add(sky);
  let glare = b.vec3(0, 0, 0);
  const mode = features.mode;
  // Build common expressions once per surface. At the maximum light count
  // this leaves room in the graph for eight independently mapped textures.
  const shininess =
    mode === "phong"
      ? scalar("shininess").max(0.01)
      : gloss.multiply(82).add(14);
  const glossStrength = gloss.multiply(0.54).add(0.075);
  function direct(l: typeof n, radiance: typeof n) {
    const key = n.dot(l).max(0);
    diffuse = diffuse.add(radiance.multiply(key));
    const shine = n
      .dot(l.add(view).normalize())
      .max(0)
      .pow(shininess)
      .multiply(glossStrength);
    glare = glare.add(radiance.multiply(shine));
  }
  const sun = b.light("directionalColor");
  const visibility = features.shadows
    ? b.directionalShadow(world, n)
    : b.constant(1);
  direct(light, sun.multiply(visibility));
  // Native light slots contain the point and spot lights followed by secondary suns.
  for (let i = 0; i < features.extra; i++) {
    const index = b.constant(i);
    if (i >= 8) {
      const light = b.light("punctualColor", index);
      direct(
        b.light("punctualDirection", index).negate(),
        features.shadows
          ? light.multiply(b.lightShadow(i + 1, world, n))
          : light,
      );
      continue;
    }
    const params = b.light("punctualParams", index);
    const delta = b.light("punctualPosition", index).subtract(world);
    const distance = delta.length().max(0.001);
    const directional = params.swizzle("w").compare("==", 2);
    const axis = b.light("punctualDirection", index).negate();
    const l = delta.divide(distance).mix(axis, directional);
    const range = params.swizzle("x");
    const cutoff = b
      .constant(1)
      .subtract(distance.divide(range.max(0.001)).pow(4))
      .clamp();
    const window = range.compare("==", 0).choose(1, cutoff.multiply(cutoff));
    const decay = distance.pow(b.light("punctualDecay", index)).max(0.01);
    const strength = directional.choose(1, window.divide(decay));
    const emitted = b
      .light("punctualColor", index)
      .multiply(strength)
      .multiply(b.lightProfile(index, world));
    direct(
      l,
      features.shadows
        ? emitted.multiply(b.lightShadow(i + 1, world, n))
        : emitted,
    );
  }
  const facing = n.dot(view).clamp();
  const rim = facing.negate().add(1);
  const edge = rim.pow(3).multiply(gloss.multiply(0.31).add(0.09));
  const specular = b
    .uniform("specularColor", "vec3")
    .multiply(scalar("specularIntensity"))
    .multiply(channel("specular"));
  if (
    has("world") &&
    mode !== "basic" &&
    mode !== "normal" &&
    mode !== "solid" &&
    mode !== "shadow"
  ) {
    const params = b.uniform("panorama", "vec4");
    const cos = params.swizzle("x"),
      sin = params.swizzle("y"),
      intensity = params.swizzle("z"),
      mips = params.swizzle("w");
    function radiance(direction: typeof n, level: typeof n) {
      const x = direction.swizzle("x"),
        z = direction.swizzle("z");
      const rotated = b.vec3(
        x.multiply(cos).subtract(z.multiply(sin)),
        direction.swizzle("y"),
        x.multiply(sin).add(z.multiply(cos)),
      );
      return b
        .sampler("world", rotated, "cube")
        .level(level)
        .swizzle("xyz")
        .multiply(intensity);
    }
    diffuse = diffuse.add(radiance(n, mips.subtract(1).max(0)));
    if (!has("environment"))
      glare = glare.add(
        radiance(view.negate().reflect(n), rough.multiply(mips))
          .multiply(gloss.multiply(gloss))
          .multiply(metal.multiply(0.75).add(0.07)),
      );
  }
  const reflection = b
    .vec3(1, 0.98, 1)
    .mix(color, metal)
    .multiply(glare.multiply(1 / 0.72).add(edge))
    .multiply(specular);
  const ao = world.swizzle("y").multiply(0.83).add(0.51).clamp(0.45, 1);
  let shaded = diffuse
    .multiply(color)
    .multiply(metal.multiply(-0.4).add(1))
    .add(reflection)
    .multiply(ao);
  if (mode === "normal") shaded = n.multiply(0.5).add(0.5);
  if (mode === "solid")
    shaded = b
      .vec3(0.77, 0.77, 0.81)
      .multiply(n.dot(view).max(0).multiply(0.6).add(0.45));
  if (mode === "basic") shaded = color;
  if (mode === "lambert") shaded = diffuse.multiply(color);
  if (mode === "phong")
    shaded = diffuse.multiply(color).add(glare.multiply(specular));
  if (mode === "matcap") {
    const coords = b.matcapUv(vertex, n, b.light("cameraPosition"), true);
    const captured = has("matcap")
      ? sample("matcap", coords).swizzle("xyz")
      : b
          .vec3(1, 1, 1)
          .multiply(coords.swizzle("y").multiply(0.95).add(0.18))
          .add(edge);
    shaded = color.multiply(captured);
  }
  if (mode === "toon") {
    const strength = diffuse.dot([0.2126, 0.7152, 0.0722]).clamp();
    const bands = has("gradient")
      ? sample("gradient", b.vec2(strength, 0.5)).swizzle("xyz")
      : strength.multiply(4).floor().multiply(0.25).add(0.15);
    shaded = color.multiply(bands);
  }
  if (mode === "depth" || mode === "distance") {
    const depth = mode === "depth" ? eye.length() : world.length();
    shaded = b
      .vec3(1, 1, 1)
      .divide(depth.multiply(mode === "depth" ? 0.1 : 0.5).add(0.1))
      .clamp();
  }
  if (mode === "shadow") {
    shaded = color;
    alpha = alpha.multiply(visibility.negate().add(1));
  }
  if (mode === "physical") {
    const coat = scalar("clearcoat").multiply(channel("clearcoat"));
    const coatGloss = scalar("clearcoatRoughness")
      .multiply(channel("clearcoatRoughness", "y"))
      .negate()
      .add(1);
    const film = scalar("iridescence").multiply(channel("iridescence"));
    const phase = facing
      .multiply(scalar("iridescenceIOR"))
      .multiply(scalar("iridescenceThickness"))
      .multiply(channel("iridescenceThickness", "y"))
      .multiply(0.025);
    const interference = b
      .vec3(phase, phase.add(2.094), phase.add(4.188))
      .cos()
      .multiply(0.5)
      .add(0.5);
    const sheen = scalar("sheen").multiply(b.uniform("sheenColor", "vec3"));
    const fuzz = rim.pow(
      scalar("sheenRoughness")
        .multiply(channel("sheenRoughness", "w"))
        .multiply(-3)
        .add(4),
    );
    const thickness = scalar("thickness").multiply(channel("thickness", "y"));
    const transmission = scalar("transmission").multiply(
      channel("transmission"),
    );
    const absorb = thickness
      .divide(scalar("attenuationDistance"))
      .clamp()
      .multiply(transmission);
    const glass = scalar("ior").subtract(1).multiply(edge);
    const soft = has("sheenColor")
      ? sheen.multiply(sample("sheenColor").swizzle("xyz"))
      : sheen;
    shaded = shaded
      .add(glare.add(edge).multiply(coat).multiply(coatGloss))
      .add(soft.multiply(fuzz))
      .add(glass)
      .mix(interference, film.multiply(0.6))
      .mix(b.uniform("attenuationColor", "vec3"), absorb);
    alpha = alpha.multiply(
      transmission.multiply(facing).multiply(-0.88).add(1),
    );
  }
  if (has("environment")) {
    const ray = view.negate().reflect(n);
    const longitude = ray
      .swizzle("z")
      .atan2(ray.swizzle("x"))
      .multiply(1 / (2 * Math.PI))
      .add(0.5);
    const latitude = ray
      .swizzle("y")
      .atan2(ray.swizzle("xz").length())
      .multiply(1 / Math.PI)
      .add(0.5);
    const env = sample("environment", b.vec2(longitude, latitude)).swizzle(
      "xyz",
    );
    shaded = shaded.mix(env, scalar("reflectivity"));
  }
  if (has("ao"))
    shaded = shaded.multiply(
      b.constant(1).mix(channel("ao"), scalar("aoIntensity")),
    );
  if (has("light"))
    shaded = shaded.add(
      sample("light")
        .swizzle("xyz")
        .multiply(scalar("lightIntensity"))
        .multiply(color),
    );
  if (mode !== "normal" && mode !== "solid") {
    shaded = shaded.multiply(b.uniform("exposure", "float"));
    if (features.tone === "none" && mode !== "basic") {
      const high = shaded.subtract(0.85).max(0);
      shaded = shaded.min(0.85).add(high.divide(high.multiply(4.6).add(1)));
    }
    if (features.tone !== "none")
      shaded = shaderToneMapRgb(
        b,
        shaded,
        features.tone === "aces" ? "aces-filmic" : features.tone,
      );
    const glow = b.uniform("glow", "vec3");
    shaded = shaded.add(
      has("emissive") ? glow.multiply(sample("emissive").swizzle("xyz")) : glow,
    );
  }
  if (features.fog !== "none") {
    const params = b.uniform("fog", "vec3");
    const dist = eye.length();
    const opacity =
      features.fog === "linear"
        ? dist.subtract(params.swizzle("x")).divide(params.swizzle("y")).clamp()
        : b
            .constant(1)
            .subtract(
              b
                .constant(Math.E)
                .pow(dist.multiply(params.swizzle("z")).pow(2).negate()),
            );
    shaded = shaded.mix(b.uniform("fogColor", "vec3"), opacity);
  }
  b.output.color = b.vec4(shaded, alpha);
  const graph = b.graph();
  if (programs.size > 64) programs.clear();
  programs.set(key, graph);
  return graph;
}
