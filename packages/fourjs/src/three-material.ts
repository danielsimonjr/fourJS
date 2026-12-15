import {
  blendFactors,
  blendEquations,
  threeAdditive,
  threeReplacement,
  threeSubtractive,
  threeMultiply,
} from "./three-blending.js";
import { jsonLoader, type AssetLoader } from "@fourjs/assets";
import { Matrix3, Matrix4 } from "@fourjs/math";
import { threePhysicalSheen } from "./three-physical-material.js";
import { rememberNodeMaterialSource } from "./three-node-export.js";
import { ThreeToonNodeMaterial } from "./three-toon-node-material.js";
import { ThreeShadowNodeMaterial } from "./three-shadow-node-material.js";
import { parseThreeEuler } from "./three-euler.js";
import { readThreeColor as color } from "./three-color.js";
import {
  createClassicLightingMaterial,
  type ClassicLightingOptions,
  createMatcapMaterial,
  createNormalMaterial,
  createDepthMaterial,
  createDistanceMaterial,
  type DistanceMaterialOptions,
  type NodeMaterial,
  PointMaterial,
  StandardMaterial,
  ToonMaterial,
  ShadowMaterial,
  UnlitMaterial,
  StencilState,
  customBlending,
  type MaterialOptions,
  type MaterialTexture,
  type StandardMaterialOptions,
  type StandardTextureSlot,
  type TextureUvTransform,
  type StencilOp,
} from "@fourjs/materials";

import {
  buildThreeNodeMaterial,
  buildThreeClassicNodeMaterial,
  buildThreeMatcapNodeMaterial,
  indexThreeShaderNodes,
  parseThreeSurfaceConstants,
  buildThreeNormalNodeMaterial,
} from "./three-shader-node.js";
import { ThreeSpriteMaterial } from "./three-sprite-material.js";

type Document = Readonly<Record<string, unknown>>;
/** Texture storage, orientation, sampler state and color space belong to the caller's resolved native resource. */
export interface ThreeMaterialImportOptions {
  /** Point-light shadow reference for MeshDistanceMaterial, which Three stores outside its material JSON. */
  distanceReference?: Pick<
    DistanceMaterialOptions,
    "referencePosition" | "nearDistance" | "farDistance"
  >;
  resolveTexture?(
    uuid: string,
    definition?: Document,
  ): MaterialTexture | null | undefined;
  /** Root Object JSON shader-node records shared by node materials. */
  nodeDefinitions?: readonly unknown[] | ReadonlyMap<string, Document>;
  /** Root Object JSON texture records when they are separate from the material. */
  textureDefinitions?: readonly unknown[];
  /** Scene image records referenced by imported material texture definitions. */
  imageDefinitions?: ReadonlyMap<string, Document>;
}
/** Native material plus the identifiers used by a Three Object JSON hierarchy. */
export interface ThreeMaterialAsset {
  uuid?: string;
  name: string;
  userData: Document;
  /** Node material uniform UUIDs mapped to native update names. */
  nodeUniforms?: ReadonlyMap<string, string>;
  /** Authored lineDistance pattern (dash, gap, scale) for a dashed line draw. */
  lineDash?: readonly [number, number, number];
  material:
    | StandardMaterial
    | ShadowMaterial
    | UnlitMaterial
    | ThreeSpriteMaterial
    | NodeMaterial;
}
function record(value: unknown, field: string): Document {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new RangeError("Expected an object for " + field);
  return value as Document;
}
function fail(field: string): never {
  throw new RangeError("Unsupported or invalid Three material field: " + field);
}
function number(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) fail(field);
  return value;
}
function pair(value: unknown, field: string): [number, number] {
  if (!Array.isArray(value) || value.length !== 2) fail(field);
  return [number(value[0], field), number(value[1], field)];
}
const sides = ["front", "back", "double"] as const;
const depths = [
  "never",
  "always",
  "less",
  "lequal",
  "equal",
  "gequal",
  "greater",
  "notequal",
] as const;
const stencilFuncs = [
  "never",
  "less",
  "equal",
  "lequal",
  "greater",
  "notequal",
  "gequal",
  "always",
] as const;
const stencilOps: Readonly<Record<number, StencilOp>> = {
  0: "zero",
  7680: "keep",
  7681: "replace",
  7682: "increment",
  7683: "decrement",
  5386: "invert",
  34055: "increment-wrap",
  34056: "decrement-wrap",
};
const defaults: Document = {
  dithering: false,
  clipIntersection: false,
  clipShadows: false,
  wireframe: false,
  wireframeLinewidth: 1,
  wireframeLinecap: "round",
  wireframeLinejoin: "round",
  fog: true,
  toneMapped: true,
  blendSrc: 204,
  blendDst: 205,
  blendEquation: 100,
  blendSrcAlpha: null,
  blendDstAlpha: null,
  blendEquationAlpha: null,
  blendColor: 0,
  blendAlpha: 0,
};

