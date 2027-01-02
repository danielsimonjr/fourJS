import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { writeModelArchive } from "@fourjs/assets";
import { ShaderGraphBuilder } from "@fourjs/materials";
import {
  ClampToEdgeWrapping,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  MirroredRepeatWrapping,
  RepeatWrapping,
} from "../src/compat/three.js";
import { float, greaterThan, vec2, vec3, vec4 } from "../src/compat/tsl.js";
import {
  createArchiveResolver,
  isZipBuffer,
  readMtlxArchive,
} from "../src/compat/addons/loaders/materialx/MaterialXArchive.js";
import { MaterialXDocument } from "../src/compat/addons/loaders/materialx/MaterialXDocument.js";
import {
  mxHextileComputeBlendWeights,
  mxHextileCoord,
} from "../src/compat/addons/loaders/materialx/MaterialXHextile.js";
import { createStrictInterfaceValidator } from "../src/compat/addons/loaders/materialx/MaterialXInterfaceValidation.js";
import {
  MaterialXLog,
  MaterialXLogCodes,
} from "../src/compat/addons/loaders/materialx/MaterialXLog.js";
import {
  getNodeDefNames,
  resolveNodeDef,
} from "../src/compat/addons/loaders/materialx/MaterialXNodeDefs.js";
import MaterialXNodeInterfaceRegistry from "../src/compat/addons/loaders/materialx/MaterialXNodeInterfaceRegistry.js";
import { MtlXLibrary } from "../src/compat/addons/loaders/materialx/MaterialXNodeLibrary.js";
import {
  MaterialXSurfaceMappings,
  applyDisplacement,
  applyGltfPbrSurface,
  applyOpenPbrSurface,
  applyStandardSurface,
  applySurfaceUnlit,
  getSupportedSurfaceCategories,
  getSurfaceMapper,
  mappedGltfPbrInputs,
  mappedOpenPbrInputs,
  mappedStandardSurfaceInputs,
  surfaceMapperRegistry,
} from "../src/compat/addons/loaders/materialx/MaterialXSurfaceMappings.js";
import {
  TEXTURE_ADDRESS_MODE_WRAPPING,
  getComponentCountForType,
  isBooleanNode,
  normalizeSpaceName,
  resolveTextureAddressMode,
  toBooleanNode,
  toVec3Channels,
} from "../src/compat/addons/loaders/materialx/MaterialXUtils.js";
import {
  compileNodeFromRegistry,
  createMaterialXCompileRegistry,
} from "../src/compat/addons/loaders/materialx/compile/MaterialXCompileRegistry.js";
import {
  parseMaterialXNodeTree,
  parseMaterialXText,
} from "../src/compat/addons/loaders/materialx/parse/MaterialXParser.js";

function buildType(node) {
  const builder = new ShaderGraphBuilder();
  return builder.typeOf(node.build(builder));
}

const swatchZip = readFileSync(
  new URL(
    "../../assets/tests/fixtures/materialx-archive/swatch.mtlx.zip",
    import.meta.url,
  ),
);

const sampleMtlx = `<?xml version="1.0"?>
<materialx version="1.38" colorspace="lin_rec709">
  <nodedef name="ND_custom_gain_float" node="custom_gain">
    <input name="in" type="float" value="1.0" />
    <output name="out" type="float" />
  </nodedef>
  <nodegraph name="NG_paint">
    <input name="tint" type="color3" value="0.2, 0.4, 0.8" />
    <constant name="c_scale" type="float">
      <input name="value" type="float" value="0.5" />
    </constant>
    <multiply name="mul_tint" type="color3">
      <input name="in1" type="color3" interfacename="tint" />
      <input name="in2" type="float" nodename="c_scale" />
    </multiply>
    <output name="out_color" type="color3" nodename="mul_tint" />
  </nodegraph>
  <standard_surface name="SR_paint" type="surfaceshader">
    <input name="base" type="float" value="1.0" />
    <input name="base_color" type="color3" nodegraph="NG_paint" output="out_color" />
    <input name="metalness" type="float" value="0.25" />
    <input name="specular_roughness" type="float" value="0.35" />
    <input name="coat" type="float" value="0.8" />
    <input name="coat_roughness" type="float" value="0.1" />
  </standard_surface>
  <displacement name="DP_paint" type="displacementshader">
    <input name="displacement" type="float" value="0.2" />
    <input name="scale" type="float" value="1.5" />
  </displacement>
  <surfacematerial name="M_paint" type="material">
    <input name="surfaceshader" type="surfaceshader" nodename="SR_paint" />
    <input name="displacementshader" type="displacementshader" nodename="DP_paint" />
  </surfacematerial>
  <surface_unlit name="SR_unlit" type="surfaceshader">
    <input name="emission" type="float" value="1.0" />
    <input name="emission_color" type="color3" value="0.9, 0.3, 0.1" />
    <input name="opacity" type="float" value="0.7" />
  </surface_unlit>
  <surfacematerial name="M_unlit" type="material">
    <input name="surfaceshader" type="surfaceshader" nodename="SR_unlit" />
  </surfacematerial>
</materialx>`;