/** Preserves Three's centered scale-after-rotation UV transform. */
function uv(definition: Document | undefined): TextureUvTransform | undefined {
  if (!definition) return undefined;
  const { channel = 0, mapping = 300, rotation = 0 } = definition;
  if (mapping !== 300 || (channel !== 0 && channel !== 1))
    fail("texture mapping/channel");
  const [sx, sy] = pair(definition.repeat ?? [1, 1], "repeat");
  const [tx, ty] = pair(definition.offset ?? [0, 0], "offset");
  const [cx, cy] = pair(definition.center ?? [0, 0], "center");
  const angle = number(rotation, "rotation");
  if (sx === 1 && sy === 1 && !tx && !ty && !angle)
    return channel ? { texCoord: channel } : undefined;
  return {
    texCoord: channel,
    matrix: new Matrix3().setUvTransform(tx, ty, sx, sy, angle, cx, cy),
  };
}

// These producers share a native path with their plain material when all
// surface inputs can be reduced to constants. Never discard an authored graph.
const metallicFields = ["metalness", "roughness"];
const constantSurfaces = /* @__PURE__ */ new Map<
  string,
  { type: string; fields: string[] }
>([
  [
    "MeshStandardNodeMaterial",
    { type: "MeshStandardMaterial", fields: metallicFields },
  ],
  [
    "MeshPhysicalNodeMaterial",
    {
      type: "MeshPhysicalMaterial",
      fields: [
        ...metallicFields,
        "clearcoat",
        "clearcoatRoughness",
        "diffuseRoughness",
        "specularIntensity",
        "ior",
        "iridescence",
        "iridescenceIOR",
        "transmission",
        "thickness",
        "attenuationDistance",
        "dispersion",
        "retroreflectivity",
        "sheenRoughness",
      ],
    },
  ],
  ["PointsNodeMaterial", { type: "PointsMaterial", fields: ["size"] }],
  ["SpriteNodeMaterial", { type: "SpriteMaterial", fields: ["rotation"] }],
  ["LineBasicNodeMaterial", { type: "LineBasicMaterial", fields: [] }],
  [
    "LineDashedNodeMaterial",
    {
      type: "LineDashedMaterial",
      fields: ["dashSize", "gapSize", "dashScale"],
    },
  ],
]);

/** Reads supported Three material JSON, including constant node surface overrides. */
export function parseThreeMaterial(
  input: unknown,
  options: ThreeMaterialImportOptions = {},
): ThreeMaterialAsset {
  const doc = record(input, "material");
  const fields = new Set(Object.keys(doc));
  function get(field: string, fallback?: unknown): unknown {
    fields.delete(field);
    return Object.hasOwn(doc, field) ? doc[field] : fallback;
  }
  function num(field: string, fallback: number): number {
    return number(get(field, fallback), field);
  }
  function bool(field: string, fallback: boolean): boolean {
    const v = get(field, fallback);
    return typeof v === "boolean" ? v : fail(field);
  }
  const producer = get("type"),
    surface =
      typeof producer === "string" ? constantSurfaces.get(producer) : undefined,
    type = surface?.type ?? producer,
    sprite = type === "SpriteMaterial",
    point = type === "PointsMaterial",
    line = type === "LineBasicMaterial" || type === "LineDashedMaterial",
    nodeBasic = type === "MeshBasicNodeMaterial",
    basic =
      nodeBasic || type === "MeshBasicMaterial" || point || line || sprite,
    classicNode =
      type === "MeshLambertNodeMaterial" || type === "MeshPhongNodeMaterial",
    classic =
      classicNode ||
      type === "MeshLambertMaterial" ||
      type === "MeshPhongMaterial",
    nodeShadow = type === "ShadowNodeMaterial",
    shadowOnly = nodeShadow || type === "ShadowMaterial",
    depth = type === "MeshDepthMaterial",
    distance = type === "MeshDistanceMaterial",
    nodeToon = type === "MeshToonNodeMaterial",
    toon = nodeToon || type === "MeshToonMaterial",
    normalNode = type === "MeshNormalNodeMaterial",
    normal = normalNode || type === "MeshNormalMaterial",
    nodeMatcap = type === "MeshMatcapNodeMaterial",
    matcap = nodeMatcap || type === "MeshMatcapMaterial",
    physical = type === "MeshPhysicalMaterial";
  if (
    !basic &&
    !classic &&
    !physical &&
    !toon &&
    !normal &&
    !matcap &&
    !shadowOnly &&
    !depth &&
    !distance &&
    type !== "MeshStandardMaterial"
  )
    fail("type " + String(type));
  const customSurface = surface ? nodeInputs() : undefined;
  const overrides =
    customSurface &&
    parseThreeSurfaceConstants(
      customSurface.inputs,
      customSurface.nodes,
      !basic,
      surface?.fields,
    );
  function parameter(field: string, fallback: number) {
    const authored = num(field, fallback);
    return (
      overrides?.scalars.get(field === "scale" ? "dashScale" : field) ??
      authored
    );
  }
  function parameterMap(field: string) {
    const uuid = get(field);
    return overrides?.scalars.has(field.slice(0, -3)) ? undefined : uuid;
  }
  if (producer === "PointsNodeMaterial" && num("rotation", 0) !== 0)
    fail("rotation");
  const id = get("uuid"),
    name = get("name", ""),
    userData = record(get("userData", {}), "userData");
  if ((id !== undefined && typeof id !== "string") || typeof name !== "string")
    fail("uuid/name");
  get("metadata");
  get("images");
  const definitions = new Map<string, Document>(),
    embedded = get("textures", []);
  if (!Array.isArray(embedded)) fail("textures");
  for (const source of [
    ...(options.textureDefinitions ?? []),
    ...(embedded as unknown[]),
  ]) {
    const definition = record(source, "texture definition");
    if (typeof definition.uuid !== "string") fail("texture uuid");
    definitions.set(definition.uuid, definition);
  }
  const state: MaterialOptions = {
    opacity: num("opacity", 1),
    transparent: bool(
      "transparent",
      sprite || shadowOnly || producer === "PointsNodeMaterial",
    ),
    depthTest: bool("depthTest", true),
    depthWrite: bool("depthWrite", true),
    colorWrite: bool("colorWrite", true),
    forceSinglePass: bool("forceSinglePass", false),
    visible: bool("visible", true),
    allowOverride: bool("allowOverride", true),
    alphaToCoverage: bool("alphaToCoverage", false),
    side: sides[num("side", 0)] ?? fail("side"),
    depthFunc: depths[num("depthFunc", 3)] ?? fail("depthFunc"),
  };
  if (overrides?.opacity !== undefined) {
    state.opacity = overrides.opacity;
    get("alphaMap");
  }
  const shadow = get("shadowSide", null);
  state.shadowSide =
    shadow === null
      ? null
      : (sides[number(shadow, "shadowSide")] ?? fail("shadowSide"));
  const blend = num("blending", 1);
  const premultiplied = bool("premultipliedAlpha", false);
  const destinationBlend = blend === 3 || blend === 4;
  if (
    premultiplied !== destinationBlend ||
    (premultiplied && !nodeBasic && type !== "MeshBasicMaterial")
  )
    fail("premultipliedAlpha");
  const basicGraph = nodeBasic || premultiplied;
  if (destinationBlend) {
    state.blendMode = blend === 3 ? threeSubtractive : threeMultiply;
  } else if (blend === 2) {
    state.blendMode = threeAdditive;
  } else if (blend === 5) {
    // An omitted or null alpha field inherits the corresponding RGB field.
    const component = <T extends string>(
      field: string,
      fallback: number | null,
      table: readonly T[],
      base: number,
    ) => {
      const v = get(field, fallback);
      if (v === null && fallback === null) return undefined;
      return table[number(v, field) - base] ?? fail(field);
    };
    const equation = (field: string, fallback: number | null) =>
      component(field, fallback, blendEquations, 100);
    const factor = (field: string, fallback: number | null) =>
      component(field, fallback, blendFactors, 200);
    const dst = factor("blendDst", 205);
    const dstAlpha = factor("blendDstAlpha", null);
    if (dst === "src-alpha-saturated") fail("blendDst");
    if (dstAlpha === "src-alpha-saturated") fail("blendDstAlpha");
    state.blendMode = customBlending({
      equation: equation("blendEquation", 100),
      src: factor("blendSrc", 204),
      dst,
      equationAlpha: equation("blendEquationAlpha", null),
      srcAlpha: factor("blendSrcAlpha", null),
      dstAlpha,
      constant: [
        ...color(get("blendColor", 0), "blendColor"),
        num("blendAlpha", 0),
      ],
    });
  } else if (blend === 1) state.blendMode = "source-over";
  else if (blend === 0) {
    // Transparent sorting and sprite draws can enable blending independently.
    // Replace both RGB and alpha while retaining the original draw order.
    if (state.transparent || sprite) state.blendMode = threeReplacement;
  } else fail("blending");
  const polygon = bool("polygonOffset", false),
    factor = num("polygonOffsetFactor", 0),
    units = num("polygonOffsetUnits", 0);
  if (polygon) state.polygonOffset = { factor, units };
  const stencil = bool("stencilWrite", false);
  const stencilOptions = {
    ref: num("stencilRef", 0),
    readMask: num("stencilFuncMask", 255),
    writeMask: num("stencilWriteMask", 255),
    func: stencilFuncs[num("stencilFunc", 519) - 512] ?? fail("stencilFunc"),
    failOp: stencilOps[num("stencilFail", 7680)] ?? fail("stencilFail"),
    depthFailOp: stencilOps[num("stencilZFail", 7680)] ?? fail("stencilZFail"),
    passOp: stencilOps[num("stencilZPass", 7680)] ?? fail("stencilZPass"),
  };
  if (stencil) state.stencil = new StencilState(stencilOptions);
  for (const [field, neutral] of Object.entries(defaults))
    if (fields.has(field) && get(field, neutral) !== neutral) fail(field);
  if (!physical && num("retroreflectivity", 0) !== 0) fail("retroreflectivity");
  const env = get("envMapRotation", [0, 0, 0, "XYZ"]);
  if (
    !classic &&
    !basicGraph &&
    (!Array.isArray(env) ||
      env.length !== 4 ||
      env.slice(0, 3).some((n) => n !== 0))
  )
    fail("envMapRotation");
  const refractionRatio = num("refractionRatio", 0.98),
    envIntensity = num("envMapIntensity", 1);
  if (!classic && !basicGraph && refractionRatio !== 0.98)
    fail("refractionRatio");
  if (!classic && envIntensity !== 1) fail("envMapIntensity");
  const authoredColor = [
    ...color(get("color", shadowOnly ? 0 : 0xffffff), "color"),
    1,
  ] as const;
  const baseColor = overrides?.color ?? authoredColor;
  const alpha = num("alphaTest", 0),
    vertexColors = bool("vertexColors", false),
    alphaHash = bool("alphaHash", false);
  const flatShading = bool("flatShading", false);
  if (flatShading && basic) fail("flatShading");
  if (shadowOnly) {
    const custom = nodeShadow ? nodeInputs() : undefined;
    if (fields.size || flatShading || vertexColors || alpha || alphaHash)
      fail("shadow material " + [...fields].join(", "));
    return {
      uuid: id,
      name,
      userData,
      material: custom
        ? new ThreeShadowNodeMaterial({
            ...state,
            color: baseColor,
            ...parseThreeSurfaceConstants(custom.inputs, custom.nodes),
          })
        : new ShadowMaterial({ ...state, color: baseColor }),
    };
  }
  const config: StandardMaterialOptions = {
    flatShading,
    ...state,
    baseColor,
    vertexColors,
    alphaCutoff: alpha || null,
    alphaHash,
    unlit: basic,
  };
  const transforms: Partial<
    Record<
      | StandardTextureSlot
      | "lightMap"
      | "bumpMap"
      | "alphaMap"
      | "displacementMap",
      TextureUvTransform
    >
  > = {};
  const cache = new Map<string, MaterialTexture>();
  function bind(
    slot:
      | StandardTextureSlot
      | "roughnessMap"
      | "lightMap"
      | "bumpMap"
      | "alphaMap"
      | "displacementMap",
    value: unknown,
  ) {
    if (value == null) return;
    if (typeof value !== "string") fail(slot);
    const def = definitions.get(value);
    const texture = cache.get(value) ?? options.resolveTexture?.(value, def);
    if (!texture)
      throw new RangeError("Unresolved Three material texture UUID: " + value);
    if (texture.disposed || (texture.dimension ?? "2d") !== "2d")
      fail(slot + " texture");
    cache.set(value, texture);
    if (slot !== "bumpMap" && slot !== "alphaMap" && slot !== "displacementMap")
      config[slot] = texture;
    const transform = uv(def);
    if (slot !== "lightMap" || classic) {
      if (transform)
        transforms[slot === "roughnessMap" ? "metalRoughnessMap" : slot] =
          transform;
    } else {
      config.lightMapChannel = transform?.texCoord ?? 0;
      if (transform?.matrix) fail("lightMap transform");
    }
    return texture;
  }
  function lookupImage(field: "gradientMap" | "matcap") {
    const id = get(field);
    if (id == null) return;
    if (typeof id !== "string") fail(field);
    const image =
      cache.get(id) ?? options.resolveTexture?.(id, definitions.get(id));
    if (!image || image.disposed || (image.dimension ?? "2d") !== "2d")
      fail(field + " texture");
    cache.set(id, image);
    return image;
  }
  const toonInputs = nodeToon ? nodeInputs() : undefined;
  const toonNodes =
    toonInputs &&
    ("get" in toonInputs.nodes
      ? toonInputs.nodes
      : indexThreeShaderNodes(toonInputs.nodes));
  const dynamicToon =
    toonInputs &&
    toonNodes &&
    Object.entries(toonInputs.inputs).some(
      ([slot, key]) =>
        slot === "normalNode" ||
        slot === "positionNode" ||
        toonNodes.get(String(key))?.type !== "ConstNode",
    );
  const toonConstants =
    toonInputs && !dynamicToon
      ? parseThreeSurfaceConstants(toonInputs.inputs, toonInputs.nodes, true)
      : undefined;
  const mapId = get("map");
  if (toonConstants?.color) config.baseColor = toonConstants.color;
  else if (!basicGraph && !overrides?.color && !toonInputs?.inputs.colorNode)
    bind("map", mapId);
  if (nodeToon && !state.transparent && !state.alphaToCoverage && blend === 1)
    config.alphaCutoff ??= 0;
  if (toonConstants?.opacity !== undefined) {
    config.opacity = toonConstants.opacity;
    get("alphaMap");
  }
  if (toonInputs?.inputs.positionNode) {
    get("displacementMap");
    get("displacementScale");
    get("displacementBias");
  }
  const displacement =
    depth || distance || matcap || normal
      ? {
          displacementMap: bind("displacementMap", get("displacementMap")),
          displacementScale: num("displacementScale", 1),
          displacementBias: num("displacementBias", 0),
          displacementMapTransform: transforms.displacementMap,
        }
      : {};
  function readSurfaceMaps() {
    const normalId = get("normalMap"),
      bumpId = get("bumpMap");
    const normalMap = toonInputs?.inputs.normalNode
        ? undefined
        : bind("normalMap", normalId),
      bumpMap = toonInputs?.inputs.normalNode
        ? undefined
        : bind("bumpMap", bumpId);
    const normalMapType = num("normalMapType", 0),
      normalScale = pair(get("normalScale", [1, 1]), "normalScale"),
      bumpScale = num("bumpScale", 1);
    if (normalMapType !== 0 && normalMapType !== 1) fail("normalMapType");
    return {
      normalMap,
      bumpMap,
      normalScale,
      normalSpace:
        normalMapType === 1 ? ("object" as const) : ("tangent" as const),
      bumpScale,
    };
  }
  if (depth) {
    const packing =
      (["basic", "rgba", "rgb", "rg"] as const)[
        num("depthPacking", 3200) - 3200
      ] ?? fail("depthPacking");
    const alphaMap = bind("alphaMap", get("alphaMap"));
    if (fields.size || flatShading || vertexColors)
      fail("depth material " + [...fields].join(", "));
    return {
      uuid: id,
      name,
      userData,
      material: createDepthMaterial({
        ...state,
        ...displacement,
        packing,
        map: config.map ?? undefined,
        alphaMap,
        mapTransform: transforms.map,
        alphaMapTransform: transforms.alphaMap,
        alphaCutoff: alpha,
        alphaHash,
      }),
    };
  }
  function nodeInputs() {
    const inputs = record(get("inputNodes", {}), "inputNodes");
    const embeddedNodes = get("nodes");
    if (embeddedNodes !== undefined && !Array.isArray(embeddedNodes))
      fail("nodes");
    const nodes = embeddedNodes ?? options.nodeDefinitions ?? [];
    return { inputs, nodes };
  }
  function nodeTexture(uuid: string) {
    const definition = definitions.get(uuid),
      texture = cache.get(uuid) ?? options.resolveTexture?.(uuid, definition);
    if (!texture) return undefined;
    cache.set(uuid, texture);
    return { texture, transform: uv(definition) };
  }
  if (normal) {
    const custom = normalNode ? nodeInputs() : undefined;
    const surfaceMaps = readSurfaceMaps();
    if (fields.size || config.map || alpha || alphaHash || vertexColors)
      fail("normal material " + [...fields].join(", "));
    const settings = {
      ...state,
      ...surfaceMaps,
      normalMapTransform: transforms.normalMap,
      bumpMapTransform: transforms.bumpMap,
      flatShading,
      ...displacement,
    };
    return {
      uuid: id,
      name,
      userData,
      ...(custom
        ? buildThreeNormalNodeMaterial(
            custom.inputs,
            custom.nodes,
            settings,
            nodeTexture,
          )
        : { material: createNormalMaterial(settings) }),
    };
  }
  if (distance) {
    const alphaMap = bind("alphaMap", get("alphaMap"));
    if (flatShading || vertexColors || fields.size)
      fail("distance material " + [...fields].join(", "));
    return {
      uuid: id,
      name,
      userData,
      material: createDistanceMaterial({
        ...state,
        ...options.distanceReference,
        map: config.map ?? undefined,
        alphaMap,
        ...displacement,
        mapTransform: transforms.map,
        alphaMapTransform: transforms.alphaMap,
        alphaCutoff: alpha,
        alphaHash,
      }),
    };
  }
  function retainSource(
    material: NodeMaterial | ToonMaterial,
    source: Document,
    nodes: ReadonlyMap<string, Document>,
    uniforms: ReadonlyMap<string, string>,
  ) {
    const images =
      options.imageDefinitions ??
      new Map(
        (Array.isArray(doc.images) ? doc.images : []).map((value) => {
          const image = record(value, "image");
          return [String(image.uuid), image];
        }),
      );
    rememberNodeMaterialSource(
      material,
      source,
      nodes,
      uniforms,
      definitions,
      images,
    );
  }
  if (matcap) {
    const custom = nodeMatcap ? nodeInputs() : undefined;
    const surfaceMaps = readSurfaceMaps();
    const capture = lookupImage("matcap");
    const alphaMap = bind("alphaMap", get("alphaMap"));
    if (fields.size) fail([...fields].join(", "));
    const matcapOptions = {
      ...state,
      matcap: capture,
      ...surfaceMaps,
      normalMapTransform: transforms.normalMap,
      bumpMapTransform: transforms.bumpMap,
      flatShading,
      ...displacement,
      alphaMap,
      alphaCutoff: alpha,
      alphaHash,
      alphaMapTransform: transforms.alphaMap,
      map: config.map ?? undefined,
      mapTransform: transforms.map,
      vertexColors,
      color: baseColor,
    };
    if (!custom)
      return {
        uuid: id,
        name,
        userData,
        material: createMatcapMaterial(matcapOptions),
      };
    const nodes =
      "get" in custom.nodes
        ? custom.nodes
        : indexThreeShaderNodes(custom.nodes);
    const built = buildThreeMatcapNodeMaterial(
      custom.inputs,
      nodes,
      matcapOptions,
      nodeTexture,
    );
    retainSource(built.material, doc, nodes, built.nodeUniforms);
    return { uuid: id, name, userData, ...built };
  }
  function readEnvironment() {
    const reflectivity = num("reflectivity", 1),
      envId = get("envMap");
    const combine =
      (["multiply", "mix", "add"] as const)[num("combine", 0)] ??
      fail("combine");
    const orientation = parseThreeEuler(env);
    const environmentRotation = new Matrix3()
      .setFromMatrix4(new Matrix4().makeRotationFromEuler(orientation))
      .transpose();
    let environmentMap: MaterialTexture | undefined;
    let environmentMode: "reflection" | "refraction" = "reflection";
    if (envId != null) {
      if (typeof envId !== "string") fail("envMap");
      const def = definitions.get(envId),
        resolved = cache.get(envId) ?? options.resolveTexture?.(envId, def);
      if (!resolved || resolved.disposed) fail("unresolved envMap");
      const cube = resolved.dimension === "cube";
      const mapping = def?.mapping ?? (cube ? 301 : 303);
      if (
        cube
          ? mapping !== 301 && mapping !== 302
          : (resolved.dimension ?? "2d") !== "2d" ||
            (mapping !== 303 && mapping !== 304)
      )
        fail("envMap mapping");
      environmentMap = resolved;
      environmentMode =
        mapping === 302 || mapping === 304 ? "refraction" : "reflection";
      cache.set(envId, resolved);
    }
    return {
      environmentMap,
      environmentMode,
      environmentCombine: combine,
      environmentRotation,
      reflectivity,
      refractionRatio,
    };
  }
  if (classic || dynamicToon) {
    const custom = toonInputs ?? (classicNode ? nodeInputs() : undefined);
    const environment = readEnvironment();
    const { environmentMap } = environment;
    const alphaId = get("alphaMap");
    const alphaMap = toonInputs?.inputs.opacityNode
      ? undefined
      : bind("alphaMap", alphaId);
    const emissive = color(
      get("emissive", 0),
      "emissive",
      num("emissiveIntensity", 1),
    );
    const emissionId = get("emissiveMap");
    if (!toonInputs?.inputs.emissiveNode) bind("emissiveMap", emissionId);
    const phong =
      type === "MeshPhongMaterial" || type === "MeshPhongNodeMaterial";
    const specular = phong
      ? color(get("specular", 0x111111), "specular")
      : undefined;
    const shininess = phong ? num("shininess", 30) : undefined;
    const mask = get("specularMap");
    if (phong || environmentMap) bind("specularIntensityMap", mask);
    const surfaceMaps = readSurfaceMaps();
    bind("lightMap", get("lightMap"));
    bind("occlusionMap", get("aoMap"));
    const lightMapIntensity = num("lightMapIntensity", 1),
      aoMapIntensity = num("aoMapIntensity", 1);
    const gradientMap = dynamicToon ? lookupImage("gradientMap") : undefined;
    if (fields.size) fail([...fields].join(", "));
    const settings: ClassicLightingOptions = {
      ...state,
      model: dynamicToon ? "toon" : phong ? "phong" : "lambert",
      gradientMap,
      flatShading,
      color: [baseColor[0], baseColor[1], baseColor[2]],
      specular,
      shininess,
      emissive,
      vertexColors,
      map: config.map ?? undefined,
      textureCoordinates: {
        map: transforms.map,
        emissiveMap: transforms.emissiveMap,
        specularMap: transforms.specularIntensityMap,
        normalMap: transforms.normalMap,
        bumpMap: transforms.bumpMap,
        alphaMap: transforms.alphaMap,
        aoMap: transforms.occlusionMap,
        lightMap: transforms.lightMap,
      },
      ...environment,
      alphaMap,
      alphaCutoff: alpha,
      alphaHash,
      ...surfaceMaps,
      lightMap: config.lightMap ?? undefined,
      aoMap: config.occlusionMap ?? undefined,
      lightMapIntensity,
      aoMapIntensity,
      specularMap: config.specularIntensityMap ?? undefined,
      emissiveMap: config.emissiveMap ?? undefined,
    };
    if (custom) {
      const built = buildThreeClassicNodeMaterial(
        custom.inputs,
        custom.nodes,
        settings,
        nodeTexture,
      );
      if (dynamicToon && toonNodes)
        retainSource(built.material, doc, toonNodes, built.nodeUniforms);
      return { uuid: id, name, userData, ...built };
    }
    return {
      uuid: id,
      name,
      userData,
      material: createClassicLightingMaterial(settings),
    };
  }
  if (basic) {
    if (!basicGraph && num("reflectivity", 1) !== 1) fail("reflectivity");
  } else {
    config.roughness = parameter("roughness", 1);
    config.metalness = parameter("metalness", 0);
    config.emissive = color(
      get("emissive", 0),
      "emissive",
      num("emissiveIntensity", 1),
    );
    const rough = parameterMap("roughnessMap"),
      metal = parameterMap("metalnessMap");
    if (rough != null && rough === metal) bind("metalRoughnessMap", rough);
    else {
      bind("roughnessMap", rough);
      bind("metalnessMap", metal);
    }
    bind("normalMap", get("normalMap"));
    const emissiveMap = get("emissiveMap");
    if (overrides?.emissive) config.emissive = overrides.emissive;
    else if (toonConstants?.emissive) config.emissive = toonConstants.emissive;
    else bind("emissiveMap", emissiveMap);
    bind("occlusionMap", get("aoMap"));
    bind("lightMap", get("lightMap"));
    config.lightMapIntensity = num("lightMapIntensity", 1);
    config.occlusionStrength = num("aoMapIntensity", 1);
    if (num("normalMapType", 0) !== 0) fail("normalMapType");
    const normal = pair(get("normalScale", [1, 1]), "normalScale");
    config.normalScale = normal[0];
    config.normalMapFlipY = normal[0] !== normal[1] && normal[0] === -normal[1];
    config.normalScaleY = config.normalMapFlipY ? -normal[1] : normal[1];
  }
  const sheen = physical ? num("sheen", 0) : 0;
  const sheenColor = physical ? num("sheenColor", 0) : 0;
  if (physical) {
    for (const key of [
      "clearcoat",
      "clearcoatRoughness",
      "dispersion",
      "transmission",
      "thickness",
      "iridescence",
      "anisotropy",
      "anisotropyRotation",
      "retroreflectivity",
      "diffuseRoughness",
    ] as const)
      config[key] = parameter(key, 0);
    config.iridescenceIOR = parameter("iridescenceIOR", 1.3);
    config.iridescenceThicknessRange = [
      num("iridescenceThicknessMinimum", 100),
      num("iridescenceThicknessMaximum", 400),
    ];
    const reflectivity = num("reflectivity", 0.5);
    config.ior =
      overrides?.scalars.get("ior") ??
      (1 + 0.4 * reflectivity) / (1 - 0.4 * reflectivity);
    config.specularIntensity = parameter("specularIntensity", 1);
    config.specularColor = color(
      get("specularColor", 0xffffff),
      "specularColor",
    );
    config.sheenColor = color(sheenColor, "sheenColor", sheen);
    config.sheenRoughness = parameter("sheenRoughness", 1);
    config.attenuationColor = color(
      get("attenuationColor", 0xffffff),
      "attenuationColor",
    );
    const distance = get("attenuationDistance", Infinity);
    config.attenuationDistance =
      overrides?.scalars.get("attenuationDistance") ??
      (distance === null || distance === Infinity
        ? Infinity
        : number(distance, "attenuationDistance"));
    for (const key of [
      "clearcoatMap",
      "clearcoatRoughnessMap",
      "clearcoatNormalMap",
      "specularColorMap",
      "specularIntensityMap",
      "transmissionMap",
      "thicknessMap",
      "iridescenceMap",
      "iridescenceThicknessMap",
      "anisotropyMap",
      "sheenColorMap",
      "sheenRoughnessMap",
      "diffuseRoughnessMap",
    ] as const)
      bind(key, parameterMap(key));
    const normal = pair(
      get("clearcoatNormalScale", [1, 1]),
      "clearcoatNormalScale",
    );
    config.clearcoatNormalScale = normal[0];
    config.clearcoatNormalMapFlipY =
      normal[0] !== normal[1] && normal[0] === -normal[1];
    config.clearcoatNormalScaleY = config.clearcoatNormalMapFlipY
      ? -normal[1]
      : normal[1];
  }
  const pointOptions = point
    ? {
        size: parameter("size", 1),
        sizeAttenuation: bool("sizeAttenuation", true),
      }
    : undefined;
  if (line) {
    // Native WebGL2 and WebGPU render one-pixel hardware lines.
    num("linewidth", 1);
    get("linecap");
    get("linejoin");
  }
  const lineDash =
    type === "LineDashedMaterial"
      ? ([
          parameter("dashSize", 3),
          parameter("gapSize", 1),
          parameter("scale", 1),
        ] as const)
      : undefined;
  if (
    lineDash &&
    (lineDash[0] < 0 || lineDash[1] < 0 || !(lineDash[0] + lineDash[1] > 0))
  )
    fail("dashSize/gapSize");
  const spriteOptions = sprite
    ? {
        rotation: parameter("rotation", 0),
        sizeAttenuation: bool("sizeAttenuation", true),
      }
    : undefined;
  if (sprite && (vertexColors || transforms.map?.texCoord))
    fail("Sprite vertexColors or secondary UV channel");
  if (basicGraph) {
    const { inputs, nodes } = nodeBasic
      ? nodeInputs()
      : { inputs: {}, nodes: [] };
    const maps = {
      map: mapId,
      alphaMap: get("alphaMap"),
      lightMap: get("lightMap"),
      lightMapIntensity: num("lightMapIntensity", 1),
      aoMap: get("aoMap"),
      aoMapIntensity: num("aoMapIntensity", 1),
      specularMap: get("specularMap"),
      ...readEnvironment(),
    };
    if (premultiplied && state.alphaToCoverage && alpha)
      fail("premultiplied alpha with smooth coverage");
    if (fields.size) fail([...fields].join(", "));
    const indexed = "get" in nodes ? nodes : indexThreeShaderNodes(nodes);
    const opaque = blend === 1 && !state.transparent && !state.alphaToCoverage;
    const ignoreOpacity = opaque && !alpha && !alphaHash;
    const built = buildThreeNodeMaterial(
      inputs,
      indexed,
      baseColor,
      state,
      nodeTexture,
      maps,
      premultiplied,
      { opaque, vertexColors, alpha, alphaHash, nodeBasic },
    );
    // Retain only the bindings the imported graph uses. Inactive inputs may
    // refer to external textures or nodes outside the supported grammar.
    const source: Record<string, unknown> = { ...doc };
    if (inputs.colorNode !== undefined) delete source.map;
    if (inputs.opacityNode !== undefined || ignoreOpacity)
      delete source.alphaMap;
    if (ignoreOpacity) {
      const active = { ...inputs };
      delete active.opacityNode;
      source.inputNodes = active;
    }
    retainSource(built.material, source, indexed, built.nodeUniforms);
    return { uuid: id, name, userData, ...built };
  }
  const gradientMap = toon ? lookupImage("gradientMap") : undefined;
  if (fields.size) fail([...fields].join(", "));
  config.textureTransforms = transforms;
  const material = spriteOptions
    ? new ThreeSpriteMaterial(
        {
          ...state,
          alphaCutoff: alpha || null,
          alphaHash,
          texture: config.map ?? undefined,
          tint: baseColor,
        },
        spriteOptions.rotation,
        spriteOptions.sizeAttenuation,
        transforms.map?.matrix,
      )
    : pointOptions
      ? new PointMaterial({ ...config, ...pointOptions })
      : basic && !alpha && !alphaHash && !Object.keys(transforms).length
        ? new UnlitMaterial({
            ...state,
            color: baseColor,
            vertexColors,
            map: config.map,
          })
        : toon
          ? new (nodeToon ? ThreeToonNodeMaterial : ToonMaterial)({
              ...config,
              gradientMap,
            })
          : new StandardMaterial(config);
  if (physical && material instanceof StandardMaterial)
    threePhysicalSheen.set(material, { strength: sheen, color: sheenColor });
  if (material instanceof ThreeToonNodeMaterial && toonNodes) {
    const baked: Record<string, unknown> = { ...doc, inputNodes: {} };
    if (toonConstants?.color) delete baked.map;
    if (toonConstants?.emissive) delete baked.emissiveMap;
    if (toonConstants && toonConstants.opacity !== undefined)
      delete baked.alphaMap;
    retainSource(material, baked, toonNodes, new Map());
  }
  return { uuid: id, name, userData, material, ...(lineDash && { lineDash }) };
}

/** AssetManager loader for standalone Three material JSON responses. */
export function createThreeMaterialLoader(
  options: ThreeMaterialImportOptions = {},
): AssetLoader<ThreeMaterialAsset> {
  return {
    name: "three-material",
    async load(response, url, context) {
      return parseThreeMaterial(
        await jsonLoader.load(response, url, context),
        options,
      );
    },
  };
}