describe("three/addons/loaders/materialx/* compatibility modules", () => {
  it("reads an archive with an explicit decoder when the global is unavailable", async () => {
    const decode = (bytes) => Buffer.from(bytes).toString("utf8");
    const zip = writeModelArchive([
      { name: "swatch.mtlx", data: new TextEncoder().encode("<materialx />") },
    ]);
    vi.stubGlobal("TextDecoder", undefined);
    try {
      const archive = await readMtlxArchive(zip, { decode });
      expect(archive.documentPath).toBe("swatch.mtlx");
      expect(archive.text).toBe("<materialx />");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("reads real .mtlx.zip archives via native @fourjs/assets", async () => {
    expect(isZipBuffer(swatchZip)).toBe(true);
    expect(
      isZipBuffer(
        swatchZip.buffer.slice(
          swatchZip.byteOffset,
          swatchZip.byteOffset + swatchZip.byteLength,
        ),
      ),
    ).toBe(true);
    expect(isZipBuffer(new Uint8Array([0x50, 0x4b, 0x05, 0x06]))).toBe(true);
    expect(isZipBuffer(new Uint8Array([0x50, 0x4b, 0x07, 0x08]))).toBe(true);
    expect(isZipBuffer(new Uint8Array([0x3c, 0x6d, 0x74, 0x6c]))).toBe(false);
    expect(isZipBuffer(new Uint8Array([0x50]))).toBe(false);

    const archive = await readMtlxArchive(swatchZip);
    expect(archive.documentPath).toBe("author/swatch.mtlx");
    expect(archive.text).toContain("<materialx");

    const archiveFromArrayBuffer = await readMtlxArchive(
      swatchZip.buffer.slice(
        swatchZip.byteOffset,
        swatchZip.byteOffset + swatchZip.byteLength,
      ),
    );
    expect(archiveFromArrayBuffer.documentPath).toBe("author/swatch.mtlx");

    const resolver = createArchiveResolver(archive);
    const localImg = resolver("textures/two colors.png");
    expect(localImg?.url).toBe("author/textures/two colors.png");
    const pngBytes = await localImg?.readBytes?.();
    expect(pngBytes?.byteLength).toBeGreaterThan(16);
    expect(resolver("https://example.test/external.png")).toBeUndefined();
    expect(resolver("missing.png")).toBeUndefined();
  });

  it("records warnings and errors in MaterialXLog", () => {
    const log = new MaterialXLog();
    expect(MaterialXLogCodes.UNKNOWN_NODE).toBeTypeOf("string");
    expect(log.warnings).toEqual([]);
    expect(log.errors).toEqual([]);
    log.add("warning", MaterialXLogCodes.UNKNOWN_NODE, "Unknown node foo", {
      node: "foo",
    });
    log.add("error", MaterialXLogCodes.PARSE_ERROR, "Invalid XML");
    log.add("info", MaterialXLogCodes.COMPILE_FALLBACK, "Using fallback");
    expect(log.warnings).toHaveLength(1);
    expect(log.errors).toHaveLength(1);
    expect(log.warnings[0].code).toBe(MaterialXLogCodes.UNKNOWN_NODE);
    expect(log.errors[0].message).toBe("Invalid XML");
  });

  it("converts MaterialX address modes, types, spaces, booleans, and vec3 channels", () => {
    expect(TEXTURE_ADDRESS_MODE_WRAPPING.periodic).toBe(RepeatWrapping);
    expect(TEXTURE_ADDRESS_MODE_WRAPPING.clamp).toBe(ClampToEdgeWrapping);
    expect(TEXTURE_ADDRESS_MODE_WRAPPING.mirror).toBe(MirroredRepeatWrapping);
    expect(resolveTextureAddressMode("CLAMP")).toBe(ClampToEdgeWrapping);
    expect(resolveTextureAddressMode("mirror")).toBe(MirroredRepeatWrapping);
    expect(resolveTextureAddressMode("constant")).toBe(ClampToEdgeWrapping);
    expect(resolveTextureAddressMode("unknown")).toBe(RepeatWrapping);
    expect(resolveTextureAddressMode(undefined)).toBe(RepeatWrapping);

    expect(getComponentCountForType("float")).toBe(1);
    expect(getComponentCountForType("integer")).toBe(1);
    expect(getComponentCountForType("boolean")).toBe(1);
    expect(getComponentCountForType("vector2")).toBe(2);
    expect(getComponentCountForType("color3")).toBe(3);
    expect(getComponentCountForType("vector3")).toBe(3);
    expect(getComponentCountForType("color4")).toBe(4);
    expect(getComponentCountForType("vector4")).toBe(4);
    expect(getComponentCountForType("matrix33")).toBe(9);
    expect(getComponentCountForType("matrix44")).toBe(16);
    expect(getComponentCountForType("string")).toBe(0);
    expect(getComponentCountForType(undefined)).toBe(0);

    expect(normalizeSpaceName("model")).toBe("object");
    expect(normalizeSpaceName("WORLD")).toBe("world");
    expect(normalizeSpaceName("tangent")).toBe("tangent");
    expect(normalizeSpaceName("view")).toBe("view");
    expect(normalizeSpaceName("other")).toBe("object");
    expect(normalizeSpaceName("")).toBe("object");

    const bNode = toBooleanNode(true);
    expect(isBooleanNode(true)).toBe(true);
    expect(isBooleanNode(bNode)).toBe(true);
    expect(isBooleanNode(toBooleanNode(greaterThan(float(2), float(1))))).toBe(
      true,
    );
    expect(isBooleanNode(float(1))).toBe(false);
    expect(isBooleanNode(123)).toBe(false);
    expect(toBooleanNode(bNode)).toBe(bNode);
    expect(buildType(toBooleanNode(false))).toBe("float");
    expect(buildType(toBooleanNode(1))).toBe("float");
    expect(buildType(toBooleanNode(0))).toBe("float");
    expect(buildType(toBooleanNode(float(0.5)))).toBe("float");

    expect(buildType(toVec3Channels(0.5))).toBe("vec3");
    expect(buildType(toVec3Channels(true))).toBe("vec3");
    expect(buildType(toVec3Channels(false))).toBe("vec3");
    expect(buildType(toVec3Channels([1]))).toBe("vec3");
    expect(buildType(toVec3Channels([0.5, 0.25]))).toBe("vec3");
    expect(buildType(toVec3Channels([1, 2, 3]))).toBe("vec3");
    expect(buildType(toVec3Channels(vec3(1, 2, 3)))).toBe("vec3");
  });

  it("computes hexagonal tiling coordinates and contrast-sharpened blend weights", () => {
    const hex = mxHextileCoord(vec2(0.35, 0.65), 2, 0.25, vec2(0.1, -0.1));
    expect(buildType(hex.w1)).toBe("float");
    expect(buildType(hex.w2)).toBe("float");
    expect(buildType(hex.w3)).toBe("float");
    expect(buildType(hex.uv1)).toBe("vec2");
    expect(buildType(hex.uv2)).toBe("vec2");
    expect(buildType(hex.uv3)).toBe("vec2");

    const hexScalar = mxHextileCoord(0.5);
    expect(buildType(hexScalar.vertex1)).toBe("vec2");

    const sharp = mxHextileComputeBlendWeights(
      vec3(hex.w1, hex.w2, hex.w3),
      0.5,
    );
    expect(buildType(sharp)).toBe("vec3");

    const numericSharp = mxHextileComputeBlendWeights([0.6, 0.3, 0.1], 0.5);
    expect(buildType(numericSharp)).toBe("vec3");
  });

  it("resolves nodedefs, interface registry, and strict interface validation", () => {
    const allDefs = getNodeDefNames();
    expect(allDefs.length).toBeGreaterThan(30);
    expect(getNodeDefNames("standard_surface")).toContain(
      "ND_standard_surface_surfaceshader",
    );
    expect(getNodeDefNames("missing_cat")).toEqual([]);
    const addDef = resolveNodeDef("add", "color3");
    expect(addDef?.name).toBe("ND_add_color3");
    expect(resolveNodeDef("add")?.category).toBe("add");
    expect(resolveNodeDef("add", "unusual_type")?.category).toBe("add");
    expect(resolveNodeDef("ND_multiply_float")?.category).toBe("multiply");
    expect(resolveNodeDef("nonexistent_op")).toBeUndefined();

    const extra = new Map([
      [
        "ND_custom_float",
        {
          name: "ND_custom_float",
          category: "custom",
          type: "float",
          inputs: [{ name: "in", type: "float" }],
          outputs: [{ name: "out", type: "float" }],
        },
      ],
    ]);
    expect(resolveNodeDef("ND_custom_float", undefined, extra)?.name).toBe(
      "ND_custom_float",
    );
    expect(resolveNodeDef("custom", "float", extra)?.name).toBe(
      "ND_custom_float",
    );

    expect(MaterialXNodeInterfaceRegistry.standard_surface).toBeDefined();
    expect(MaterialXNodeInterfaceRegistry.open_pbr_surface).toBeDefined();
    expect(MaterialXNodeInterfaceRegistry.gltf_pbr).toBeDefined();

    const log = new MaterialXLog();
    const validator = createStrictInterfaceValidator(
      MaterialXNodeInterfaceRegistry,
      log,
    );
    expect(
      validator.validateNode({
        category: "add",
        name: "n1",
        type: "float",
        inputs: [
          { name: "in1", type: "float" },
          { name: "in2", type: "float" },
        ],
      }),
    ).toBe(true);
    expect(
      validator.validateNode({
        category: "add",
        name: "n2",
        type: "float",
        nodedef: "ND_add_float",
        inputs: [{ name: "bad_port", type: "float" }],
      }),
    ).toBe(false);
    expect(
      validator.validateNode({ category: "unknown_xyz", inputs: [] }),
    ).toBe(false);
    expect(log.warnings.length).toBeGreaterThanOrEqual(2);
    expect(validator.validatePort("multiply", "in1", "float")).toBe(true);
    expect(validator.validatePort("multiply", "missing_port", "float")).toBe(
      false,
    );
    expect(validator.validatePort("unknown_cat", "in1", "float")).toBe(false);
  });

  it("parses MaterialX XML and compiles all MtlXLibrary operators via MaterialXCompileRegistry", () => {
    const root = parseMaterialXText(sampleMtlx);
    expect(root.tagName).toBe("materialx");
    expect(root.getAttribute("version")).toBe("1.38");
    expect(root.hasAttribute("version")).toBe(true);
    expect(root.hasAttribute("missing")).toBe(false);
    expect(root.getAttribute("missing")).toBeNull();
    expect(root.getElementsByTagName("standard_surface")).toHaveLength(1);

    const tree = parseMaterialXNodeTree(root);
    expect(tree.version).toBe("1.38");
    expect(tree.colorspace).toBe("lin_rec709");
    expect(tree.nodegraphs).toHaveLength(1);
    expect(tree.materials).toHaveLength(2);
    expect(tree.shaders).toHaveLength(3);
    expect(tree.nodedefs).toHaveLength(1);

    const treeFromString = parseMaterialXNodeTree(sampleMtlx);
    expect(treeFromString.version).toBe("1.38");

    expect(() => parseMaterialXText("<notmtlx/>")).toThrow(/MaterialX/i);

    const registry = createMaterialXCompileRegistry({
      custom_double: (inputs) => inputs.in.mul(2),
    });

    const f1 = float(0.25);
    const f2 = float(0.75);
    const v2 = vec2(0.3, 0.7);
    const v3 = vec3(0.2, 0.5, 0.8);
    const v4 = vec4(0.1, 0.2, 0.3, 1.0);

    for (const op of [
      "constant",
      "add",
      "subtract",
      "multiply",
      "divide",
      "modulo",
      "absval",
      "floor",
      "ceil",
      "sqrt",
      "ln",
      "exp",
      "sin",
      "cos",
      "tan",
      "asin",
      "acos",
      "atan2",
      "power",
      "safepower",
      "min",
      "max",
      "clamp",
      "mix",
      "smoothstep",
      "invert",
      "contrast",
      "ifgreater",
      "ifgreatereq",
      "ifequal",
      "texcoord",
      "place2d",
      "ramplr",
      "ramptb",
      "ramp4",
      "splitlr",
      "splittb",
      "hextile",
      "time",
      "frame",
    ]) {
      expect(
        buildType(
          MtlXLibrary[op]({
            in: f1,
            in1: f1,
            in2: f2,
            inx: f2,
            iny: f1,
            bg: f1,
            fg: f2,
            mix: f1,
            value: f1,
            value1: f1,
            value2: f2,
          }),
        ),
      ).toBeTypeOf("string");
    }

    expect(buildType(MtlXLibrary.normalize({ in: v3 }))).toBe("vec3");
    expect(buildType(MtlXLibrary.magnitude({ in: v3 }))).toBe("float");
    expect(buildType(MtlXLibrary.dotproduct({ in1: v3, in2: v3 }))).toBe(
      "float",
    );
    expect(buildType(MtlXLibrary.crossproduct({ in1: v3, in2: v3 }))).toBe(
      "vec3",
    );
    expect(buildType(MtlXLibrary.distance({ in1: v3, in2: v3 }))).toBe("float");
    expect(buildType(MtlXLibrary.reflect({ in1: v3, in2: v3 }))).toBe("vec3");
    expect(
      buildType(MtlXLibrary.refract({ in1: v3, in2: v3, ior: float(1.5) })),
    ).toBe("vec3");
    expect(buildType(MtlXLibrary.rotate2d({ in: v2, amount: float(45) }))).toBe(
      "vec2",
    );
    expect(buildType(MtlXLibrary.rotate3d({ in: v3, amount: float(45) }))).toBe(
      "vec3",
    );
    expect(buildType(MtlXLibrary.rgbtohsv({ in: v3 }))).toBe("vec3");
    expect(buildType(MtlXLibrary.hsvtorgb({ in: v3 }))).toBe("vec3");
    expect(buildType(MtlXLibrary.combine2({ in1: f1, in2: f2 }))).toBe("vec2");
    expect(buildType(MtlXLibrary.combine3({ in1: f1, in2: f2, in3: f1 }))).toBe(
      "vec3",
    );
    expect(
      buildType(MtlXLibrary.combine4({ in1: f1, in2: f2, in3: f1, in4: f2 })),
    ).toBe("vec4");
    expect(buildType(MtlXLibrary.separate2({ in: v2 }))).toBe("vec2");
    expect(buildType(MtlXLibrary.separate3({ in: v3 }))).toBe("vec3");
    expect(buildType(MtlXLibrary.separate4({ in: v4 }))).toBe("vec4");
    expect(buildType(MtlXLibrary.extract({ in: v3 }))).toBe("float");
    expect(
      buildType(MtlXLibrary.convert({ in: f1 }, { type: "vector2" })),
    ).toBe("vec2");
    expect(buildType(MtlXLibrary.convert({ in: f1 }, { type: "color3" }))).toBe(
      "vec3",
    );
    expect(buildType(MtlXLibrary.convert({ in: f1 }, { type: "color4" }))).toBe(
      "vec4",
    );
    expect(buildType(MtlXLibrary.convert({ in: f1 }, { type: "float" }))).toBe(
      "float",
    );

    const sumNode = compileNodeFromRegistry(
      registry,
      {
        category: "add",
        type: "float",
        inputs: [
          { name: "in1", type: "float", value: "0.25" },
          { name: "in2", type: "float", value: "0.75" },
        ],
      },
      {},
    );
    expect(buildType(sumNode)).toBe("float");

    const customNode = compileNodeFromRegistry(registry, {
      category: "custom_double",
      type: "float",
      inputs: [{ name: "in", type: "float", value: "2" }],
    });
    expect(buildType(customNode)).toBe("float");

    const mixNode = compileNodeFromRegistry(registry, {
      category: "mix",
      type: "color4",
      inputs: [
        { name: "bg", type: "color4", value: "0.1, 0.2, 0.3, 1.0" },
        { name: "fg", type: "color4", value: "0.9, 0.8, 0.7, 1.0" },
        { name: "mix", type: "float", value: "0.5" },
      ],
    });
    expect(buildType(mixNode)).toBe("vec4");

    const boolLit = compileNodeFromRegistry(registry, {
      category: "constant",
      type: "boolean",
      inputs: [{ name: "value", type: "boolean", value: "true" }],
    });
    expect(buildType(boolLit)).toBe("float");

    const v2Lit = compileNodeFromRegistry(registry, {
      category: "constant",
      type: "vector2",
      inputs: [{ name: "value", type: "vector2", value: "0.1, 0.2" }],
    });
    expect(buildType(v2Lit)).toBe("vec2");

    const log = new MaterialXLog();
    const fallback = compileNodeFromRegistry(
      registry,
      { category: "unknown_custom_op", type: "float", inputs: [] },
      { log },
    );
    expect(buildType(fallback)).toBe("float");
    expect(log.warnings.length).toBeGreaterThan(0);
  });

  it("maps standard_surface, open_pbr_surface, gltf_pbr, surface_unlit, and displacement", () => {
    const categories = getSupportedSurfaceCategories();
    expect(categories).toEqual(
      expect.arrayContaining([
        "standard_surface",
        "open_pbr_surface",
        "gltf_pbr",
        "surface_unlit",
      ]),
    );
    expect(getSurfaceMapper("standard_surface")).toBe(applyStandardSurface);
    expect(getSurfaceMapper("open_pbr_surface")).toBe(applyOpenPbrSurface);
    expect(getSurfaceMapper("gltf_pbr")).toBe(applyGltfPbrSurface);
    expect(getSurfaceMapper("surface_unlit")).toBe(applySurfaceUnlit);
    expect(surfaceMapperRegistry.size).toBeGreaterThanOrEqual(4);
    expect(MaterialXSurfaceMappings.standard_surface).toBe(
      applyStandardSurface,
    );
    expect(mappedStandardSurfaceInputs).toContain("base_color");
    expect(mappedOpenPbrInputs).toContain("specular_roughness");
    expect(mappedGltfPbrInputs).toContain("metallic");

    const std = new MeshPhysicalMaterial();
    applyStandardSurface(std, {
      base: 1,
      base_color: [0.4, 0.6, 0.8],
      metalness: 0.5,
      specular_roughness: 0.25,
      coat: 0.7,
      coat_roughness: 0.15,
      emission: 0.5,
      emission_color: [1, 0.5, 0],
      transmission: 0.2,
      thin_film_thickness: 300,
    });
    expect(std.metalness).toBeCloseTo(0.5);
    expect(std.roughness).toBeCloseTo(0.25);
    expect(std.clearcoat).toBeCloseTo(0.7);
    expect(std.transmission).toBeCloseTo(0.2);
    expect(std.iridescence).toBeCloseTo(1);

    const openPbr = new MeshPhysicalMaterial();
    applyOpenPbrSurface(openPbr, {
      base_weight: 0.8,
      base_color: [1, 0.5, 0.25],
      base_metalness: 0.6,
      specular_roughness: 0.4,
      coat_weight: 0.5,
      coat_roughness: 0.2,
      fuzz_weight: 0.4,
      fuzz_color: [0.9, 0.8, 0.7],
      transmission_weight: 0.3,
      transmission_depth: 0.5,
      transmission_dispersion_scale: 0.4,
      geometry_thin_walled: false,
    });
    expect(openPbr.metalness).toBeCloseTo(0.6);
    expect(openPbr.roughness).toBeCloseTo(0.4);
    expect(openPbr.transmission).toBeCloseTo(0.3);
    expect(openPbr.dispersion).toBeCloseTo(0.4);

    const gltf = new MeshPhysicalMaterial();
    applyGltfPbrSurface(gltf, {
      base_color: [0.2, 0.7, 0.3],
      metallic: 0.9,
      roughness: 0.15,
      ior: 1.45,
      alpha_mode: 1,
      alpha_cutoff: 0.4,
      clearcoat: 0.6,
      sheen_color: [0.5, 0.4, 0.3],
      attenuation_distance: 2,
      transmission: 0.1,
    });
    expect(gltf.metalness).toBeCloseTo(0.9);
    expect(gltf.roughness).toBeCloseTo(0.15);
    expect(gltf.ior).toBeCloseTo(1.45);
    expect(gltf.alphaTest).toBeCloseTo(0.4);
    expect(gltf.sheen).toBe(1);

    const unlit = new MeshBasicMaterial();
    applySurfaceUnlit(unlit, {
      emission: 1,
      emission_color: [0.9, 0.2, 0.1],
      opacity: 0.6,
    });
    expect(unlit.opacity).toBeCloseTo(0.6);
    expect(unlit.transparent).toBe(true);

    const disp = new MeshPhysicalMaterial();
    applyDisplacement(disp, { displacement: 0.25, scale: 2 });
    expect(disp.userData.materialXDisplacement).toEqual({
      displacement: 0.25,
      scale: 2,
    });

    std.dispose();
    openPbr.dispose();
    gltf.dispose();
    unlit.dispose();
    disp.dispose();
  });

  it("parses, scopes, caches, compiles, and resolves materials in MaterialXDocument", async () => {
    const archive = await readMtlxArchive(swatchZip);
    const doc = new MaterialXDocument({
      basePath: "https://cdn.test/assets/",
      archiveResolver: createArchiveResolver(archive),
    });
    doc.parse(sampleMtlx);
    doc.indexImplementations();
    expect(doc.getDocumentNodeDefs().has("ND_custom_gain_float")).toBe(true);
    expect(doc.resolveTextureURI("textures/two colors.png")).toBe(
      "author/textures/two colors.png",
    );
    expect(doc.resolveTextureURI("textures/paint.png")).toBe(
      "https://cdn.test/assets/textures/paint.png",
    );
    expect(doc.resolveTextureURI("https://other.test/a.png")).toBe(
      "https://other.test/a.png",
    );
    expect(doc.resolveTextureURI("")).toBe("");

    const shader = doc.resolveImplementationShader("M_paint");
    expect(shader?.name).toBe("SR_paint");

    const mat = doc.compileImplementation("M_paint");
    expect(mat).toBeInstanceOf(MeshPhysicalMaterial);
    expect(mat.metalness).toBeCloseTo(0.25);
    expect(mat.roughness).toBeCloseTo(0.35);
    expect(mat.clearcoat).toBeCloseTo(0.8);
    expect(mat.userData.materialXDisplacement).toEqual({
      displacement: 0.2,
      scale: 1.5,
    });

    const unlitMat = doc.compileImplementation("M_unlit");
    expect(unlitMat).toBeInstanceOf(MeshBasicMaterial);
    expect(unlitMat.opacity).toBeCloseTo(0.7);

    const missingMat = doc.compileImplementation("M_nonexistent");
    expect(missingMat).toBeInstanceOf(MeshPhysicalMaterial);
    expect(doc.log.warnings.length).toBeGreaterThan(0);

    const custom = new MeshPhysicalMaterial({ metalness: 0.9 });
    doc.setImplementationMaterial("M_custom", custom);
    expect(doc.compileImplementation("M_custom")).toBe(custom);

    expect(doc.getScope()).toBe("");
    doc.withScope("NG_paint", () => {
      expect(doc.getScope()).toBe("NG_paint");
      expect(doc.isInScope("NG_paint")).toBe(true);
      expect(doc.getInterfaceInput("tint")?.value).toBe("0.2, 0.4, 0.8");
      const ifaceNode = doc.getInterfaceNode("tint");
      expect(buildType(ifaceNode)).toBe("vec3");
      const out = doc.getGraphOutput("NG_paint", "out_color");
      expect(buildType(out)).toBe("vec3");
    });
    expect(doc.getScope()).toBe("");
    expect(doc.getInterfaceInput("tint")).toBeUndefined();
    expect(doc.getGraphOutput("NG_missing")).toBeUndefined();

    const dummy = float(42);
    doc.addMaterialXNode("customNode", {
      category: "constant",
      name: "customNode",
      type: "float",
      inputs: [{ name: "value", type: "float", value: "42" }],
      outputs: [],
      children: [],
      attributes: {},
    });
    expect(doc.getMaterialXNode("customNode")?.name).toBe("customNode");
    doc.setCachedNode("customNode", dummy);
    expect(doc.getCachedNode("customNode")).toBe(dummy);
    expect(doc.parseNode(doc.getMaterialXNode("customNode"))).toBe(dummy);

    await expect(doc.waitForResources()).resolves.toBeUndefined();
    mat.dispose();
    unlitMat.dispose();
    missingMat.dispose();
    custom.dispose();
  });

  it("covers fallback, non-physical, boolean, and edge branches across materialx submodules", () => {
    // MaterialXHextile array + empty fallback + default contrast
    const hexArr = mxHextileCoord([0.2, 0.8], 2, 0.5, [0.1, 0.2]);
    expect(buildType(hexArr.uv1)).toBe("vec2");
    const hexEmpty = mxHextileCoord([], 1, 0, []);
    expect(buildType(hexEmpty.w1)).toBe("float");
    expect(buildType(mxHextileComputeBlendWeights([]))).toBe("vec3");

    // MaterialXInterfaceValidation default args, explicit nodeDef, omitted inputs/name
    const defaultValidator = createStrictInterfaceValidator();
    expect(
      defaultValidator.validateNode(
        { category: "custom_only", inputs: [{ name: "a" }] },
        {
          name: "ND_custom_only",
          category: "custom_only",
          type: "float",
          inputs: [{ name: "a", type: "float" }],
          outputs: [{ name: "out", type: "float" }],
        },
      ),
    ).toBe(true);
    expect(defaultValidator.validateNode({ category: "add" })).toBe(true);
    expect(
      defaultValidator.validateNode({
        category: "add",
        inputs: [{ name: "invalid_port" }],
      }),
    ).toBe(false);
    expect(defaultValidator.validatePort("unknown_cat", "x")).toBe(false);
    expect(defaultValidator.validatePort("add", "invalid_port")).toBe(false);

    // MaterialXParser empty document, default root attrs, port metadata, text content
    expect(() => parseMaterialXText("   ")).toThrow(
      /Incomplete model XML|Empty MaterialX/i,
    );
    const minimalXml = `<?xml version="1.0"?>
<materialx>
  <nodedef>
    <input type="float" />
  </nodedef>
  <nodegraph name="NG_empty" />
  <nodegraph>
    <constant type="float" />
  </nodegraph>
  <constant name="C_top" type="float">
    <input name="value" type="float" value="1.25" colorspace="srgb_texture" channels="r" />
    text-body
  </constant>
  <custom_surface name="SR_custom" type="surfaceshader">
    <input name="flag" type="boolean" value="true" />
    <input name="badnum" type="float" value="not_a_number" />
    <input name="missing_ref" type="float" nodename="NO_SUCH_NODE" />
  </custom_surface>
  <custom_disp name="DP_custom" type="displacementshader">
    <input name="displacement" type="float" value="0.1" />
  </custom_disp>
  <surfacematerial name="M_custom_surf" type="material">
    <input name="surfaceshader" type="surfaceshader" nodename="SR_custom" />
    <input name="displacementshader" type="displacementshader" nodename="DP_missing" />
  </surfacematerial>
</materialx>`;
    const parsedMinimal = parseMaterialXText(minimalXml);
    const minimalTree = parseMaterialXNodeTree(parsedMinimal);
    expect(minimalTree.version).toBe("1.38");
    expect(minimalTree.colorspace).toBe("lin_rec709");
    expect(minimalTree.fileprefix).toBe("");
    expect(minimalTree.shaders).toHaveLength(2);
    expect(
      minimalTree.nodes.find((n) => n.name === "C_top")?.inputs[0]?.colorspace,
    ).toBe("srgb_texture");
    expect(
      minimalTree.nodes.find((n) => n.name === "C_top")?.inputs[0]?.channels,
    ).toBe("r");

    // MaterialXCompileRegistry literal types, unnamed ports, resolveInput override, no-log fallback
    const registry = createMaterialXCompileRegistry();
    expect(
      buildType(
        compileNodeFromRegistry(registry, {
          category: "constant",
          type: "boolean",
          inputs: [{ name: "value", type: "boolean", value: "1" }],
        }),
      ),
    ).toBe("float");
    expect(
      buildType(
        compileNodeFromRegistry(registry, {
          category: "constant",
          type: "boolean",
          inputs: [{ name: "value", type: "boolean", value: "false" }],
        }),
      ),
    ).toBe("float");
    expect(
      buildType(
        compileNodeFromRegistry(registry, {
          category: "constant",
          type: "vector2",
          inputs: [{ name: "value", type: "vector2", value: "bad" }],
        }),
      ),
    ).toBe("vec2");
    expect(
      buildType(
        compileNodeFromRegistry(registry, {
          category: "constant",
          type: "vector3",
          inputs: [{ name: "value", type: "vector3", value: "0.5" }],
        }),
      ),
    ).toBe("vec3");
    expect(
      buildType(
        compileNodeFromRegistry(registry, {
          category: "constant",
          type: "vector4",
          inputs: [{ name: "value", type: "vector4", value: "0.5" }],
        }),
      ),
    ).toBe("vec4");
    expect(
      buildType(
        compileNodeFromRegistry(registry, {
          category: "constant",
          inputs: [
            { type: "float", value: "9" },
            { name: "value", value: "0.1, 0.2" },
          ],
        }),
      ),
    ).toBe("vec2");
    expect(
      buildType(
        compileNodeFromRegistry(registry, {
          category: "constant",
          inputs: [{ name: "value", value: "0.1, 0.2, 0.3" }],
        }),
      ),
    ).toBe("vec3");
    expect(
      buildType(
        compileNodeFromRegistry(registry, {
          category: "constant",
          inputs: [{ name: "value", value: "0.1, 0.2, 0.3, 0.4" }],
        }),
      ),
    ).toBe("vec4");
    expect(
      buildType(
        compileNodeFromRegistry(
          registry,
          { category: "add", inputs: [{ name: "in1" }, { name: "in2" }] },
          { resolveInput: () => float(3) },
        ),
      ),
    ).toBe("float");
    expect(
      buildType(compileNodeFromRegistry(registry, { category: "constant" })),
    ).toBe("float");
    expect(
      buildType(
        compileNodeFromRegistry(registry, { category: "unknown_no_log" }),
      ),
    ).toBe("float");

    // MaterialXSurfaceMappings non-physical materials, scalar/bool/array inputs, default branches
    const basicMat = new MeshBasicMaterial();
    const standardMat = new MeshStandardMaterial();
    const physMat = new MeshPhysicalMaterial();
    applyStandardSurface(basicMat, {
      base: true,
      base_color: 0.5,
      coat: false,
      transmission: 0,
      opacity: 0.9,
    });
    expect(basicMat.opacity).toBeCloseTo(0.9);
    expect(basicMat.transparent).toBe(true);
    applyStandardSurface(standardMat, {
      base: Number.NaN,
      base_color: [0.3, 0.4, 0.5],
      metalness: [0.2],
      specular_roughness: 0.6,
    });
    expect(standardMat.metalness).toBeCloseTo(0.2);
    applyStandardSurface(physMat, {
      transmission: 0,
      transmission_depth: 0,
      thin_film_thickness: 0,
    });
    expect(physMat.thickness).toBe(0);
    expect(physMat.attenuationDistance).toBe(Infinity);
    applyStandardSurface(physMat, {
      transmission: 0.4,
      transmission_depth: 2.5,
    });
    expect(physMat.thickness).toBeCloseTo(2.5);
    expect(physMat.attenuationDistance).toBeCloseTo(2.5);

    applyOpenPbrSurface(basicMat, {
      geometry_opacity: 1,
      transmission_weight: 0,
    });
    expect(basicMat.transparent).toBe(false);
    applyOpenPbrSurface(standardMat, { base_metalness: 0.3 });
    expect(standardMat.metalness).toBeCloseTo(0.3);
    applyOpenPbrSurface(physMat, {
      transmission_weight: 0.5,
      transmission_depth: 0,
      transmission_dispersion_scale: 0,
    });
    expect(physMat.thickness).toBe(1);
    expect(physMat.dispersion).toBe(0);
    applyOpenPbrSurface(physMat, {
      transmission_weight: 0.5,
      transmission_depth: 2,
      geometry_thin_walled: true,
    });
    expect(physMat.thickness).toBe(0);
    applyOpenPbrSurface(physMat, { transmission_weight: 0 });
    expect(physMat.thickness).toBe(0);

    applyGltfPbrSurface(basicMat, { alpha_mode: 0, alpha: 0.2 });
    expect(basicMat.opacity).toBe(1);
    expect(basicMat.transparent).toBe(false);
    applyGltfPbrSurface(standardMat, { alpha_mode: 2, alpha: 0.4 });
    expect(standardMat.opacity).toBeCloseTo(0.4);
    expect(standardMat.transparent).toBe(true);
    expect(standardMat.alphaTest).toBe(0);
    applyGltfPbrSurface(physMat, {
      attenuation_color: [0.5, 0.6, 0.7],
      sheen_color: [0, 0, 0],
      transmission: 0,
      thickness: 0,
    });
    expect(physMat.attenuationDistance).toBe(1);
    expect(physMat.sheen).toBe(0);
    expect(physMat.thickness).toBe(0);
    applyGltfPbrSurface(physMat, { transmission: 0, thickness: 0 });
    expect(physMat.attenuationDistance).toBe(Infinity);

    applySurfaceUnlit(basicMat, { opacity: 1, transmission: 0 });
    expect(basicMat.transparent).toBe(false);
    applySurfaceUnlit(basicMat, {
      opacity: 1,
      transmission: 0.5,
      transmission_color: [0.5, 0.5, 0.5],
    });
    expect(basicMat.transparent).toBe(true);
    expect(basicMat.opacity).toBeCloseTo(0.75);

    applyDisplacement(basicMat, {});
    expect(basicMat.userData.materialXDisplacement).toEqual({
      displacement: 0,
      scale: 1,
    });

    // MaterialXDocument pre-parse no-op, Element input, prefix/relative URI, unnamed nodes, missing refs
    const docEmpty = new MaterialXDocument({
      basePath: "relative/assets/",
      log: new MaterialXLog(),
      compileRegistry: registry,
    });
    docEmpty.indexImplementations();
    docEmpty.parse(parsedMinimal);
    expect(docEmpty.resolveTextureURI("tex.png")).toBe(
      "relative/assets/tex.png",
    );
    expect(docEmpty.getGraphOutput("NG_empty")).toBeUndefined();
    expect(docEmpty.getInterfaceNode("missing", "NG_empty")).toBeUndefined();
    expect(docEmpty.resolveImplementationShader("SR_custom")?.name).toBe(
      "SR_custom",
    );
    const customSurfMat = docEmpty.compileImplementation("M_custom_surf");
    expect(customSurfMat).toBeInstanceOf(MeshPhysicalMaterial);
    expect(docEmpty.log.warnings.length).toBeGreaterThan(0);

    const unnamedCompiled = docEmpty.parseNode({
      category: "constant",
      name: "",
      type: "float",
      inputs: [{ name: "value", type: "float", attributes: {} }],
      outputs: [],
      children: [],
      attributes: {},
    });
    expect(buildType(unnamedCompiled)).toBe("float");

    const docPrefix = new MaterialXDocument();
    docPrefix.parse(
      `<materialx fileprefix="maps/"><nodegraph name="NG_one"><constant name="c1" type="float"><input name="value" type="float" value="2"/></constant><output name="o1" type="float" nodename="c1"/></nodegraph></materialx>`,
    );
    expect(docPrefix.resolveTextureURI("albedo.png")).toBe("maps/albedo.png");
    expect(buildType(docPrefix.getGraphOutput("NG_one"))).toBe("float");

    basicMat.dispose();
    standardMat.dispose();
    physMat.dispose();
    customSurfMat.dispose();
  });
});

function graphOf(node) {
  const builder = new ShaderGraphBuilder();
  const expression = node.build(builder);
  const type = builder.typeOf(expression);
  const color = {
    float: () => vec4(node, 0, 0, 1),
    vec2: () => vec4(node, 0, 1),
    vec3: () => vec4(node, 1),
    vec4: () => node,
  }[type]();
  builder.output.color = color.build(builder);
  return builder.graph();
}

const scalarOps = {
  add: (a, b) => a + b,
  subtract: (a, b) => a - b,
  multiply: (a, b) => a * b,
  divide: (a, b) => a / b,
  "<": (a, b) => Number(a < b),
  ">": (a, b) => Number(a > b),
  "==": (a, b) => Number(a === b),
  min: Math.min,
  max: Math.max,
  pow: Math.pow,
  floor: Math.floor,
  fract: (a) => a - Math.floor(a),
};

function evaluateFixture(node) {
  const graph = graphOf(node);
  const cache = new Map();
  function evaluate(id) {
    if (cache.has(id)) return cache.get(id);
    const n = graph.nodes[id];
    let value;
    if (n.kind === "constant") value = [...n.value];
    else if (n.kind === "compose") value = n.parts.flatMap(evaluate);
    else if (n.kind === "swizzle")
      value = Array.from(
        n.pattern,
        (lane) => evaluate(n.source)["xyzw".indexOf(lane)],
      );
    else if (n.kind === "unary")
      value = evaluate(n.source).map((a) => scalarOps[n.op](a));
    else if (n.kind === "binary") {
      const left = evaluate(n.left);
      const right = evaluate(n.right);
      value = Array.from(
        { length: Math.max(left.length, right.length) },
        (_, i) =>
          scalarOps[n.op](left[i % left.length], right[i % right.length]),
      );
    } else if (n.kind === "ternary" && n.op === "choose") {
      value = evaluate(evaluate(n.inputs[0])[0] ? n.inputs[1] : n.inputs[2]);
    } else if (n.kind === "ternary" && n.op === "clamp") {
      const [x, low, high] = n.inputs.map(evaluate);
      value = x.map((v, i) =>
        Math.max(low[i % low.length], Math.min(high[i % high.length], v)),
      );
    } else throw new Error("Unexpected fixture shader node " + n.kind);
    cache.set(id, value);
    return value;
  }
  return evaluate(graph.color);
}

describe("MaterialX rendering regressions", () => {
  it("maps a connected constant subgraph into a physical surface", () => {
    const doc = new MaterialXDocument();
    doc.parse(`<materialx>
      <constant name="C" type="color3"><input name="value" type="color3" value="0.25, 0.5, 0.75"/></constant>
      <standard_surface name="S" type="surfaceshader"><input name="base_color" type="color3" nodename="C"/></standard_surface>
    </materialx>`);
    const color = doc.compileImplementation("S").color;
    expect([color.r, color.g, color.b]).toEqual([0.25, 0.5, 0.75]);
  });

  it("loads and binds a connected archive image and tracks pending decoding", async () => {
    const archive = await readMtlxArchive(swatchZip);
    const resource = archive.image("textures/two colors.png");
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const readBytes = vi.fn(async () => {
      await gate;
      return resource.readBytes();
    });
    const doc = new MaterialXDocument({
      archiveResolver: (uri) =>
        uri === "textures/two colors.png"
          ? { url: resource.url, readBytes }
          : undefined,
    });
    const decode = vi.fn(async (blob) => {
      const png = new DataView(await blob.arrayBuffer());
      const width = png.getUint32(16);
      const height = png.getUint32(20);
      return {
        width,
        height,
        data: new Uint8Array(width * height * 4).fill(255),
      };
    });
    vi.stubGlobal("createImageBitmap", decode);
    try {
      doc.parse(`<materialx>
        <image name="T" type="color3"><input name="file" type="filename" value="textures/two colors.png"/></image>
        <standard_surface name="S" type="surfaceshader"><input name="base_color" type="color3" nodename="T"/></standard_surface>
      </materialx>`);
      const material = doc.compileImplementation("S");
      expect(readBytes).toHaveBeenCalledOnce();
      let settled = false;
      const ready = doc.waitForResources().then(() => {
        settled = true;
      });
      await Promise.resolve();
      expect(settled).toBe(false);
      release();
      await ready;
      expect(decode).toHaveBeenCalledOnce();
      expect(material.map?.image?.width).toBeGreaterThan(0);
      expect(material.map.native.width).toBe(material.map.image.width);
    } finally {
      release();
      await doc.waitForResources();
      vi.unstubAllGlobals();
    }
  });

  it("invalidates definitions and compiled materials after parsing a replacement document", () => {
    const doc = new MaterialXDocument();
    doc.parse(
      '<materialx><standard_surface name="S" type="surfaceshader"/></materialx>',
    );
    const old = doc.compileImplementation("S");
    doc.parse("<materialx/>");
    expect(doc.getMaterialXNode("S")).toBeUndefined();
    expect(doc.compileImplementation("S")).not.toBe(old);
    expect(old.native.disposed).toBe(false);
  });

  it("diagnoses cycles through both direct inputs and graph outputs", () => {
    const doc = new MaterialXDocument();
    doc.parse(`<materialx>
      <add name="self" type="float"><input name="in1" type="float" nodename="self"/></add>
      <nodegraph name="G"><output name="out" type="float" nodegraph="G" output="out"/></nodegraph>
    </materialx>`);
    expect(() => doc.parseNode(doc.getMaterialXNode("self"))).toThrow(
      /cyclic.*MaterialX/i,
    );
    expect(() => doc.getGraphOutput("G", "out")).toThrow(/cyclic.*MaterialX/i);
    expect(doc.log.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ message: expect.stringMatching(/cyclic/i) }),
      ]),
    );
  });

  it("requires named graph outputs to match and resolves explicit interface scopes", () => {
    const doc = new MaterialXDocument();
    doc.parse(`<materialx>
      <nodegraph name="G">
        <input name="value" type="float" nodename="here"/>
        <constant name="here" type="float"><input name="value" type="float" value="0.75"/></constant>
        <output name="local" type="float" nodename="here"/>
      </nodegraph>
    </materialx>`);
    expect(doc.getGraphOutput("G", "typo")).toBeUndefined();
    expect(evaluateFixture(doc.getGraphOutput("G"))[0]).toBe(0.75);
    expect(evaluateFixture(doc.getInterfaceNode("value", "G"))[0]).toBe(0.75);
  });

  it("validates the port types of the applicable MaterialX overload", () => {
    const validator = createStrictInterfaceValidator();
    expect(validator.validatePort("add", "in1", "string")).toBe(false);
    expect(validator.validatePort("add", "in1", "color3")).toBe(true);
    expect(
      validator.validateNode({
        category: "add",
        type: "float",
        inputs: [{ name: "in1", type: "string" }],
      }),
    ).toBe(false);
    expect(
      validator.validateNode({
        category: "add",
        type: "unusual_type",
        inputs: [{ name: "in1", type: "float" }],
      }),
    ).toBe(false);
  });

  it("honors component and UV indices and reads native runtime time and frame", () => {
    expect(
      evaluateFixture(
        MtlXLibrary.extract({ in: vec3(0.2, 0.5, 0.8), index: float(2) }),
      )[0],
    ).toBeCloseTo(0.8);
    expect(
      graphOf(MtlXLibrary.texcoord({ index: float(1) })).nodes,
    ).toContainEqual({ kind: "attribute", name: "uv1" });
    for (const [category, uniform] of [
      ["time", "shaderTime"],
      ["frame", "shaderFrameId"],
    ]) {
      expect(graphOf(MtlXLibrary[category]({})).nodes).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ kind: "uniform", name: uniform }),
        ]),
      );
    }
  });

  it("selects the upper hex lattice triangle and normalizes small positive weights", () => {
    const upper = mxHextileCoord([0.6, 0.3]);
    const weights = evaluateFixture(
      vec4(upper.w1, upper.w2, upper.w3, 1),
    ).slice(0, 3);
    expect(weights.reduce((sum, weight) => sum + weight, 0)).toBeCloseTo(1);
    expect(evaluateFixture(vec4(upper.vertex1, 0, 1)).slice(0, 2)).toEqual([
      1, 1,
    ]);
    const normalized = evaluateFixture(
      vec4(mxHextileComputeBlendWeights([0.1, 0.1, 0.1], 1), 1),
    );
    expect(
      normalized.slice(0, 3).reduce((sum, weight) => sum + weight, 0),
    ).toBeCloseTo(1);
  });

  it("sets film thickness in each physical mapping and clears a reused standard surface", () => {
    const material = new MeshPhysicalMaterial();
    applyGltfPbrSurface(material, {
      iridescence: 1,
      iridescence_thickness: 500,
    });
    expect(material.native.iridescenceThicknessRange).toEqual([500, 500]);
    applyOpenPbrSurface(material, {
      thin_film_weight: 1,
      thin_film_thickness: 0.6,
    });
    expect(material.native.iridescenceThicknessRange).toEqual([600, 600]);
    applyStandardSurface(material, { thin_film_thickness: 250 });
    expect(material.native.iridescenceThicknessRange).toEqual([250, 250]);
    applyStandardSurface(material, { thin_film_thickness: 0 });
    expect(material.iridescence).toBe(0);
    expect(material.native.iridescenceThicknessRange).toEqual([0, 0]);
  });

  it("reports that displacement metadata cannot displace vertices", () => {
    const doc = new MaterialXDocument();
    doc.parse(`<materialx>
      <standard_surface name="S" type="surfaceshader"/>
      <displacement name="D" type="displacementshader">
        <input name="displacement" type="float" value="0.25"/>
        <input name="scale" type="float" value="2"/>
      </displacement>
      <surfacematerial name="M" type="material">
        <input name="surfaceshader" type="surfaceshader" nodename="S"/>
        <input name="displacementshader" type="displacementshader" nodename="D"/>
      </surfacematerial>
    </materialx>`);
    doc.compileImplementation("M");
    expect(doc.log.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          message: expect.stringMatching(/displacement.*unsupported/i),
        }),
      ]),
    );
  });
});
