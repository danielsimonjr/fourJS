/**
 * §60's WebGPU node pipeline, module tier (RFC 0001; WP-R1.9): the WGSL
 * emitter's operator spellings and binding metadata, the pipeline store's
 * structural cache, uniform packing, texture-group composition and failure
 * latches, the registration slot, and the renderer's node arm — byte-identity
 * for nodeless scenes included — all against the recording device double.
 *
 * The graphs here are hand-built IR values (`ShaderGraph` is plain JSON), not
 * `NodeMaterialBuilder` output: this package's dependency row is
 * `core, math, render` (§3.1, frozen), so `@fourjs/materials` may not be named
 * even in a test — the builder-driven composition lives in
 * `tests/integration/webgpu-node-materials.test.ts`, and the byte-for-byte
 * emission golden in `tests/determinism/shader-graph-wgsl.test.ts`.
 */

import {
  atlasFootprints,
  denseScreenSample,
} from "../../../tests/integration/helpers/texture-offset-graphs.js";
import { resetDevWarnings } from "@fourjs/core";
import { Matrix4, type Vector3 } from "@fourjs/math";
import {
  Renderable,
  RenderTarget,
  setShaderAttributeReferences,
  setGeometryAttributeRates,
  Texture,
  createRenderStatistics,
  MAX_LIGHT_SLOTS,
  SHADER_LIGHT_SLOTS,
  analyzeShaderGraph,
  createSceneLights,
  type RenderItem,
  type Renderer,
  type ShaderGraph,
  type ShaderReflection,
  type UnlitRenderItem,
} from "@fourjs/render";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAXIMUM_RETAINED_COMPILATION_ERRORS,
  WGPU_NODE_PROGRAM_SLACK,
} from "../src/wgpu-node-program.js";

import {
  createRecordingGpu,
  withHostGpu,
  type RecordingGpu,
} from "../../../tests/integration/helpers/recording-gpu.js";
import {
  LIGHT_UNIFORM_BYTES,
  LIGHT_UNIFORM_FLOATS,
  NODE_SCREEN_BLOCK_BASE_BYTES,
  NODE_SURFACE_BLOCK_BASE_BYTES,
  WebgpuRenderer,
  WgpuGeometryCache,
  WgpuNodePipelineStore,
  WgpuRenderTargetCache,
  WgpuTextureCache,
  clearRegisteredWebgpuNodeMaterialPipeline,
  emitShaderGraphWgsl,
  frameWantsStencil,
  registerWebgpuNodeMaterialPipeline,
  resolveWebgpuNodeMaterialPipelineFactory,
  type GpuDevice,
  type GpuRenderPassEncoder,
  type WgpuNodeFrameState,
  type WgpuNodeItemMaterial,
} from "../src/index.js";

type RenderView = Parameters<Renderer["render"]>[1][number];
type RenderCamera = RenderView["camera"];
type ItemGeometry = RenderItem["geometry"];
type ItemMaterial = UnlitRenderItem["material"];

// ---------------------------------------------------------------------------
// Hand-built IR graphs.
// ---------------------------------------------------------------------------

/** A flat surface colour — one constant. */
function colorGraph(color: readonly number[] = [1, 0.5, 0.25, 1]): ShaderGraph {
  return {
    domain: "surface",
    nodes: [{ kind: "constant", type: "vec4", value: color }],
    color: 0,
  };
}

/** A surface graph sampling `map` through the uv attribute. */
function texturedGraph(): ShaderGraph {
  return {
    domain: "surface",
    nodes: [
      { kind: "attribute", name: "uv" },
      { kind: "texture", name: "map", uv: 0 },
    ],
    color: 1,
  };
}

/** A surface graph displacing along a constant and reading time + a uniform. */
function displacedGraph(): ShaderGraph {
  return {
    domain: "surface",
    nodes: [
      { kind: "constant", type: "vec3", value: [0, 1, 0] },
      { kind: "time" },
      { kind: "uniform", type: "vec4", name: "tint" },
      { kind: "constant", type: "float", value: [1] },
      { kind: "compose", type: "vec4", parts: [1, 1, 1, 3] },
      { kind: "binary", op: "multiply", left: 2, right: 4 },
    ],
    color: 5,
    positionOffset: 0,
  };
}

/**
 * Every closed operator the GLSL emitter's operator test walks, in WGSL —
 * chained so every node is reachable from `color` (dead-node elimination is
 * the one permitted transform, and it must not eat the evidence).
 */
function operatorGraph(): ShaderGraph {
  return {
    domain: "surface",
    nodes: [
      { kind: "constant", type: "float", value: [0.5] }, // 0
      { kind: "constant", type: "vec3", value: [1, 2, 3] }, // 1
      { kind: "unary", op: "negate", source: 0 }, // 2
      { kind: "unary", op: "saturate", source: 1 }, // 3
      { kind: "unary", op: "sin", source: 2 }, // 4
      { kind: "unary", op: "length", source: 3 }, // 5
      { kind: "binary", op: "add", left: 1, right: 3 }, // 6
      { kind: "binary", op: "min", left: 0, right: 1 }, // 7  float × vec3
      { kind: "binary", op: "max", left: 1, right: 0 }, // 8  vec3 × float
      { kind: "binary", op: "step", left: 0, right: 1 }, // 9  float edge
      { kind: "binary", op: "step", left: 1, right: 1 }, // 10 matching
      { kind: "binary", op: "dot", left: 6, right: 7 }, // 11
      { kind: "swizzle", source: 6, pattern: "xy" }, // 12
      { kind: "mix", a: 7, b: 8, t: 0 }, // 13
      { kind: "binary", op: "add", left: 9, right: 10 }, // 14
      { kind: "binary", op: "add", left: 13, right: 14 }, // 15
      { kind: "compose", type: "vec4", parts: [12, 4, 5] }, // 16
      { kind: "compose", type: "vec4", parts: [15, 11] }, // 17
      { kind: "mix", a: 16, b: 17, t: 0 }, // 18
    ],
    color: 18,
  };
}

/** Every transportable uniform type, combined into one colour. */
function uniformTypesGraph(): ShaderGraph {
  return {
    domain: "surface",
    nodes: [
      { kind: "uniform", type: "float", name: "gain" }, // 0
      { kind: "uniform", type: "vec2", name: "offset" }, // 1
      { kind: "uniform", type: "vec3", name: "axis" }, // 2
      { kind: "uniform", type: "vec4", name: "tint" }, // 3
      { kind: "uniform", type: "mat3", name: "spin" }, // 4
      { kind: "uniform", type: "mat4", name: "warp" }, // 5
      { kind: "binary", op: "multiply", left: 4, right: 2 }, // 6 vec3
      { kind: "binary", op: "multiply", left: 5, right: 3 }, // 7 vec4
      { kind: "swizzle", source: 1, pattern: "x" }, // 8 float
      { kind: "binary", op: "multiply", left: 8, right: 0 }, // 9 float
      { kind: "compose", type: "vec4", parts: [6, 9] }, // 10 vec4
      { kind: "binary", op: "add", left: 7, right: 10 }, // 11
    ],
    color: 11,
  };
}

/** A screen graph copying `source` through the pass's own uv. */
function screenCopyGraph(): ShaderGraph {
  return {
    domain: "screen",
    nodes: [
      { kind: "attribute", name: "uv" },
      { kind: "texture", name: "source", uv: 0 },
    ],
    color: 1,
  };
}

/** A screen graph with a uniform and time — the block-carrying shape. */
function screenGradedGraph(): ShaderGraph {
  return {
    domain: "screen",
    nodes: [
      { kind: "attribute", name: "uv" },
      { kind: "texture", name: "source", uv: 0 },
      { kind: "uniform", type: "float", name: "gain" },
      { kind: "time" },
      { kind: "binary", op: "multiply", left: 1, right: 2 },
      { kind: "binary", op: "multiply", left: 4, right: 3 },
    ],
    color: 5,
  };
}

/** A screen graph with no textures, uniforms, or time — zero bind groups. */
function screenConstantGraph(): ShaderGraph {
  return {
    domain: "screen",
    nodes: [{ kind: "constant", type: "vec4", value: [0, 0, 1, 1] }],
    color: 0,
  };
}

/** A graph `analyzeShaderGraph` refuses — the emission-failure latch's input. */
function malformedGraph(): ShaderGraph {
  return { domain: "surface", nodes: [], color: 0 };
}

// ---------------------------------------------------------------------------
// Scene doubles — webgpu-renderer.test.ts's shapes, node-flavoured.
// ---------------------------------------------------------------------------

let nextGeometryId = 0;

class TestGeometry {
  readonly id: string;

  version = 0;

  positions: Float32Array;

  normals: Float32Array | undefined;

  uvs: Float32Array | undefined;

  colors: Float32Array | undefined;

  indices: Uint16Array | undefined;

  mode: "triangles" | "lines" = "triangles";

  constructor(positions: Float32Array, indices?: Uint16Array, id?: string) {
    nextGeometryId += 1;
    // A fixed `id` keeps two rigs' transcripts comparable byte for byte —
    // the cache labels buffers with it, so a serial id would differ across
    // otherwise identical frames.
    this.id = id ?? `node-test-geometry-${String(nextGeometryId)}`;
    this.positions = positions;
    this.indices = indices;
  }

  get vertexCount(): number {
    return this.positions.length / 3;
  }

  get drawCount(): number {
    return this.indices === undefined
      ? this.positions.length / 3
      : this.indices.length;
  }

  get asGeometry(): ItemGeometry {
    return this as unknown as ItemGeometry;
  }
}

let nextTextureId = 0;

class TestTexture {
  readonly id: string;

  version = 0;

  readonly width = 2;

  readonly height = 2;

  data: Uint8Array | null = new Uint8Array(16);

  disposed = false;

  constructor() {
    nextTextureId += 1;
    this.id = `node-test-texture-${String(nextTextureId)}`;
  }

  dispose(): void {
    this.disposed = true;
    this.version += 1;
  }
}

let nextMaterialId = 0;

/** §57's node material, reduced to the surface the store reads. */
class TestNodeMaterial {
  readonly kind = "node";

  readonly id: string;

  graph: ShaderGraph;

  opacity?: number;

  transparent?: boolean;

  blendMode?: "normal" | "additive" | "multiply" | "screen";

  depthTest?: boolean;
  depthFunc?: "equal";

  depthWrite?: boolean;

  colorWrite?: boolean;

  stencil?: { func?: string; ref?: number; writeMask?: number };

  readonly uniforms = new Map<string, Float32Array>();

  readonly textures = new Map<string, unknown>();

  constructor(graph: ShaderGraph) {
    nextMaterialId += 1;
    this.id = `node-test-material-${String(nextMaterialId)}`;
    this.graph = graph;
  }

  getUniform(name: string): Float32Array {
    return this.uniforms.get(name) ?? new Float32Array(16);
  }

  getTexture(name: string): TestTexture | null {
    return (this.textures.get(name) as TestTexture | undefined) ?? null;
  }

  readonly storage = new Map<string, unknown>();

  getStorage(name: string): unknown {
    return this.storage.get(name) ?? null;
  }

  /** What `NodeMaterial` derives at construction. */
  get reflection(): ShaderReflection {
    return analyzeShaderGraph(this.graph).reflection;
  }

  get asMaterial(): WgpuNodeItemMaterial {
    return this as unknown as WgpuNodeItemMaterial;
  }
}

/** §57's `LitMaterial`, reduced to what the shaded arm reads. */
function litMaterial(): {
  kind: "lit";
  color: [number, number, number, number];
} {
  return { kind: "lit", color: [1, 1, 1, 1] };
}

/** §69's casting directional light — `collectSceneLights`' structural triple. */
class CastingLightNode extends Renderable {
  readonly isDirectionalLight = true;

  color: [number, number, number] = [1, 1, 1];

  intensity = 1;

  direction: [number, number, number] = [0, 0, -1];

  castShadow = true;

  shadow = { mapSize: 256, bias: 0.004, normalBias: 0.01 };

  constructor() {
    super(new TestGeometry(new Float32Array(0)).asGeometry, {
      color: [1, 1, 1, 1],
    } as unknown as ItemMaterial);
  }

  getWorldDirection(out: Vector3): Vector3 {
    return out.set(this.direction[0], this.direction[1], this.direction[2]);
  }

  computeShadowMatrix(out: Matrix4): Matrix4 {
    out.identity();
    return out;
  }
}

class TestCamera {
  readonly projectionMatrix = new Matrix4();

  readonly viewMatrix = new Matrix4();

  readonly transform = { worldMatrix: new Matrix4() };

  layers: number | undefined = undefined;

  updateViewMatrix(): void {
    // The double has nothing to derive.
  }

  get asCamera(): RenderCamera {
    return this as unknown as RenderCamera;
  }
}

function triangle(): TestGeometry {
  return new TestGeometry(
    new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0, 0.5, 0]),
  );
}

function texturedTriangle(): TestGeometry {
  const geometry = triangle();
  geometry.uvs = new Float32Array([0, 0, 1, 0, 0.5, 1]);
  return geometry;
}

function nodeRenderable(
  geometry: TestGeometry,
  material: TestNodeMaterial,
): Renderable<WgpuNodeItemMaterial> {
  return new Renderable<WgpuNodeItemMaterial>(
    geometry.asGeometry,
    material.asMaterial,
  );
}

function createView(overrides: Partial<RenderView> = {}): RenderView {
  return {
    id: "main",
    camera: new TestCamera().asCamera,
    x: 0,
    y: 0,
    width: 1,
    height: 1,
    normalized: true,
    ...overrides,
  };
}

interface Harness {
  readonly gpu: RecordingGpu;
  readonly renderer: WebgpuRenderer;
}

async function initialized(): Promise<Harness> {
  const gpu = createRecordingGpu();
  const renderer = new WebgpuRenderer();
  await withHostGpu(gpu.gpu, async () => {
    await renderer.initialize({ canvas: gpu.canvas });
  });
  renderer.resize(256, 256, 1);
  gpu.reset();
  return { gpu, renderer };
}

/** A store over a fresh recording device, plus the caches it composes. */
interface StoreHarness {
  readonly gpu: RecordingGpu;
  readonly device: GpuDevice;
  readonly store: WgpuNodePipelineStore;
  readonly geometries: WgpuGeometryCache;
  readonly textures: WgpuTextureCache;
  readonly renderTargets: WgpuRenderTargetCache;
  readonly pass: GpuRenderPassEncoder;
}

function createStore(
  features?: readonly string[],
  limits?: Readonly<Record<string, number>>,
): StoreHarness {
  const gpu = createRecordingGpu({ features, limits });
  const device = gpu.device;
  if (device === null) {
    throw new Error("the recording device double is always present");
  }
  const textures = new WgpuTextureCache(device);
  const renderTargets = new WgpuRenderTargetCache(
    device,
    () => textures.bindGroupLayout,
  );
  const geometries = new WgpuGeometryCache(device);
  const store = new WgpuNodePipelineStore({
    device,
    geometries,
    textures,
    renderTargets,
  });
  const pass = device
    .createCommandEncoder()
    .beginRenderPass({ colorAttachments: [] });
  gpu.reset();
  return { gpu, device, store, geometries, textures, renderTargets, pass };
}

function nodeItem(
  geometry: TestGeometry,
  material: TestNodeMaterial,
  overrides: Partial<{
    clip: unknown;
    worldMatrix: Matrix4;
  }> = {},
): RenderItem {
  return {
    kind: "node",
    geometry: geometry.asGeometry,
    material: material.asMaterial,
    worldMatrix: overrides.worldMatrix ?? new Matrix4(),
    castShadow: true,
    receiveShadow: true,
    layers: 0xffffffff,
    clip: overrides.clip ?? null,
  } as unknown as RenderItem;
}

/** The last `queue.writeBuffer` of the tape — the store's block upload. */
function lastUpload(gpu: RecordingGpu): number[] {
  const uploads = gpu.callsOf("queue.writeBuffer");
  const last = uploads[uploads.length - 1];
  if (last === undefined) {
    throw new Error("nothing was uploaded");
  }
  return last.args[2] as number[];
}

/** How many node texture groups the tape composed, told by their label. */
function nodeTextureGroups(gpu: RecordingGpu): number {
  return gpu
    .callsOf("device.createBindGroup")
    .filter(
      (call) =>
        (call.args[0] as { label?: string }).label === "fourJS:node-textures",
    ).length;
}

function frameState(
  overrides: Partial<WgpuNodeFrameState> = {},
): WgpuNodeFrameState {
  return {
    viewProjection: new Matrix4(),
    renderTime: 0,
    colorFormat: "bgra8unorm",
    depthFormat: "depth24plus",
    frameStencil: false,
    stencilReference: 0,
    activeTarget: null,
    statistics: null,
    lights: null,
    eyeX: 0,
    eyeY: 0,
    eyeZ: 0,
    ...overrides,
  };
}

let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  resetDevWarnings();
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  warn.mockRestore();
  clearRegisteredWebgpuNodeMaterialPipeline();
});

// ---------------------------------------------------------------------------
// Emission.
// ---------------------------------------------------------------------------

describe("emitShaderGraphWgsl — §33-deterministic WGSL", () => {
  it("uses the vertex-stage eye to author clip position before WebGPU depth conversion", () => {
    const graph: ShaderGraph = {
      domain: "surface",
      nodes: [
        { kind: "light", member: "cameraPosition" },
        { kind: "constant", type: "float", value: [1] },
        { kind: "compose", type: "vec4", parts: [0, 1] },
      ],
      color: 2,
      clipPosition: 2,
    };
    const vertex = emitShaderGraphWgsl(graph).code.split("@fragment")[0];
    expect(vertex).toContain(
      "let n0 : vec3<f32> = node.lights.cameraPosition.xyz;",
    );
    expect(vertex).toContain("let clip = n2;");
    expect(vertex).toContain(
      "vec4<f32>(clip.x, clip.y, (clip.z + clip.w) * 0.5, clip.w)",
    );
    expect(vertex).not.toContain("let clip = node.viewProjection");
  });
  it("retains exact unsigned words through signed and floating vector bitcasts", () => {
    const { code } = emitShaderGraphWgsl({
      domain: "screen",
      nodes: [
        {
          kind: "constant",
          type: "uvec4",
          value: [0x80000000, 0xbf800000, 0x3f800000, 0x40000000],
        },
        { kind: "bitcast", type: "ivec4", source: 0 },
        { kind: "bitcast", type: "vec4", source: 1 },
      ],
      color: 2,
    });
    expect(code).toContain(
      "vec4u(2147483648u, 3212836864u, 1065353216u, 1073741824u)",
    );
    expect(code).toContain("bitcast<vec4i>(n0)");
    expect(code).toContain("bitcast<vec4<f32>>(n1)");
  });

  it("emits the adjugate inverse for each square matrix size", () => {
    for (const type of ["mat2", "mat3", "mat4"] as const) {
      const { code } = emitShaderGraphWgsl({
        domain: "screen",
        nodes: [
          { kind: "uniform", name: "sourceMatrix", type },
          { kind: "unary", op: "inverse", source: 0 },
          { kind: "unary", op: "determinant", source: 1 },
          { kind: "compose", type: "vec4", parts: [2, 2, 2, 2] },
        ],
        color: 3,
      });
      expect(code).toContain("1.0 / determinant(n0)");
      expect(code).not.toContain("inverse(n0)");
    }
  });
  it("emits every operator spelling, splatting mixed min/max/step", () => {
    const emitted = emitShaderGraphWgsl(operatorGraph());
    expect(emitted.domain).toBe("surface");
    const code = emitted.code;
    expect(code).toContain("let n2 : f32 = (-n0);");
    expect(code).toContain("saturate(n1)");
    expect(code).toContain("sin(n2)");
    expect(code).toContain("length(n3)");
    expect(code).toContain("(n1 + n3)");
    // The splat spellings — GLSL's genType overloads, written out.
    expect(code).toContain("min(vec3<f32>(n0), n1)");
    expect(code).toContain("max(n1, vec3<f32>(n0))");
    expect(code).toContain("step(vec3<f32>(n0), n1)");
    expect(code).toContain("step(n1, n1)");
    expect(code).toContain("dot(n6, n7)");
    expect(code).toContain("n6.xy");
    expect(code).toContain("mix(n7, n8, n0)");
    expect(code).toContain("vec4<f32>(n15, n11)");
    expect(code).toContain("mix(n16, n17, n0)");
    // No uniforms, no textures, no time: block is the 144-byte prefix alone.
    expect(emitted.blockBytes).toBe(NODE_SURFACE_BLOCK_BASE_BYTES);
    expect(emitted.textureGroup).toBeNull();
    expect(emitted.vertexStreams).toEqual(["position"]);
  });

  it("declares the displaced graph's offset in the vertex stage with time", () => {
    const emitted = emitShaderGraphWgsl(displacedGraph());
    expect(emitted.usesTime).toBe(true);
    expect(emitted.uniformSlots).toBe(1);
    expect(emitted.blockBytes).toBe(NODE_SURFACE_BLOCK_BASE_BYTES + 16);
    expect(emitted.code).toContain("(position + n0)");
    // Time reads the params lane in both stages.
    expect(emitted.code).toContain("node.params.y");
    // The fragment multiplies §57 opacity in.
    expect(emitted.code).toContain("c.a * node.params.x");
  });

  it("routes surface samples unflipped and screen samples v-flipped", () => {
    const surface = emitShaderGraphWgsl(texturedGraph());
    expect(surface.code).toContain("textureSample(t_map, s_map, n0)");
    expect(surface.textureGroup).toBe(1);
    expect(surface.vertexStreams).toEqual(["position", "uv"]);
    const screen = emitShaderGraphWgsl(screenCopyGraph());
    expect(screen.code).toContain(
      "textureSample(t_source, s_source, vec2<f32>(n0.x, 1.0 - n0.y))",
    );
    expect(screen.textureGroup).toBe(0);
    expect(screen.vertexStreams).toEqual([]);
  });

  it("gives a block-less screen graph zero groups and no NodeUniforms", () => {
    const emitted = emitShaderGraphWgsl(screenConstantGraph());
    expect(emitted.blockBytes).toBe(0);
    expect(emitted.blockGroup).toBeNull();
    expect(emitted.textureGroup).toBeNull();
    expect(emitted.code).not.toContain("NodeUniforms");
    expect(emitted.code).not.toContain("v_uv");
  });

  it("puts a textured screen graph's block behind its textures at group 1", () => {
    const emitted = emitShaderGraphWgsl(screenGradedGraph());
    expect(emitted.blockGroup).toBe(1);
    expect(emitted.textureGroup).toBe(0);
    expect(emitted.blockBytes).toBe(NODE_SCREEN_BLOCK_BASE_BYTES + 16);
    expect(emitted.code).toContain("@group(1) @binding(0) var<uniform> node");
    // Screen time reads params.x — there is no opacity lane there.
    expect(emitted.code).toContain("node.params.x");
  });

  it("puts a texture-less screen block at group 0", () => {
    const emitted = emitShaderGraphWgsl({
      domain: "screen",
      nodes: [
        { kind: "time" },
        { kind: "compose", type: "vec4", parts: [0, 0, 0, 0] },
      ],
      color: 1,
    });
    expect(emitted.blockGroup).toBe(0);
    expect(emitted.textureGroup).toBeNull();
    expect(emitted.code).toContain("@group(0) @binding(0) var<uniform> node");
  });

  it("reads every uniform type back through its vec4 lanes", () => {
    const emitted = emitShaderGraphWgsl(uniformTypesGraph());
    const code = emitted.code;
    expect(code).toContain("node.u[0].x"); // float
    expect(code).toContain("node.u[1].xy"); // vec2
    expect(code).toContain("node.u[2].xyz"); // vec3
    expect(code).toContain("node.u[3]"); // vec4
    expect(code).toContain(
      "mat3x3<f32>(node.u[4].xyz, node.u[5].xyz, node.u[6].xyz)",
    );
    expect(code).toContain(
      "mat4x4<f32>(node.u[7], node.u[8], node.u[9], node.u[10])",
    );
    expect(emitted.uniformSlots).toBe(11);
  });

  it("evaluates a vertex-stage attribute and offset-only time in the vertex stage", () => {
    const emitted = emitShaderGraphWgsl({
      domain: "surface",
      nodes: [
        { kind: "attribute", name: "normal" },
        { kind: "time" },
        { kind: "binary", op: "multiply", left: 0, right: 1 },
        { kind: "constant", type: "vec4", value: [1, 0, 0, 1] },
      ],
      color: 3,
      positionOffset: 2,
    });
    // Time is reachable only from the displacement — `usesTime` still true.
    expect(emitted.usesTime).toBe(true);
    expect(emitted.vertexStreams).toEqual(["position", "normal"]);
    // The vertex stage reads the attribute bare and time off the params lane.
    expect(emitted.code).toContain("let n0 : vec3<f32> = normal;");
    expect(emitted.code).toContain("let n1 : f32 = node.params.y;");
    expect(emitted.code).toContain("(position + n2)");
  });

  it("is a pure function of the graph — same graph, same bytes", () => {
    expect(emitShaderGraphWgsl(operatorGraph()).code).toBe(
      emitShaderGraphWgsl(operatorGraph()).code,
    );
  });

  it("throws analyzeShaderGraph's RangeError for a malformed graph", () => {
    expect(() => emitShaderGraphWgsl(malformedGraph())).toThrow(RangeError);
  });
});

// ---------------------------------------------------------------------------
// The store.
// ---------------------------------------------------------------------------

describe("WgpuNodePipelineStore — programs and the frame buffer", () => {
  it("uses each material's authored uniform name for identical WGSL slots", () => {
    const { store, pass } = createStore();
    const graph = (name: string): ShaderGraph => ({
      domain: "surface",
      nodes: [{ kind: "uniform", name, type: "vec4" }],
      color: 0,
    });
    const a = graph("emissive"),
      b = graph("specular");
    expect(emitShaderGraphWgsl(a).code).toEqual(emitShaderGraphWgsl(b).code);
    const left = new TestNodeMaterial(a),
      right = new TestNodeMaterial(b);
    const readLeft = vi.spyOn(left, "getUniform"),
      readRight = vi.spyOn(right, "getUniform");
    const items = [nodeItem(triangle(), left), nodeItem(triangle(), right)];
    expect(store.beginFrame(items, 1)).toBe(true);
    for (const item of items) store.draw(pass, item as never, frameState());
    expect(readLeft).toHaveBeenCalledWith("emissive");
    expect(readRight).toHaveBeenCalledWith("specular");
    store.dispose();
  });

  it("shares one module across graph identity and graph structure", () => {
    const { gpu, store } = createStore();
    const graph = colorGraph();
    const items = [
      nodeItem(triangle(), new TestNodeMaterial(graph)),
      nodeItem(triangle(), new TestNodeMaterial(graph)),
      nodeItem(triangle(), new TestNodeMaterial(colorGraph())),
    ];
    expect(store.beginFrame(items, 1)).toBe(true);
    expect(store.programCount).toBe(1);
    expect(gpu.countOf("device.createShaderModule")).toBe(1);
    // A second frame compiles nothing further and reuses the buffer.
    gpu.reset();
    expect(store.beginFrame(items, 1)).toBe(true);
    expect(gpu.countOf("device.createShaderModule")).toBe(0);
    expect(gpu.countOf("device.createBuffer")).toBe(0);
  });

  it("releases program records whose graphs were collected, and only those", () => {
    const collected = new WeakSet<object>();
    class ControlledWeakRef {
      readonly #target: object;
      constructor(target: object) {
        this.#target = target;
      }
      deref(): object | undefined {
        return collected.has(this.#target) ? undefined : this.#target;
      }
    }
    vi.stubGlobal("WeakRef", ControlledWeakRef);
    try {
      const { gpu, store } = createStore();
      const kept = colorGraph([0.5, 0, 0, 1]);
      const keptItems = [nodeItem(triangle(), new TestNodeMaterial(kept))];
      expect(store.beginFrame(keptItems, 1)).toBe(true);
      const total = WGPU_NODE_PROGRAM_SLACK * 4;
      for (let index = 0; index < total; index += 1) {
        const graph = colorGraph([index + 1, 0, 0, 1]);
        const items = [nodeItem(triangle(), new TestNodeMaterial(graph))];
        expect(store.beginFrame(items, 1)).toBe(true);
        collected.add(graph);
      }
      expect(store.programCount).toBeLessThanOrEqual(
        WGPU_NODE_PROGRAM_SLACK + 2,
      );
      // The live graph still draws with the module it compiled.
      gpu.reset();
      expect(store.beginFrame(keptItems, 1)).toBe(true);
      expect(gpu.countOf("device.createShaderModule")).toBe(0);
      // A released source compiles again on demand.
      const again = [
        nodeItem(triangle(), new TestNodeMaterial(colorGraph([1, 0, 0, 1]))),
      ];
      expect(store.beginFrame(again, 1)).toBe(true);
      expect(gpu.countOf("device.createShaderModule")).toBe(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("latches a malformed graph null with one §85 warning", () => {
    const { store } = createStore();
    const material = new TestNodeMaterial(malformedGraph());
    const items = [nodeItem(triangle(), material)];
    expect(store.beginFrame(items, 1)).toBe(false);
    expect(store.beginFrame(items, 1)).toBe(false);
    expect(store.programCount).toBe(0);
    expect(warn).toHaveBeenCalledTimes(1);
    // The latched graph's draw is absence, not a throw.
    const { pass } = createStore();
    expect(
      store.draw(pass, nodeItem(triangle(), material) as never, frameState()),
    ).toBe(0);
  });

  it("counts only surface programs into the frame buffer", () => {
    const { store } = createStore();
    const items = [
      nodeItem(triangle(), new TestNodeMaterial(screenConstantGraph())),
    ];
    // A screen graph on a renderable sizes nothing and draws nothing.
    expect(store.beginFrame(items, 1)).toBe(false);
  });

  it("retains attribute snapshots across draws in a single command submission", () => {
    const { gpu, store, pass } = createStore();
    const graph: ShaderGraph = {
      domain: "surface",
      nodes: [
        { kind: "customAttribute", name: "tint", type: "vec4", rate: "vertex" },
      ],
      color: 0,
    };
    const makeSource = () => ({
      itemSize: 4,
      rate: "vertex",
      count: 3,
      version: 0,
      array: new Float32Array(12),
      toFloat32() {
        return this.array;
      },
    });
    let current = makeSource();
    const material = new TestNodeMaterial(graph),
      geometry = Object.assign(triangle(), { getAttribute: () => current });
    const item = nodeItem(geometry, material);
    const draw = () => {
      store.draw(pass, item as never, frameState());
      return gpu.callsOf("pass.setVertexBuffer").at(-1)?.args[1];
    };
    store.beginFrame([item], 1);
    const first = draw();
    current.version++;
    const second = draw();
    current = makeSource();
    const third = draw();
    expect(new Set([first, second, third]).size).toBe(3);
    expect(gpu.countOf("buffer.destroy")).toBe(0);
    store.endFrame();

    setShaderAttributeReferences(material.asMaterial, {
      tint: () => current as never,
    });
    store.beginFrame([item], 1);
    expect(gpu.countOf("buffer.destroy")).toBe(2);
    const original = draw();
    expect(draw()).toBe(original);
    current.version++;
    expect(draw()).not.toBe(original);
    store.endFrame();
    store.beginFrame([item], 1);
    current.version++;
    expect(draw()).toBe(original);
    setShaderAttributeReferences(material.asMaterial, {
      tint: () => null,
    });
    const calls = gpu.countOf("pass.draw");
    draw();
    expect(gpu.countOf("pass.draw")).toBe(calls);
    store.endFrame();
    setShaderAttributeReferences(material.asMaterial, null);
    for (let i = 0; i < 2; i++) {
      store.beginFrame([item], 1);
      draw();
      store.endFrame();
    }
    expect(gpu.countOf("buffer.destroy")).toBeGreaterThanOrEqual(4);
    store.dispose();
  });
  it("binds normalized vertex colors and per-instance offsets, updates and releases the named streams", () => {
    const { gpu, store, pass } = createStore();
    const graph: ShaderGraph = {
      domain: "surface",
      nodes: [
        { kind: "customAttribute", name: "tint", type: "vec4", rate: "vertex" },
        {
          kind: "customAttribute",
          name: "offset",
          type: "vec3",
          rate: "instance",
        },
      ],
      color: 0,
      positionOffset: 1,
    };
    const code = emitShaderGraphWgsl(graph).code;
    expect(code).toContain("input.attr_vertex_tint");
    expect(code).toContain("attr_instance_offset : vec3<f32>");
    expect(code).not.toContain("output.attr_instance_offset");
    const color = {
      itemSize: 4,
      rate: "vertex",
      count: 3,
      array: new Uint8Array(12),
      version: 0,
      toFloat32: vi.fn(() => new Float32Array(12).fill(0.5)),
    };
    const offset = {
      itemSize: 3,
      rate: "instance",
      count: 2,
      array: new Float32Array(6),
      version: 0,
      toFloat32: vi.fn(() => new Float32Array(6)),
    };
    const sources = new Map<string, typeof color | typeof offset>([
      ["tint", color],
      ["offset", offset],
    ]);
    const geometry = Object.assign(triangle(), {
      getAttribute: (name: string) => sources.get(name),
    });
    const item = nodeItem(geometry, new TestNodeMaterial(graph));
    item.drawStart = 1;
    item.drawCount = 2;
    const draw = () => {
      store.beginFrame([item], 1);
      store.draw(pass, item as never, frameState());
      store.endFrame();
    };
    draw();
    draw();
    expect(color.toFloat32).toHaveBeenCalledTimes(1);
    expect(offset.toFloat32).toHaveBeenCalledTimes(1);
    expect(gpu.callsOf("pass.draw")[0].args.slice(0, 3)).toEqual([2, 2, 1]);
    color.version++;
    draw();
    expect(color.toFloat32).toHaveBeenCalledTimes(2);
    sources.delete("offset");
    draw();
    expect(gpu.countOf("pass.draw")).toBe(3);
    expect(gpu.countOf("buffer.destroy")).toBe(1);
    store.dispose();
    expect(gpu.countOf("buffer.destroy")).toBe(3);
  });

  it("retains missing vertex-color storage across frames and retires it on source replacement", () => {
    const { gpu, store, pass } = createStore();
    const graph: ShaderGraph = {
      domain: "surface",
      nodes: [
        {
          kind: "customAttribute",
          name: "color1",
          type: "vec4",
          rate: "vertex",
          vertexColor: true,
        },
      ],
      color: 0,
    };
    expect(emitShaderGraphWgsl(graph).code).toContain(
      "input.attr_color_color1",
    );
    const color = {
      itemSize: 4,
      rate: "vertex",
      count: 3,
      array: new Float32Array(12),
      version: 0,
      toFloat32: () => new Float32Array(12),
    };
    let supplied = false;
    const geometry = Object.assign(triangle(), {
      getAttribute: () => (supplied ? color : undefined),
    });
    const item = nodeItem(geometry, new TestNodeMaterial(graph));
    const draw = () => {
      store.beginFrame([item], 1);
      store.draw(pass, item as never, frameState());
      store.endFrame();
    };
    try {
      draw();
      draw();
      expect(gpu.countOf("pass.draw")).toBe(2);
      expect(gpu.countOf("buffer.destroy")).toBe(0);
      supplied = true;
      draw();
      expect(gpu.countOf("pass.draw")).toBe(3);
      expect(gpu.countOf("buffer.destroy")).toBe(1);
    } finally {
      store.dispose();
    }
  });
  it("records one draw: pipeline, dynamic offset, streams, packed block", () => {
    const { gpu, store, pass } = createStore();
    const material = new TestNodeMaterial(displacedGraph());
    material.opacity = 0.5;
    material.uniforms.set("tint", new Float32Array([1, 2, 3, 4]));
    const item = nodeItem(triangle(), material);
    expect(store.beginFrame([item], 1)).toBe(true);
    gpu.reset();
    const state = frameState({ renderTime: 2.5 });
    const statistics = createRenderStatistics();
    state.statistics = statistics;
    store.draw(pass, item as never, state);
    // A second draw of the same frame lands at the next 256-byte stride.
    store.draw(pass, item as never, state);
    store.endFrame();
    expect(gpu.countOf("device.createRenderPipeline")).toBe(1);
    expect(gpu.countOf("pass.draw")).toBe(2);
    // Group 0 at dynamic offsets 0 and 256.
    const binds = gpu.callsOf("pass.setBindGroup");
    expect(binds[0].args[0]).toBe(0);
    expect(binds[0].args[2]).toEqual([0]);
    expect(binds[1].args[2]).toEqual([256]);
    // One vertex stream per draw: position (the graph reads no attribute).
    expect(gpu.countOf("pass.setVertexBuffer")).toBe(2);
    // The packed block: identity matrices, then params, then the tint lanes
    // (the geometry stream uploads share the entry point; the block is the
    // last write, enqueued by `endFrame` with the frame's exact float count).
    const uploads = gpu.callsOf("queue.writeBuffer");
    const upload = uploads[uploads.length - 1];
    expect(upload.args[4]).toBe(128); // two 256-byte strides, in floats
    const floats = upload.args[2] as number[];
    expect(floats[0]).toBe(1); // viewProjection[0][0]
    expect(floats[32]).toBe(0.5); // opacity
    expect(floats[33]).toBe(2.5); // render time
    expect(floats.slice(36, 40)).toEqual([1, 2, 3, 4]); // tint
    expect(floats[64]).toBe(1); // the second block's viewProjection[0][0]
    expect(statistics.drawCalls).toBe(2);
    expect(statistics.triangles).toBe(2);
  });

  it("defaults opacity to 1 and packs zero pad lanes deterministically", () => {
    const { gpu, store, pass } = createStore();
    const material = new TestNodeMaterial(colorGraph());
    const item = nodeItem(triangle(), material);
    store.beginFrame([item], 1);
    gpu.reset();
    store.draw(pass, item as never, frameState());
    store.endFrame();
    const uploads = gpu.callsOf("queue.writeBuffer");
    const upload = uploads[uploads.length - 1];
    const floats = upload.args[2] as number[];
    expect(floats[32]).toBe(1);
    expect(floats[34]).toBe(0);
    expect(floats[35]).toBe(0);
    // One stride's worth of floats is uploaded — the pad lanes included, all
    // written this frame (§33).
    expect(upload.args[4]).toBe(64);
    expect(floats.slice(36, 64)).toEqual(new Array<number>(28).fill(0));
  });

  it("packs matrix and narrow uniforms into padded vec4 lanes (§33)", () => {
    const { gpu, store, pass } = createStore();
    const material = new TestNodeMaterial(uniformTypesGraph());
    material.uniforms.set("gain", new Float32Array([5]));
    material.uniforms.set("offset", new Float32Array([1, 2]));
    material.uniforms.set("axis", new Float32Array([3, 4, 5]));
    material.uniforms.set("tint", new Float32Array([6, 7, 8, 9]));
    material.uniforms.set(
      "spin",
      new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9]),
    );
    material.uniforms.set(
      "warp",
      new Float32Array(Array.from({ length: 16 }, (_, i) => i + 1)),
    );
    const item = nodeItem(triangle(), material);
    store.beginFrame([item], 1);
    gpu.reset();
    store.draw(pass, item as never, frameState());
    store.endFrame();
    const floats = lastUpload(gpu);
    const lanes = floats.slice(36);
    expect(lanes.slice(0, 4)).toEqual([5, 0, 0, 0]); // float, zero-padded
    expect(lanes.slice(4, 8)).toEqual([1, 2, 0, 0]); // vec2
    expect(lanes.slice(8, 12)).toEqual([3, 4, 5, 0]); // vec3
    expect(lanes.slice(12, 16)).toEqual([6, 7, 8, 9]); // vec4
    // mat3: three columns, each padded with a written-zero w lane.
    expect(lanes.slice(16, 28)).toEqual([1, 2, 3, 0, 4, 5, 6, 0, 7, 8, 9, 0]);
    // mat4: copied whole.
    expect(lanes.slice(28, 44)).toEqual(
      Array.from({ length: 16 }, (_, i) => i + 1),
    );
  });

  it("binds the normal and colour streams a graph demands, in slot order", () => {
    const { gpu, store, pass } = createStore();
    const graph: ShaderGraph = {
      domain: "surface",
      nodes: [
        { kind: "attribute", name: "normal" },
        { kind: "attribute", name: "color" },
        { kind: "swizzle", source: 0, pattern: "x" },
        { kind: "binary", op: "multiply", left: 1, right: 2 },
      ],
      color: 3,
    };
    const geometry = triangle();
    geometry.normals = new Float32Array(9);
    geometry.colors = new Float32Array(12);
    const item = nodeItem(geometry, new TestNodeMaterial(graph));
    store.beginFrame([item], 1);
    gpu.reset();
    store.draw(pass, item as never, frameState());
    // position, normal, colour — three slots, fixed order.
    expect(gpu.countOf("pass.setVertexBuffer")).toBe(3);
    expect(gpu.countOf("pass.draw")).toBe(1);
    // The same graph on a geometry without normals skips with the warning.
    const bare = nodeItem(triangle(), new TestNodeMaterial(graph));
    store.beginFrame([bare], 1);
    gpu.reset();
    store.draw(pass, bare as never, frameState());
    expect(gpu.countOf("pass.draw")).toBe(0);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("skips a draw with nothing to draw — the empty geometry (§61)", () => {
    const { gpu, store, pass } = createStore();
    const item = nodeItem(
      new TestGeometry(new Float32Array(0)),
      new TestNodeMaterial(colorGraph()),
    );
    store.beginFrame([item], 1);
    gpu.reset();
    expect(store.draw(pass, item as never, frameState())).toBe(0);
    expect(gpu.countOf("pass.draw")).toBe(0);
  });

  it("defaults a transparent draw's blend mode to normal (§57)", () => {
    const { gpu, store, pass } = createStore();
    const material = new TestNodeMaterial(colorGraph());
    material.transparent = true;
    const item = nodeItem(triangle(), material);
    store.beginFrame([item], 1);
    gpu.reset();
    store.draw(pass, item as never, frameState());
    const descriptor = gpu.callsOf("device.createRenderPipeline")[0]
      .args[0] as {
      fragment: {
        targets: readonly { blend?: { color: { srcFactor: string } } }[];
      };
    };
    expect(descriptor.fragment.targets[0].blend?.color.srcFactor).toBe(
      "src-alpha",
    );
  });

  it.each([false, true])(
    "uses an unfilterable layout for float32 shader reads with device filtering=%s",
    (filterable) => {
      const { gpu, store, pass } = createStore(
        filterable ? ["float32-filterable"] : [],
      );
      const texture = new Texture({
        width: 1,
        height: 1,
        format: "rgba32float",
        data: Float32Array.of(1.00001, 2, 3, 1),
      });
      const material = new TestNodeMaterial(texturedGraph());
      material.textures.set("map", texture);
      const item = nodeItem(texturedTriangle(), material);
      const draw = () => {
        store.beginFrame([item], 1);
        gpu.reset();
        store.draw(pass, item as never, frameState());
        return gpu.countOf("pass.draw");
      };
      expect(draw()).toBe(filterable ? 1 : 0);
      material.graph = {
        domain: "surface",
        nodes: [
          { kind: "constant", type: "vec2", value: [0, 0] },
          { kind: "constant", type: "float", value: [0] },
          { kind: "texture", load: true, name: "map", uv: 0, level: 1 },
        ],
        color: 2,
      };
      expect(emitShaderGraphWgsl(material.graph).sampleTypes).toEqual([
        "unfilterable-float",
      ]);
      expect(draw()).toBe(1);
      texture.source = { ...texture.source, mipmaps: true };
      expect(draw()).toBe(filterable ? 1 : 0);
      texture.dispose();
      expect(draw()).toBe(0);
      store.dispose();
    },
  );
  it("rebuilds a material's texture group when its graph changes count", () => {
    const { gpu, store, pass } = createStore();
    const material = new TestNodeMaterial(texturedGraph());
    material.textures.set("map", new TestTexture());
    material.textures.set("detail", new TestTexture());
    const first = nodeItem(texturedTriangle(), material);
    store.beginFrame([first], 1);
    store.draw(pass, first as never, frameState());
    expect(nodeTextureGroups(gpu)).toBe(1);
    // The same material moves to a two-sampler graph: the cached group's
    // pair count no longer matches and the group re-composes.
    material.graph = {
      domain: "surface",
      nodes: [
        { kind: "attribute", name: "uv" },
        { kind: "texture", name: "map", uv: 0 },
        { kind: "texture", name: "detail", uv: 0 },
        { kind: "binary", op: "add", left: 1, right: 2 },
      ],
      color: 3,
    };
    const second = nodeItem(texturedTriangle(), material);
    store.beginFrame([second], 1);
    store.draw(pass, second as never, frameState());
    expect(nodeTextureGroups(gpu)).toBe(2);
  });

  it("rebinds an unchanged texture when a new graph samples it in the vertex stage", () => {
    const { gpu, store, pass } = createStore();
    const material = new TestNodeMaterial(texturedGraph());
    material.textures.set("map", new TestTexture());
    const geometry = texturedTriangle();
    const draw = () => {
      const item = nodeItem(geometry, material);
      store.beginFrame([item], 1);
      store.draw(pass, item as never, frameState());
    };
    draw();
    material.graph = {
      domain: "surface",
      nodes: [
        { kind: "attribute", name: "uv" },
        { kind: "constant", type: "float", value: [1] },
        { kind: "texture", name: "map", uv: 0, level: 1 },
        { kind: "swizzle", source: 2, pattern: "xyz" },
      ],
      color: 2,
      positionOffset: 3,
    };
    draw();
    draw();
    expect(nodeTextureGroups(gpu)).toBe(2);
    const layouts = gpu
      .callsOf("device.createBindGroupLayout")
      .map(
        (c) =>
          c.args[0] as { label?: string; entries: { visibility: number }[] },
      )
      .filter((d) => d.label === "fourJS:node-textures:1");
    expect(layouts.map((d) => d.entries.map((e) => e.visibility))).toEqual([
      [2, 2],
      [3, 3],
    ]);
  });

  it("draws indexed geometry through the index buffer", () => {
    const { gpu, store, pass } = createStore();
    const geometry = triangle();
    geometry.indices = new Uint16Array([0, 1, 2]);
    const item = nodeItem(geometry, new TestNodeMaterial(colorGraph()));
    store.beginFrame([item], 1);
    gpu.reset();
    store.draw(pass, item as never, frameState());
    expect(gpu.countOf("pass.setIndexBuffer")).toBe(1);
    expect(gpu.countOf("pass.drawIndexed")).toBe(1);
  });

  it("skips a draw whose graph reads a stream the geometry lacks", () => {
    const { gpu, store, pass } = createStore();
    const material = new TestNodeMaterial(texturedGraph());
    material.textures.set("map", new TestTexture());
    const item = nodeItem(triangle(), material); // no uv stream
    store.beginFrame([item], 1);
    gpu.reset();
    store.draw(pass, item as never, frameState());
    expect(gpu.countOf("pass.draw")).toBe(0);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain("vertex stream");
  });

  it("skips a draw whose sampler is unbound, warned once (§83)", () => {
    const { gpu, store, pass } = createStore();
    const material = new TestNodeMaterial(texturedGraph());
    const item = nodeItem(texturedTriangle(), material);
    store.beginFrame([item], 1);
    gpu.reset();
    store.draw(pass, item as never, frameState());
    store.draw(pass, item as never, frameState());
    expect(gpu.countOf("pass.draw")).toBe(0);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("skips a disposed texture and R-4's feedback loop", () => {
    const { gpu, store, pass } = createStore();
    const material = new TestNodeMaterial(texturedGraph());
    const texture = new TestTexture();
    texture.dispose();
    material.textures.set("map", texture);
    const item = nodeItem(texturedTriangle(), material);
    store.beginFrame([item], 1);
    store.draw(pass, item as never, frameState());
    expect(gpu.countOf("pass.draw")).toBe(0);

    // The feedback half: the material samples the very target being drawn.
    const target = new RenderTarget({ width: 4, height: 4 });
    material.textures.set("map", target.colorTexture);
    store.draw(pass, item as never, frameState({ activeTarget: target }));
    expect(gpu.countOf("pass.draw")).toBe(0);
    // Off the active target the same binding resolves and draws.
    store.draw(pass, item as never, frameState());
    expect(gpu.countOf("pass.draw")).toBe(1);
    // A disposed target's view refuses — absence again.
    target.dispose();
    store.draw(pass, item as never, frameState());
    expect(gpu.countOf("pass.draw")).toBe(1);
  });

  it("caches the texture bind group per material and rebuilds on change", () => {
    const { gpu, store, pass } = createStore();
    const material = new TestNodeMaterial(texturedGraph());
    const texture = new TestTexture();
    material.textures.set("map", texture);
    const item = nodeItem(texturedTriangle(), material);
    store.beginFrame([item], 1);
    store.draw(pass, item as never, frameState());
    expect(nodeTextureGroups(gpu)).toBe(1);
    store.draw(pass, item as never, frameState());
    // Steady state: no new group.
    expect(nodeTextureGroups(gpu)).toBe(1);
    // A version bump re-uploads the texture and re-composes the group.
    texture.version += 1;
    store.draw(pass, item as never, frameState());
    expect(nodeTextureGroups(gpu)).toBe(2);
  });

  it("resolves §67's clip over the material stencil, and mirrors the ref", () => {
    const { gpu, store, pass } = createStore();
    const material = new TestNodeMaterial(colorGraph());
    material.stencil = { func: "equal", ref: 3 };
    const clipped = nodeItem(triangle(), material, {
      clip: {
        maskPass: false,
        stencil: { func: "equal", ref: 2, writeMask: 0 },
      },
    });
    store.beginFrame([clipped], 2);
    gpu.reset();
    const reference = store.draw(
      pass,
      clipped as never,
      frameState({ frameStencil: true, depthFormat: "depth24plus-stencil8" }),
    );
    expect(reference).toBe(2);
    expect(gpu.callsOf("pass.setStencilReference")[0].args[0]).toBe(2);
    // Without a clip the material's own §57 stencil resolves.
    const plain = nodeItem(triangle(), material);
    const next = store.draw(
      pass,
      plain as never,
      frameState({
        frameStencil: true,
        depthFormat: "depth24plus-stencil8",
        stencilReference: 2,
      }),
    );
    expect(next).toBe(3);
    // With the frame's stencil off, neither reaches the pipeline.
    const off = store.draw(pass, plain as never, frameState());
    expect(off).toBe(0);
  });

  it("bakes §57 blend and depth state as pipeline identity, per state", () => {
    const { gpu, store, pass } = createStore();
    const material = new TestNodeMaterial(colorGraph());
    const item = nodeItem(triangle(), material);
    store.beginFrame([item], 1);
    gpu.reset();
    store.draw(pass, item as never, frameState());
    expect(gpu.countOf("device.createRenderPipeline")).toBe(1);
    // Same state: cache hit.
    store.draw(pass, item as never, frameState());
    expect(gpu.countOf("device.createRenderPipeline")).toBe(1);
    // A transparent draw is a second pipeline; a depthless pass a third.
    material.transparent = true;
    material.blendMode = "additive";
    material.depthTest = false;
    material.colorWrite = false;
    store.draw(pass, item as never, frameState());
    expect(gpu.countOf("device.createRenderPipeline")).toBe(2);
    store.draw(pass, item as never, frameState({ depthFormat: null }));
    expect(gpu.countOf("device.createRenderPipeline")).toBe(3);
    const descriptors = gpu.callsOf("device.createRenderPipeline");
    const second = descriptors[1].args[0] as {
      fragment: { targets: readonly { writeMask: number }[] };
      depthStencil?: { depthCompare: string };
    };
    expect(second.fragment.targets[0].writeMask).toBe(0);
    expect(second.depthStencil?.depthCompare).toBe("always");
    const third = descriptors[2].args[0] as { depthStencil?: object };
    expect(third.depthStencil).toBeUndefined();
    material.depthTest = true;
    material.depthFunc = "equal";
    store.draw(pass, item as never, frameState());
    expect(
      gpu.callsOf("device.createRenderPipeline").at(-1)?.args[0],
    ).toMatchObject({ depthStencil: { depthCompare: "equal" } });
  });

  it("regrows the shared buffer and rebuilds the dropped draw groups", () => {
    const { gpu, store, pass } = createStore();
    const material = new TestNodeMaterial(colorGraph());
    const one = [nodeItem(triangle(), material)];
    store.beginFrame(one, 1);
    store.draw(pass, one[0] as never, frameState());
    const groupsBefore = gpu.countOf("device.createBindGroup");
    // Ten items across two views outgrow the four-block floor.
    const many = Array.from({ length: 10 }, () =>
      nodeItem(triangle(), material),
    );
    store.beginFrame(many, 2);
    expect(gpu.countOf("buffer.destroy")).toBe(1);
    store.draw(pass, many[0] as never, frameState());
    // The group over the destroyed buffer was dropped and rebuilt.
    expect(gpu.countOf("device.createBindGroup")).toBe(groupsBefore + 1);
  });

  it("skips draw and endFrame without a beginFrame-sized buffer", () => {
    const { gpu, store, pass } = createStore();
    const item = nodeItem(triangle(), new TestNodeMaterial(colorGraph()));
    expect(store.draw(pass, item as never, frameState())).toBe(0);
    store.endFrame();
    expect(gpu.countOf("pass.draw")).toBe(0);
    expect(gpu.countOf("queue.writeBuffer")).toBe(0);
  });

  it("disposes idempotently, destroying its buffers on a live device", () => {
    const { gpu, store, pass } = createStore();
    const item = nodeItem(triangle(), new TestNodeMaterial(colorGraph()));
    store.beginFrame([item], 1);
    store.draw(pass, item as never, frameState());
    store.dispose();
    expect(store.disposed).toBe(true);
    expect(gpu.countOf("buffer.destroy")).toBe(1);
    store.dispose();
    expect(gpu.countOf("buffer.destroy")).toBe(1);
    // Terminal: everything answers absence.
    expect(store.beginFrame([item], 1)).toBe(false);
    expect(store.draw(pass, item as never, frameState())).toBe(0);
    store.endFrame();
  });

  it("forgets without destroying — the device-loss split", () => {
    const { gpu, store } = createStore();
    const item = nodeItem(triangle(), new TestNodeMaterial(colorGraph()));
    store.beginFrame([item], 1);
    gpu.reset();
    store.forget();
    expect(gpu.countOf("buffer.destroy")).toBe(0);
    expect(store.disposed).toBe(true);
    expect(store.programCount).toBe(0);
    // Dispose after forget destroys nothing either — the handles are gone.
    store.dispose();
    expect(gpu.countOf("buffer.destroy")).toBe(0);
  });
});

describe("WgpuNodePipelineStore — §70 graph effects", () => {
  function effectHarness(): StoreHarness & {
    readonly source: RenderTarget;
    readonly view: () => object;
  } {
    const harness = createStore();
    const source = new RenderTarget({ width: 8, height: 8 });
    return { ...harness, source, view: () => ({ swap: true }) };
  }

  it("uses a depth layout for sourceDepth and skips missing attachments", () => {
    const { store, gpu, source, view } = effectHarness();
    const depth = new RenderTarget({ width: 8, height: 8, depthTexture: true });
    const graph: ShaderGraph = {
      domain: "screen",
      nodes: [
        { kind: "attribute", name: "uv" },
        { kind: "texture", name: "sourceDepth", uv: 0 },
      ],
      color: 1,
    };
    const effect = { kind: "graph" as const, graph, sourceDepth: true };
    store.renderGraphEffect(effect, source, null, "bgra8unorm", view, 0, null);
    expect(gpu.countOf("pass.draw")).toBe(0);
    store.renderGraphEffect(
      effect,
      depth,
      null,
      "bgra8unorm",
      view,
      0,
      null,
      { x: 1, y: 2, width: 4, height: 3 },
      8,
    );
    expect(gpu.callsOf("pass.setViewport")[0]?.args).toEqual([
      1, 3, 4, 3, 0, 1,
    ]);
    expect(gpu.countOf("pass.draw")).toBe(1);
    expect(emitShaderGraphWgsl(graph, [], true).code).toContain(
      "texture_depth_2d",
    );
    expect(emitShaderGraphWgsl(graph).code).toContain("texture_2d<f32>");
  });
  it("packs pixel ratio independently of the screen UV transform and applies the density gate", () => {
    const graph = denseScreenSample();
    const shader = emitShaderGraphWgsl(graph);
    expect(shader.usesScreenDPR).toBe(true);
    expect(shader.code).toContain("node.params.w");
    expect(shader.code).toContain("if (n2 <= 0.0) { discard; }");
    const { gpu, store, source, view } = effectHarness();
    const effect = {
      kind: "graph",
      graph,
      uniforms: { rotate: [0, 1, -1, 0] },
    } as const;
    store.renderGraphEffect(
      effect,
      source,
      null,
      "rgba8unorm",
      view,
      0,
      null,
      undefined,
      480,
      640,
      undefined,
      2.5,
    );
    expect(Array.from(lastUpload(gpu)).slice(0, 8)).toEqual([
      0, 640, 480, 2.5, 0, 1, -1, 0,
    ]);
  });
  it("packs the viewport after all authored uniform lanes", () => {
    const graph: ShaderGraph = {
      domain: "screen",
      nodes: [
        { kind: "viewport" },
        { kind: "uniform", name: "factor", type: "float" },
        { kind: "binary", op: "multiply", left: 0, right: 1 },
      ],
      color: 2,
    };
    const { gpu, store, source, view } = effectHarness();
    const effect = { kind: "graph", graph, uniforms: { factor: 0.5 } } as const;
    store.renderGraphEffect(
      effect,
      source,
      null,
      "rgba8unorm",
      view,
      0,
      null,
      undefined,
      7,
      11,
    );
    expect(Array.from(lastUpload(gpu)).slice(4, 12)).toEqual([
      0.5, 0, 0, 0, 0, 0, 11, 7,
    ]);
    store.renderGraphEffect(
      effect,
      source,
      null,
      "rgba8unorm",
      view,
      0,
      null,
      { x: 1.1, y: 2.6, width: 4.2, height: 2 },
      7,
      11,
    );
    // renderGraphEffect takes destinationHeight then destinationWidth (7, 11).
    // Authored y rounds to 3; top-origin y' = 7 - 3 - 2 = 2. 2*3+2 != 7.
    expect(Array.from(lastUpload(gpu)).slice(8, 12)).toEqual([1, 2, 4, 2]);
  });
  it("packs the actual output size and uses builtin position directly for screen coordinates", () => {
    const graph: ShaderGraph = {
      domain: "screen",
      nodes: [
        { kind: "screenCoordinate" },
        { kind: "screenSize" },
        { kind: "compose", type: "vec4", parts: [0, 1] },
      ],
      color: 2,
    };
    const { gpu, store, source, view } = effectHarness();
    const emitted = emitShaderGraphWgsl(graph);
    expect(emitted.code).toContain("input.position.xy");
    expect(emitted.code).toContain("node.params.yz");
    store.renderGraphEffect(
      { kind: "graph", graph },
      source,
      null,
      "rgba8unorm",
      view,
      0,
      null,
      undefined,
      7,
      11,
    );
    expect(Array.from(lastUpload(gpu)).slice(0, 3)).toEqual([0, 11, 7]);
  });

  it("reuses packed WGSL while resolving the active screen graph's own uniform names", () => {
    const { gpu, store, source, view } = effectHarness();
    for (const [name, value] of [
      ["gain", 0.25],
      ["exposure", 0.75],
    ] as const) {
      const base = screenGradedGraph();
      const graph = {
        ...base,
        nodes: base.nodes.map((n) =>
          n.kind === "uniform" ? { ...n, name } : n,
        ),
      };
      store.renderGraphEffect(
        { kind: "graph", graph, uniforms: { [name]: value } },
        source,
        null,
        "bgra8unorm",
        view,
        0,
        null,
      );
      expect(lastUpload(gpu)[4]).toBe(value);
    }
    expect(gpu.countOf("device.createShaderModule")).toBe(1);
  });

  it("draws a graph effect: pipeline, source group, sorted uniforms, time", () => {
    const { gpu, store, source, view } = effectHarness();
    const statistics = createRenderStatistics();
    const effect = {
      kind: "graph",
      graph: screenGradedGraph(),
      uniforms: { gain: 0.5 },
    } as const;
    store.renderGraphEffect(
      effect,
      source,
      null,
      "bgra8unorm",
      view,
      1.25,
      statistics,
    );
    expect(gpu.countOf("device.createShaderModule")).toBe(1);
    expect(gpu.countOf("pass.draw")).toBe(1);
    expect(gpu.countOf("queue.submit")).toBe(1);
    expect(statistics.drawCalls).toBe(1);
    // The block: time in params.x, the gain lane after the prefix.
    const block = lastUpload(gpu);
    expect(block[0]).toBe(1.25);
    expect(block[4]).toBe(0.5);
    // A second call over the same pass object re-uses module, pipeline,
    // buffer and both groups — steady state allocates nothing — and the
    // block re-uploads with the frame's values.
    gpu.reset();
    store.renderGraphEffect(effect, source, null, "bgra8unorm", view, 2, null);
    expect(gpu.countOf("device.createShaderModule")).toBe(0);
    expect(gpu.countOf("device.createRenderPipeline")).toBe(0);
    expect(gpu.countOf("device.createBindGroup")).toBe(0);
    expect(lastUpload(gpu)[0]).toBe(2);
  });

  it("ignores a stray uniform name and accepts vector values (§61)", () => {
    const { gpu, store, source, view } = effectHarness();
    store.renderGraphEffect(
      {
        kind: "graph",
        graph: {
          domain: "screen",
          nodes: [
            { kind: "uniform", type: "vec3", name: "tint" },
            { kind: "constant", type: "float", value: [1] },
            { kind: "compose", type: "vec4", parts: [0, 1] },
          ],
          color: 2,
        },
        uniforms: { tint: [0.1, 0.2, 0.3], stray: 9 },
      },
      source,
      null,
      "rgba8unorm",
      view,
      0,
      null,
    );
    const block = lastUpload(gpu);
    expect(block.slice(4, 7)).toEqual([
      Math.fround(0.1),
      Math.fround(0.2),
      Math.fround(0.3),
    ]);
  });

  it("binds extra declared inputs and refuses their feedback loop", () => {
    const { gpu, store, source, view } = effectHarness();
    const extra = new RenderTarget({ width: 8, height: 8 });
    const graph: ShaderGraph = {
      domain: "screen",
      nodes: [
        { kind: "attribute", name: "uv" },
        { kind: "texture", name: "source", uv: 0 },
        { kind: "texture", name: "bloom", uv: 0 },
        { kind: "binary", op: "add", left: 1, right: 2 },
      ],
      color: 3,
    };
    store.renderGraphEffect(
      { kind: "graph", graph, textures: { bloom: extra.colorTexture } },
      source,
      null,
      "rgba8unorm",
      view,
      0,
      null,
    );
    expect(gpu.countOf("pass.draw")).toBe(1);
    gpu.reset();
    // The extra input *is* the destination: R-4's feedback, skipped whole.
    store.renderGraphEffect(
      { kind: "graph", graph, textures: { bloom: extra.colorTexture } },
      source,
      extra,
      "rgba8unorm",
      view,
      0,
      null,
    );
    expect(gpu.countOf("pass.draw")).toBe(0);
    // An undeclared input: skipped.
    store.renderGraphEffect(
      { kind: "graph", graph },
      source,
      null,
      "rgba8unorm",
      view,
      0,
      null,
    );
    expect(gpu.countOf("pass.draw")).toBe(0);
  });

  it("skips a disposed source, a surface graph, and a block-less copy binds no block", () => {
    const { gpu, store, source, view } = effectHarness();
    // A surface-domain graph handed to the effect path: absence.
    store.renderGraphEffect(
      { kind: "graph", graph: colorGraph() },
      source,
      null,
      "rgba8unorm",
      view,
      0,
      null,
    );
    expect(gpu.countOf("pass.draw")).toBe(0);
    // The block-less copy graph draws with zero uniform traffic.
    gpu.reset();
    store.renderGraphEffect(
      { kind: "graph", graph: screenCopyGraph() },
      source,
      null,
      "rgba8unorm",
      view,
      0,
      null,
    );
    expect(gpu.countOf("pass.draw")).toBe(1);
    expect(gpu.countOf("queue.writeBuffer")).toBe(0);
    // A disposed source refuses.
    gpu.reset();
    source.dispose();
    store.renderGraphEffect(
      { kind: "graph", graph: screenCopyGraph() },
      source,
      null,
      "rgba8unorm",
      view,
      0,
      null,
    );
    expect(gpu.countOf("pass.draw")).toBe(0);
    // And a disposed store draws nothing at all.
    store.dispose();
    store.renderGraphEffect(
      { kind: "graph", graph: screenConstantGraph() },
      source,
      null,
      "rgba8unorm",
      view,
      0,
      null,
    );
    expect(gpu.countOf("pass.draw")).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// The registration slot.
// ---------------------------------------------------------------------------

describe("registerWebgpuNodeMaterialPipeline", () => {
  it("fills the slot with a factory whose create() compiles nothing", () => {
    expect(resolveWebgpuNodeMaterialPipelineFactory()).toBeNull();
    registerWebgpuNodeMaterialPipeline();
    const factory = resolveWebgpuNodeMaterialPipelineFactory();
    expect(factory).not.toBeNull();
    const { gpu, device, geometries, textures, renderTargets } = createStore();
    gpu.reset();
    const store = factory?.create({
      device,
      geometries,
      textures,
      renderTargets,
    });
    expect(store).toBeInstanceOf(WgpuNodePipelineStore);
    expect(gpu.calls).toHaveLength(0);
    // Idempotent.
    registerWebgpuNodeMaterialPipeline();
    expect(resolveWebgpuNodeMaterialPipelineFactory()).not.toBeNull();
  });

  it("clears back to null for the unregistered-path tests", () => {
    registerWebgpuNodeMaterialPipeline();
    clearRegisteredWebgpuNodeMaterialPipeline();
    expect(resolveWebgpuNodeMaterialPipelineFactory()).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// The renderer's node arm.
// ---------------------------------------------------------------------------

describe("WebgpuRenderer — the §60 node arm (WP-R1.9)", () => {
  /** A plain unlit triangle whose transcript labels are rig-independent. */
  function plainScene(): Renderable {
    return new Renderable(
      new TestGeometry(
        new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0, 0.5, 0]),
        undefined,
        "shared-plain-triangle",
      ).asGeometry,
      { color: [1, 1, 1, 1] } as unknown as ItemMaterial,
    );
  }

  it("keeps a nodeless frame byte-identical, registered or not", async () => {
    const nodeless = async (): Promise<string[]> => {
      const { gpu, renderer } = await initialized();
      renderer.render(plainScene(), [createView()]);
      const transcript = gpu.transcript();
      renderer.dispose();
      return transcript;
    };
    clearRegisteredWebgpuNodeMaterialPipeline();
    const before = await nodeless();
    registerWebgpuNodeMaterialPipeline();
    const after = await nodeless();
    expect(after).toEqual(before);
  });

  it("skips an unregistered node item — {scene} ≡ {scene + node item}", async () => {
    clearRegisteredWebgpuNodeMaterialPipeline();
    const bare = await initialized();
    bare.renderer.render(plainScene(), [createView()]);
    const withoutNode = bare.gpu.transcript();

    const rig = await initialized();
    const scene = plainScene();
    scene.add(nodeRenderable(triangle(), new TestNodeMaterial(colorGraph())));
    rig.renderer.render(scene, [createView()]);
    expect(rig.gpu.transcript()).toEqual(withoutNode);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain(
      "registerWebgpuNodeMaterialPipeline",
    );
  });

  it("draws a registered node item and uploads its block once per frame", async () => {
    registerWebgpuNodeMaterialPipeline();
    const { gpu, renderer } = await initialized();
    const statistics = createRenderStatistics();
    renderer.statistics = statistics;
    renderer.renderTime = 3.5;
    const material = new TestNodeMaterial(displacedGraph());
    material.uniforms.set("tint", new Float32Array([9, 8, 7, 6]));
    const scene = nodeRenderable(triangle(), material);
    renderer.render(scene, [createView()]);
    // One node module, one node pipeline, one draw beside the clear draw.
    expect(gpu.countOf("device.createShaderModule")).toBe(2); // clear + node
    expect(gpu.countOf("pass.draw")).toBe(2);
    expect(statistics.drawCalls).toBe(1);
    // The store's upload is the last before submit and carries the block.
    const uploads = gpu.callsOf("queue.writeBuffer");
    const block = uploads[uploads.length - 1].args[2] as number[];
    expect(block[33]).toBe(3.5); // §9 render time
    expect(block.slice(36, 40)).toEqual([9, 8, 7, 6]);
    // A second frame compiles nothing and draws again.
    gpu.reset();
    renderer.render(scene, [createView()]);
    expect(gpu.countOf("device.createShaderModule")).toBe(0);
    expect(gpu.countOf("pass.draw")).toBe(2);
    renderer.dispose();
  });

  it("selects the stencil format for a node material's §57 stencil only when registered", async () => {
    const stencilScene = (): Renderable<WgpuNodeItemMaterial> => {
      const material = new TestNodeMaterial(colorGraph());
      material.stencil = { func: "always", ref: 1, writeMask: 0xff };
      return nodeRenderable(triangle(), material);
    };
    clearRegisteredWebgpuNodeMaterialPipeline();
    const unregistered = await initialized();
    unregistered.renderer.render(stencilScene(), [createView()]);
    const plainDepth = unregistered.gpu
      .callsOf("device.createTexture")
      .map((call) => (call.args[0] as { format: string }).format);
    expect(plainDepth).toContain("depth24plus");
    expect(plainDepth).not.toContain("depth24plus-stencil8");

    registerWebgpuNodeMaterialPipeline();
    const registered = await initialized();
    registered.renderer.render(stencilScene(), [createView()]);
    const stencilDepth = registered.gpu
      .callsOf("device.createTexture")
      .map((call) => (call.args[0] as { format: string }).format);
    expect(stencilDepth).toContain("depth24plus-stencil8");
  });

  it("bails the frame on a reentrant dispose inside a graph accessor", async () => {
    registerWebgpuNodeMaterialPipeline();
    const { gpu, renderer } = await initialized();
    const material = new TestNodeMaterial(colorGraph());
    Object.defineProperty(material, "graph", {
      get: () => {
        renderer.dispose();
        return colorGraph();
      },
    });
    const scene = nodeRenderable(triangle(), material);
    renderer.render(scene, [createView()]);
    expect(gpu.countOf("queue.submit")).toBe(0);
    expect(renderer.disposed).toBe(true);
  });

  it("submits one render pass for multiple graph outputs and caches each ordered set of formats", async () => {
    registerWebgpuNodeMaterialPipeline();
    const { gpu, renderer } = await initialized();
    const source = new RenderTarget({ width: 4, height: 1 }),
      target = new RenderTarget({ width: 4, height: 1 }),
      tag = new RenderTarget({ width: 4, height: 1 }),
      floating = new RenderTarget({
        width: 4,
        height: 1,
        format: "rgba16float",
      });
    const graph: ShaderGraph = {
      domain: "screen",
      nodes: [
        { kind: "constant", type: "vec4", value: [1, 0, 0, 1] },
        { kind: "constant", type: "vec4", value: [0, 1, 0, 1] },
      ],
      color: 0,
      attachments: { tag: 1 },
    };
    const pass = {
      kind: "effect",
      source: source.colorTexture,
      target,
      attachments: { tag },
      effect: { kind: "graph", graph },
    } as const;
    try {
      gpu.reset();
      renderer.renderEffect(pass);
      renderer.renderEffect({ ...pass, attachments: { tag: floating } });
      renderer.renderEffect(pass);
      expect(gpu.countOf("pass.draw")).toBe(3);
      expect(gpu.countOf("device.createRenderPipeline")).toBe(2);
      renderer.renderEffect({ ...pass, attachments: { tag: source } });
      expect(gpu.countOf("pass.draw")).toBe(3);
    } finally {
      source.dispose();
      target.dispose();
      tag.dispose();
      floating.dispose();
      renderer.dispose();
    }
  });

  it("routes a §70 graph effect through the store, and skips unregistered", async () => {
    clearRegisteredWebgpuNodeMaterialPipeline();
    const { gpu, renderer } = await initialized();
    const source = new RenderTarget({ width: 8, height: 8 });
    const pass = {
      kind: "effect",
      source: source.colorTexture,
      effect: {
        kind: "graph",
        graph: screenGradedGraph(),
        uniforms: { gain: 0.5 },
      },
    } as never;
    renderer.renderEffect(pass);
    expect(gpu.countOf("pass.draw")).toBe(0);
    expect(warn).toHaveBeenCalledTimes(1);

    registerWebgpuNodeMaterialPipeline();
    renderer.renderTime = 0.75;
    gpu.reset();
    renderer.renderEffect(pass);
    expect(gpu.countOf("pass.draw")).toBe(1);
    expect(gpu.countOf("queue.submit")).toBe(1);
    const uploads = gpu.callsOf("queue.writeBuffer");
    const block = uploads[uploads.length - 1].args[2] as number[];
    expect(block[0]).toBe(0.75);
    expect(block[4]).toBe(0.5);
    // Into a target: the destination record's view, its format, no swap-chain
    // texture acquired.
    const destination = new RenderTarget({ width: 8, height: 8 });
    gpu.reset();
    renderer.renderEffect({
      ...(pass as object),
      target: destination,
    } as never);
    expect(gpu.countOf("context.getCurrentTexture")).toBe(0);
    expect(gpu.countOf("pass.draw")).toBe(1);
    // A disposed destination skips.
    destination.dispose();
    gpu.reset();
    renderer.renderEffect({
      ...(pass as object),
      target: destination,
    } as never);
    expect(gpu.countOf("pass.draw")).toBe(0);
    renderer.dispose();
  });

  it("casts an undisplaced node item into §69's map, and not a displaced one", async () => {
    registerWebgpuNodeMaterialPipeline();
    const { gpu, renderer } = await initialized();
    const root = new Renderable(
      new TestGeometry(new Float32Array(0)).asGeometry,
      { color: [1, 1, 1, 1] } as unknown as ItemMaterial,
    );
    root.add(new CastingLightNode());
    // A lit receiver makes the frame shadowed; two node casters split on the
    // GL rule: the undisplaced one casts, the displacing one is excluded.
    root.add(
      new Renderable(
        triangle().asGeometry,
        litMaterial() as unknown as ItemMaterial,
      ),
    );
    root.add(nodeRenderable(triangle(), new TestNodeMaterial(colorGraph())));
    root.add(
      nodeRenderable(triangle(), new TestNodeMaterial(displacedGraph())),
    );
    renderer.render(root, [createView()]);
    // The shadow pass is the frame's first render pass; its draws are the
    // calls before the first `pass.end`.
    const names = gpu.calls.map((call) => call.name);
    const shadowEnd = names.indexOf("pass.end");
    const casterDraws = names
      .slice(0, shadowEnd)
      .filter((name) => name === "pass.draw" || name === "pass.drawIndexed");
    // The lit receiver plus the undisplaced node caster — not the displaced.
    expect(casterDraws).toHaveLength(2);
    renderer.dispose();
  });

  it("drops the store on device loss and disposes it with the renderer", async () => {
    registerWebgpuNodeMaterialPipeline();
    const first = await initialized();
    first.renderer.render(
      nodeRenderable(triangle(), new TestNodeMaterial(colorGraph())),
      [createView()],
    );
    first.gpu.reset();
    first.gpu.loseDevice();
    await Promise.resolve();
    await Promise.resolve();
    expect(first.renderer.deviceLost).toBe(true);
    // The node buffer was dropped, never destroyed — it died with the device.
    expect(first.gpu.countOf("buffer.destroy")).toBe(0);
    first.renderer.dispose();
    expect(first.gpu.countOf("buffer.destroy")).toBe(0);

    const second = await initialized();
    second.renderer.render(
      nodeRenderable(triangle(), new TestNodeMaterial(colorGraph())),
      [createView()],
    );
    second.gpu.reset();
    second.renderer.dispose();
    // A live-device dispose destroys the node buffer with the others.
    expect(second.gpu.countOf("buffer.destroy")).toBeGreaterThan(0);
  });
});

describe("frameWantsStencil — the node clause (WP-R1.9)", () => {
  it("scans node materials exactly when asked to", () => {
    const material = new TestNodeMaterial(colorGraph());
    material.stencil = { func: "always" };
    const items = [nodeItem(triangle(), material)];
    expect(frameWantsStencil(items)).toBe(false);
    expect(frameWantsStencil(items, true)).toBe(true);
    const plain = [nodeItem(triangle(), new TestNodeMaterial(colorGraph()))];
    expect(frameWantsStencil(plain, true)).toBe(false);
  });
});

it("maps each WGSL node statement back to its graph ID and stage", () => {
  const emitted = emitShaderGraphWgsl(displacedGraph());
  expect(
    emitted.sourceMap.some((location) => location.stage === "vertex"),
  ).toBe(true);
  expect(
    emitted.sourceMap.some((location) => location.stage === "fragment"),
  ).toBe(true);
  for (const location of emitted.sourceMap) {
    expect(emitted.code.split("\n")[location.line - 1]).toContain(
      `let n${String(location.nodeId)} :`,
    );
  }
});

it("retains asynchronous WebGPU compiler diagnostics with node provenance", async () => {
  const { device, store } = createStore();
  const graph = colorGraph();
  const emitted = emitShaderGraphWgsl(graph);
  const location = emitted.sourceMap[0];
  device.createShaderModule = () => ({
    getCompilationInfo: () =>
      Promise.resolve({
        messages: [
          { type: "warning", message: "warning", lineNum: 1, linePos: 1 },
          {
            type: "error",
            message: "bad local",
            lineNum: location.line,
            linePos: location.column,
          },
          { type: "error", message: "bad global", lineNum: 999, linePos: 1 },
        ],
      }),
  });
  store.beginFrame([nodeItem(triangle(), new TestNodeMaterial(graph))], 1);
  await vi.waitFor(() => expect(store.compilationErrors).toHaveLength(1));
  const context = store.compilationErrors[0].context;
  expect(context).toMatchObject({
    source: expect.stringContaining("fn applySceneFog"),
    sourceMap: emitted.sourceMap,
    messages: [{ node: location }, { node: undefined }],
  });
  store.dispose();
});

it("retains only the newest compiler diagnostics when content keeps failing", async () => {
  const { device, store } = createStore();
  device.createShaderModule = () => ({
    getCompilationInfo: () =>
      Promise.resolve({
        messages: [{ type: "error", message: "bad", lineNum: 1, linePos: 1 }],
      }),
  });
  const total = MAXIMUM_RETAINED_COMPILATION_ERRORS + 8;
  const materials = [];
  for (let index = 0; index < total; index += 1) {
    const material = new TestNodeMaterial(colorGraph([index, 0, 0, 1]));
    materials.push(material);
    store.beginFrame([nodeItem(triangle(), material)], 1);
  }
  await vi.waitFor(() =>
    expect(store.compilationErrors).toHaveLength(
      MAXIMUM_RETAINED_COMPILATION_ERRORS,
    ),
  );
  await Promise.resolve();
  expect(store.compilationErrors).toHaveLength(
    MAXIMUM_RETAINED_COMPILATION_ERRORS,
  );
  // The newest failure is the one kept.
  expect(
    (store.compilationErrors.at(-1)?.context as { source: string }).source,
  ).toContain(String(total - 1));
  store.dispose();
});

it("ignores successful and late disposed WebGPU compilation reports", async () => {
  const { device, store } = createStore();
  const getCompilationInfo = vi.fn(() => Promise.resolve({ messages: [] }));
  device.createShaderModule = () => ({ getCompilationInfo });
  store.beginFrame(
    [nodeItem(triangle(), new TestNodeMaterial(colorGraph()))],
    1,
  );
  await vi.waitFor(() => expect(getCompilationInfo).toHaveBeenCalled());
  expect(store.compilationErrors).toEqual([]);
  const second = createStore();
  second.device.createShaderModule = () => ({
    getCompilationInfo: () =>
      Promise.resolve({
        messages: [{ type: "error", message: "late", lineNum: 1, linePos: 1 }],
      }),
  });
  second.store.beginFrame(
    [nodeItem(triangle(), new TestNodeMaterial(colorGraph()))],
    1,
  );
  second.store.dispose();
  await new Promise<void>((resolve) => {
    queueMicrotask(resolve);
  });
  expect(second.store.compilationErrors).toEqual([]);
  store.dispose();
});

it("contains rejected WebGPU diagnostic requests without an unhandled rejection", async () => {
  const { device, store } = createStore();
  device.createShaderModule = () => ({
    getCompilationInfo: () => Promise.reject(new Error("device lost")),
  });
  store.beginFrame(
    [nodeItem(triangle(), new TestNodeMaterial(colorGraph()))],
    1,
  );
  await vi.waitFor(() => expect(store.compilationErrors).toHaveLength(1));
  expect(store.compilationErrors[0].message).toContain("retrieve");
  expect(store.compilationErrors[0].cause).toHaveProperty(
    "message",
    "device lost",
  );
  store.dispose();
});

// ---------------------------------------------------------------------------
// RFC 0001 addendum (accepted 2026-11-04): storage, defines, lights.
// ---------------------------------------------------------------------------

function storageGraph(withTexture = false): ShaderGraph {
  return {
    domain: "surface",
    nodes: [
      { kind: "time" },
      { kind: "storage", name: "pal", type: "vec4", count: 8, index: 0 },
      { kind: "storage", name: "w", type: "vec2", count: 3, index: 0 },
      { kind: "storage", name: "k", type: "float", count: 1, index: 0 },
      { kind: "compose", type: "vec4", parts: [2, 3, 3] },
      { kind: "binary", op: "add", left: 1, right: 4 },
      ...(withTexture
        ? ([
            { kind: "attribute", name: "uv" },
            { kind: "texture", name: "map", uv: 6 },
            { kind: "binary", op: "add", left: 5, right: 7 },
          ] as const)
        : []),
    ],
    color: withTexture ? 8 : 5,
  };
}

function withDirectionalShadow(base: ShaderGraph, lightIndex = 0): ShaderGraph {
  const i = base.nodes.length;
  return {
    domain: "surface",
    nodes: [
      ...base.nodes,
      { kind: "attribute", name: "position" },
      { kind: "constant", type: "vec3", value: [0, 0, 1] },
      { kind: "directionalShadow", position: i, normal: i + 1, lightIndex },
      { kind: "compose", type: "vec4", parts: [i + 2, i + 2, i + 2, i + 2] },
      { kind: "binary", op: "multiply", left: base.color, right: i + 3 },
    ],
    color: i + 4,
  };
}

it("selects secondary shadowed suns from live packed directional entries", () => {
  const graph = withDirectionalShadow(colorGraph(), 2);
  expect(emitShaderGraphWgsl(graph).code).toContain("selectedSun(2,");
  expect(
    emitShaderGraphWgsl(graph, undefined, false, false).code,
  ).not.toContain("selectedSun");
});
it("places the native comparison atlas after all authored texture and storage groups", () => {
  for (const [base, group] of [
    [colorGraph(), 1],
    [texturedGraph(), 2],
    [storageGraph(), 2],
    [storageGraph(true), 3],
  ] as const) {
    const graph = withDirectionalShadow(base);
    const shader = emitShaderGraphWgsl(graph);
    expect(shader.shadowGroup).toBe(group);
    expect(shader.code).toContain(
      `@group(${group}) @binding(0) var<uniform> lights : ShadowLightUniforms;`,
    );
    const neutral = emitShaderGraphWgsl(graph, undefined, false, false);
    expect(neutral.shadowGroup).toBeUndefined();
    expect(neutral.code).not.toContain("shadowMap");
  }
});

it("reuses shadowed and neutral variants and offsets native shadow lighting per viewport", () => {
  const { gpu, store, pass } = createStore();
  const material = new TestNodeMaterial(withDirectionalShadow(colorGraph()));
  const item = nodeItem(triangle(), material);
  const group = {};
  store.beginFrame([item], 3);
  store.draw(pass, item as never, frameState());
  expect(store.programCount).toBe(1);
  for (const offset of [0, 2048]) {
    gpu.reset();
    store.draw(
      pass,
      item as never,
      frameState({ shadowGroup: group, lightOffset: offset }),
    );
    expect(gpu.callsOf("pass.setBindGroup").at(-1)?.args).toEqual([
      1,
      group,
      [offset],
    ]);
    expect(store.programCount).toBe(2);
  }
  store.dispose();
});

function lightGraph(): ShaderGraph {
  return {
    domain: "surface",
    nodes: [
      { kind: "light", member: "ambient" },
      { kind: "light", member: "directionalDirection" },
      { kind: "light", member: "directionalColor" },
      { kind: "light", member: "cameraPosition" },
      { kind: "light", member: "punctualCount" },
      { kind: "time" },
      { kind: "light", member: "punctualPosition", index: 5 },
      { kind: "light", member: "punctualColor", index: 5 },
      { kind: "light", member: "punctualDirection", index: 5 },
      { kind: "light", member: "punctualParams", index: 5 },
      { kind: "binary", op: "add", left: 0, right: 1 },
      { kind: "binary", op: "add", left: 10, right: 2 },
      { kind: "binary", op: "add", left: 11, right: 3 },
      { kind: "binary", op: "add", left: 12, right: 6 },
      { kind: "binary", op: "add", left: 13, right: 7 },
      { kind: "binary", op: "add", left: 14, right: 8 },
      { kind: "compose", type: "vec4", parts: [15, 4] },
      { kind: "binary", op: "add", left: 16, right: 9 },
      { kind: "light", member: "punctualDecay", index: 5 },
      { kind: "binary", op: "add", left: 17, right: 18 },
    ],
    color: 19,
  };
}

class TestStorage {
  version = 1;

  disposed = false;

  readonly data: Float32Array;

  constructor(
    readonly type: string,
    readonly count: number,
  ) {
    this.data = new Float32Array(count * 4);
    this.data[0] = 7;
  }
}

describe("storage nodes in the WGSL store (§82)", () => {
  function staged(
    stage: "vertex" | "fragment" | "both",
    count = 3,
  ): ShaderGraph {
    return {
      domain: "surface",
      nodes: [
        { kind: "constant", type: "float", value: [0] },
        { kind: "storage", name: "values", type: "vec4", index: 0, count },
        { kind: "constant", type: "vec4", value: [1, 0, 0, 1] },
        { kind: "storage", name: "values", type: "vec4", index: 0, count },
        { kind: "swizzle", source: 3, pattern: "xyz" },
      ],
      color: stage === "vertex" ? 2 : 1,
      ...(stage !== "fragment" && { positionOffset: 4 }),
    };
  }
  it("keys read-only layouts and cached material groups by live stages and buffer range", () => {
    const { gpu, store, pass } = createStore();
    const material = new TestNodeMaterial(staged("fragment"));
    material.storage.set("values", new TestStorage("vec4", 9));
    const item = nodeItem(triangle(), material);
    for (const [stage, count] of [
      ["fragment", 3],
      ["vertex", 3],
      ["both", 3],
      ["both", 3],
      ["both", 4],
    ] as const) {
      material.graph = staged(stage, count);
      store.beginFrame([item], 1);
      store.draw(pass, item as never, frameState());
    }
    const layouts = gpu
      .callsOf("device.createBindGroupLayout")
      .map(
        (c) =>
          c.args[0] as { label: string; entries: { visibility: number }[] },
      )
      .filter((d) => d.label.startsWith("fourJS:node-storage:"));
    expect(layouts.map((d) => d.entries.map((e) => e.visibility))).toEqual([
      [2],
      [1],
      [3],
    ]);
    const groups = gpu
      .callsOf("device.createBindGroup")
      .map(
        (c) =>
          c.args[0] as {
            label: string;
            entries: { resource: { size: number } }[];
          },
      )
      .filter((d) => d.label === "fourJS:node-storage");
    expect(groups.map((d) => d.entries[0].resource.size)).toEqual([
      48, 48, 48, 64,
    ]);
    store.dispose();
  });
  it("skips stages or binding ranges beyond device limits before creating storage layouts", () => {
    const { gpu, store, pass } = createStore(undefined, {
      maxStorageBuffersInVertexStage: 0,
      maxStorageBuffersInFragmentStage: 1,
      maxStorageBufferBindingSize: 48,
    });
    for (const [stage, count] of [
      ["vertex", 3],
      ["both", 3],
      ["fragment", 4],
      ["fragment", 3],
    ] as const) {
      const material = new TestNodeMaterial(staged(stage, count));
      material.storage.set("values", new TestStorage("vec4", 4));
      const item = nodeItem(triangle(), material);
      store.beginFrame([item], 1);
      store.draw(pass, item as never, frameState());
    }
    expect(gpu.countOf("pass.draw")).toBe(1);
    expect(warn).toHaveBeenCalledTimes(3);
    store.dispose();
  });
  it("emits read-only storage declarations behind the textures", () => {
    const bare = emitShaderGraphWgsl(storageGraph());
    expect(bare.storageGroup).toBe(1);
    expect(bare.code).toContain(
      "@group(1) @binding(0) var<storage, read> st_pal : array<vec4<f32>>;",
    );
    expect(bare.code).toContain("st_w : array<vec2<f32>>;");
    expect(bare.code).toContain("st_k : array<f32>;");
    expect(bare.code).toContain("st_pal[min(u32(max(n0, 0.0)), 7u)]");
    expect(bare.storage.map((b) => b.name)).toEqual(["pal", "w", "k"]);
    const textured = emitShaderGraphWgsl(storageGraph(true));
    expect(textured.storageGroup).toBe(2);
    expect(textured.code).toContain("@group(2) @binding(0) var<storage, read>");
    expect(emitShaderGraphWgsl(colorGraph()).storageGroup).toBeNull();
  });

  it("allocates, uploads on version change, caches the group and releases", () => {
    const { gpu, store, pass } = createStore();
    const material = new TestNodeMaterial(storageGraph());
    const buffers = {
      pal: new TestStorage("vec4", 8),
      w: new TestStorage("vec2", 3),
      k: new TestStorage("float", 1),
    };
    for (const [name, buffer] of Object.entries(buffers)) {
      material.storage.set(name, buffer);
    }
    const item = nodeItem(triangle(), material);
    expect(store.beginFrame([item], 1)).toBe(true);
    gpu.reset();
    store.draw(pass, item as never, frameState());
    const created = gpu
      .callsOf("device.createBuffer")
      .filter((call) =>
        String((call.args[0] as { label?: string }).label).startsWith(
          "fourJS:node-storage",
        ),
      );
    expect(created).toHaveLength(3);
    expect(gpu.countOf("device.createBindGroup")).toBe(2);
    const binds = gpu.callsOf("pass.setBindGroup").map((c) => c.args[0]);
    expect(binds).toEqual([0, 1]);
    // Same versions: no re-upload, no new group.
    gpu.reset();
    store.draw(pass, item as never, frameState());
    expect(gpu.countOf("device.createBindGroup")).toBe(0);
    const uploadsBefore = gpu.countOf("queue.writeBuffer");
    buffers.pal.version += 1;
    store.draw(pass, item as never, frameState());
    expect(gpu.countOf("queue.writeBuffer")).toBe(uploadsBefore + 1);
    // Earlier draws may still reference the disposed input until submission.
    buffers.k.disposed = true;
    gpu.reset();
    store.draw(pass, item as never, frameState());
    expect(gpu.countOf("pass.draw")).toBe(0);
    store.endFrame();
    expect(gpu.countOf("buffer.destroy")).toBe(0);
    store.beginFrame([], 1);
    expect(gpu.countOf("buffer.destroy")).toBe(1);
    store.dispose();
    expect(gpu.countOf("buffer.destroy")).toBe(4);
  });

  it("skips an unbound buffer with one warning", () => {
    const { gpu, store, pass } = createStore();
    const material = new TestNodeMaterial(storageGraph());
    const item = nodeItem(triangle(), material);
    store.beginFrame([item], 1);
    gpu.reset();
    store.draw(pass, item as never, frameState());
    store.draw(pass, item as never, frameState());
    expect(gpu.countOf("pass.draw")).toBe(0);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("rebuilds the group when a buffer is rebound, and survives device loss", () => {
    const { gpu, store, pass } = createStore();
    const graph = storageGraph();
    const material = new TestNodeMaterial(graph);
    const set = (a: TestStorage) => {
      material.storage.set("pal", a);
      material.storage.set("w", new TestStorage("vec2", 3));
      material.storage.set("k", new TestStorage("float", 1));
    };
    const first = new TestStorage("vec4", 8);
    set(first);
    const item = nodeItem(triangle(), material);
    store.beginFrame([item], 1);
    store.draw(pass, item as never, frameState());
    gpu.reset();
    material.storage.set("pal", new TestStorage("vec4", 8));
    store.draw(pass, item as never, frameState());
    expect(gpu.countOf("device.createBindGroup")).toBe(1);
    store.forget();
  });
});

describe("defines in the WGSL store", () => {
  it("omits the dead branch and shares a program across equal source", () => {
    const base: ShaderGraph = {
      domain: "surface",
      nodes: [
        { kind: "constant", type: "vec4", value: [1, 0, 0, 1] },
        { kind: "constant", type: "vec4", value: [0, 0, 1, 1] },
        { kind: "select", define: "A", then: 0, otherwise: 1 },
        { kind: "select", define: "B", then: 0, otherwise: 1 },
      ],
      color: 2,
    };
    const on = { ...base, defines: { A: true, B: true } };
    const onToo = { ...base, defines: { A: true, B: false } };
    const off = { ...base, defines: { A: false } };
    const emittedOn = emitShaderGraphWgsl(on);
    expect(emittedOn.code).toContain(
      "let n0 : vec4<f32> = vec4<f32>(1.0, 0.0, 0.0, 1.0)",
    );
    expect(emittedOn.code).not.toContain("vec4<f32>(0.0, 0.0, 1.0, 1.0)");
    expect(emittedOn.code).toContain("let n2 : vec4<f32> = n0;");
    expect(emitShaderGraphWgsl(off).code).not.toContain(
      "vec4<f32>(1.0, 0.0, 0.0, 1.0)",
    );
    const { gpu, store } = createStore();
    const items = [on, onToo, off].map((g) =>
      nodeItem(triangle(), new TestNodeMaterial(g)),
    );
    store.beginFrame(items, 1);
    expect(store.programCount).toBe(2);
    expect(gpu.countOf("device.createShaderModule")).toBe(2);
  });
});

describe("lights in the WGSL store (§68)", () => {
  it("pins the slot count to the renderer's block", () => {
    expect(SHADER_LIGHT_SLOTS).toBe(MAX_LIGHT_SLOTS);
  });

  it("emits the nested light block and clamped array reads", () => {
    const emitted = emitShaderGraphWgsl(lightGraph());
    expect(emitted.usesLights).toBe(true);
    expect(emitted.lightsByteOffset).toBe(NODE_SURFACE_BLOCK_BASE_BYTES);
    expect(emitted.blockBytes).toBe(
      NODE_SURFACE_BLOCK_BASE_BYTES + LIGHT_UNIFORM_BYTES,
    );
    expect(emitted.code).toContain("struct NodeLights {");
    expect(emitted.code).toContain("  lights : NodeLights,");
    expect(emitted.code).toContain("node.lights.ambientColor.xyz");
    expect(emitted.code).toContain("node.lights.counts.x");
    expect(emitted.code).toContain(
      `node.lights.punctualPosition[clamp(i32(n5), 0, ${String(MAX_LIGHT_SLOTS - 1)})].xyz`,
    );
    expect(emitted.code).toContain(
      `node.lights.punctualParams[clamp(i32(n5), 0, ${String(MAX_LIGHT_SLOTS - 1)})];`,
    );
    expect(emitted.code).toContain(
      "select(2.0, node.lights.punctualPosition[clamp(i32(n5), 0, 10)].w - 1.0",
    );
    const plain = emitShaderGraphWgsl(colorGraph());
    expect(plain.usesLights).toBe(false);
    expect(plain.lightsByteOffset).toBe(-1);
    expect(plain.code).not.toContain("NodeLights");
  });

  it("packs the frame's lights into the block tail, zeros without", () => {
    const { gpu, store, pass } = createStore();
    const item = nodeItem(triangle(), new TestNodeMaterial(lightGraph()));
    store.beginFrame([item], 1);
    const lights = createSceneLights();
    lights.ambientColor[0] = 0.25;
    lights.ambientColor[1] = 0.5;
    lights.ambientColor[2] = 0.75;
    lights.punctualCount = 2;
    lights.punctualPositions[3] = 4;
    store.draw(
      pass,
      item as never,
      frameState({ lights, eyeX: 1, eyeY: 2, eyeZ: 3 }),
    );
    store.endFrame();
    const tail = lastUpload(gpu).slice(36);
    expect(tail.slice(0, 3)).toEqual([0.25, 0.5, 0.75]);
    expect(tail.slice(12, 15)).toEqual([1, 2, 3]); // cameraPosition
    expect(tail[16]).toBe(2); // counts.x
    expect(tail[20 + 4]).toBe(4); // punctualPosition[1].x
    // No lights collected: the tail is zero, not stale.
    store.beginFrame([item], 1);
    store.draw(pass, item as never, frameState({ lights: null }));
    store.endFrame();
    expect(
      lastUpload(gpu)
        .slice(36, 36 + LIGHT_UNIFORM_FLOATS)
        .every((v) => v === 0),
    ).toBe(true);
  });

  it("collects the frame's lights when a node material reads them", async () => {
    registerWebgpuNodeMaterialPipeline();
    const { gpu, renderer } = await initialized();
    const material = new TestNodeMaterial(lightGraph());
    const scene = nodeRenderable(triangle(), material);
    (scene as unknown as { ambientLight: number[] }).ambientLight = [
      0.25, 0.5, 0.75,
    ];
    const camera = new TestCamera();
    camera.transform.worldMatrix.elements[12] = 5;
    camera.transform.worldMatrix.elements[13] = 6;
    camera.transform.worldMatrix.elements[14] = 7;
    renderer.render(scene, [createView({ camera: camera.asCamera })]);
    const uploads = gpu.callsOf("queue.writeBuffer");
    const block = uploads[uploads.length - 1].args[2] as number[];
    expect(block.slice(36, 39)).toEqual([0.25, 0.5, 0.75]);
    expect(block.slice(48, 51)).toEqual([5, 6, 7]);
    renderer.dispose();
  });
});

it("emits capture coordinates only for live material captures and requests no authored UV stream", () => {
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "attribute", name: "position" },
      { kind: "attribute", name: "normal" },
      { kind: "light", member: "cameraPosition" },
      { kind: "matcapUv", position: 0, normal: 1, eye: 2 },
      { kind: "texture", name: "matcap", uv: 3 },
      { kind: "constant", type: "vec4", value: [1, 1, 1, 1] },
    ],
    color: 4,
  };
  const live = emitShaderGraphWgsl(graph);
  expect(live.code).toContain("matcapUv(n0, n1, n2, false)");
  const world = {
    ...graph,
    nodes: graph.nodes.map((n) =>
      n.kind === "matcapUv" ? { ...n, worldNormal: true as const } : n,
    ),
  };
  expect(emitShaderGraphWgsl(world).code).toContain(
    "matcapUv(n0, n1, n2, true)",
  );
  expect(live.vertexStreams).toEqual(["position", "normal"]);
  expect(live.usesLights).toBe(true);
  expect(emitShaderGraphWgsl({ ...graph, color: 5 }).code).not.toContain(
    "matcapUv",
  );
});

it("reads the clip matrix from the current surface draw uniforms", () => {
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "modelViewProjection" },
      { kind: "constant", type: "vec4", value: [0, 0, 0, 1] },
      { kind: "binary", op: "multiply", left: 0, right: 1 },
    ],
    color: 2,
  };
  expect(emitShaderGraphWgsl(graph).code).toContain(
    "(node.viewProjection * node.model)",
  );
});

it.each(["sint", "uint"] as const)(
  "declares and loads the native %s sampler",
  (integer) => {
    const graph: ShaderGraph = {
      domain: "surface",
      nodes: [
        { kind: "attribute", name: "uv" },
        { kind: "texture", name: "lookup", integer, uv: 0 },
      ],
      color: 1,
    };
    const code = emitShaderGraphWgsl(graph).code;
    expect(code).toContain(`texture_2d<${integer === "sint" ? "i32" : "u32"}>`);
    expect(code).toContain("textureLoad");
  },
);

it("binds primary and secondary UVs alongside a named vertex input", () => {
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "attribute", name: "uv" },
      { kind: "attribute", name: "uv1" },
      {
        kind: "customAttribute",
        name: "weightsUV",
        type: "vec2",
        rate: "vertex",
      },
      { kind: "binary", op: "add", left: 1, right: 2 },
      { kind: "compose", type: "vec4", parts: [0, 3] },
    ],
    color: 4,
  };
  const { code, vertexStreams } = emitShaderGraphWgsl(graph);
  expect(vertexStreams).toEqual(["position", "uv", "uv1"]);
  expect(code).toContain("@location(4) uv1 : vec2<f32>");
  expect(code).toContain("@location(5) attr_vertex_weightsUV : vec2<f32>");
});

it("draws a facing graph with secondary UVs and an independent custom stream, and skips missing UV1", () => {
  const { gpu, pass, store } = createStore();
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "attribute", name: "uv1" },
      { kind: "faceDirection" },
      { kind: "customAttribute", name: "mask", type: "float", rate: "vertex" },
      { kind: "compose", type: "vec4", parts: [0, 1, 2] },
    ],
    color: 3,
  };
  expect(emitShaderGraphWgsl(graph).code).toContain("@builtin(front_facing)");
  const material = new TestNodeMaterial(graph),
    source = {
      itemSize: 1,
      rate: "vertex",
      count: 3,
      array: new Float32Array(3),
      version: 0,
      toFloat32: () => Float32Array.of(1, 1, 1),
    };
  for (const present of [false, true]) {
    const geom = Object.assign(triangle(), {
      uvs1: present ? new Float32Array(6) : undefined,
      getAttribute: () => source,
    });
    const item = nodeItem(geom, material);
    store.beginFrame([item], 1);
    store.draw(pass, item as never, frameState());
    store.endFrame();
    expect(gpu.countOf("pass.draw")).toBe(present ? 1 : 0);
  }
  expect(gpu.countOf("pass.setVertexBuffer")).toBe(3);
  store.dispose();
});

it("emits vertex interpolation separately from lower-left fragment coordinates", () => {
  const result = emitShaderGraphWgsl({
    domain: "surface",
    nodes: [
      { kind: "light", member: "cameraPosition" },
      { kind: "interpolate", source: 0 },
      { kind: "fragmentPixel" },
      { kind: "swizzle", source: 2, pattern: "x" },
      { kind: "compose", type: "vec4", parts: [1, 3] },
    ],
    color: 4,
  });
  expect(result.code).toContain("@location(0) v_value0 : vec3<f32>");
  expect(result.code).toContain("output.v_value0 = n0;");
  expect(result.code).toContain("node.params.z - input.position.y");
});

it("emits hard, smooth and hashed surface coverage using object coordinates", () => {
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "constant", type: "vec4", value: [1, 1, 1, 0.5] },
      { kind: "constant", type: "float", value: [0.8] },
    ],
    color: 0,
  };
  const emit = (alphaDiscard: ShaderGraph["alphaDiscard"]) =>
    emitShaderGraphWgsl({ ...graph, alphaDiscard }).code;
  const separate = emit({ cutoff: 0.4, source: 1 });
  expect(separate).toContain("alpha = n1 * node.params.x");
  expect(separate).toContain("c.rgb, c.a * node.params.x");
  expect(emit({ cutoff: 0.4 })).toContain("alpha < 0.4");
  expect(emit({ cutoff: 0.4, smooth: true })).toContain("smoothstep(0.4");
  expect(emit({ hash: true, opaque: true })).toContain("hashThreshold(");
  expect(emit({ hash: true, opaque: true })).toContain("v_position");
});

it("reserves one tangent input for raw handedness and derived world axes", () => {
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "attribute", name: "worldBitangent" },
      { kind: "attribute", name: "tangent" },
      { kind: "swizzle", source: 1, pattern: "w" },
      { kind: "compose", type: "vec4", parts: [0, 2] },
    ],
    color: 3,
  };
  const result = emitShaderGraphWgsl(graph);
  expect(result.vertexStreams).toEqual(["position", "normal", "worldTangent"]);
  expect(result.code.match(/@location\(15\) tangent/g)).toHaveLength(1);
});

it("rejects a named vertex input colliding with a tangent frame at slot 15", () => {
  const nodes: ShaderGraph["nodes"][number][] = [
    { kind: "attribute", name: "worldTangent" },
  ];
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const source =
      nodes.push({
        kind: "customAttribute",
        name: "custom" + i,
        type: "vec3",
        rate: "vertex",
      }) - 1;
    sum =
      nodes.push({ kind: "binary", op: "add", left: sum, right: source }) - 1;
  }
  const alpha = nodes.push({ kind: "constant", type: "float", value: [1] }) - 1;
  const color =
    nodes.push({ kind: "compose", type: "vec4", parts: [sum, alpha] }) - 1;
  expect(() =>
    emitShaderGraphWgsl({ domain: "surface", nodes, color }),
  ).toThrow(/locations/);
});

it("binds one signed tangent buffer for a world bitangent and skips an absent required stream", () => {
  const { gpu, pass, store } = createStore();
  const g: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "attribute", name: "worldBitangent" },
      { kind: "constant", type: "float", value: [1] },
      { kind: "compose", type: "vec4", parts: [0, 1] },
    ],
    color: 2,
  };
  const emitted = emitShaderGraphWgsl(g);
  expect(emitted.vertexStreams).toEqual(["position", "normal", "worldTangent"]);
  expect(emitted.code).toContain("input.v_worldBitangent");
  const material = new TestNodeMaterial(g);
  for (const authored of [false, true]) {
    const geometry = Object.assign(triangle(), {
      normals: new Float32Array(9),
      tangents: authored ? new Float32Array(12) : undefined,
    });
    const item = nodeItem(geometry, material);
    store.beginFrame([item], 1);
    store.draw(pass, item as never, frameState());
    store.endFrame();
    expect(gpu.countOf("pass.draw")).toBe(authored ? 1 : 0);
  }
  store.dispose();
});

it("branches to discard before evaluating subsequent surface color nodes", () => {
  const shader = emitShaderGraphWgsl({
    domain: "surface",
    nodes: [
      { kind: "constant", type: "float", value: [0] },
      { kind: "constant", type: "vec4", value: [1, 0, 0, 1] },
    ],
    coverage: 0,
    color: 1,
  }).code;
  expect(shader).toMatch(/if \(n0 <= 0\.0\).*?discard;[^\n]*\n[^\n]*n1/);
});

it("emits one bounded runtime loop even for a large storage prefix", () => {
  const wgsl = emitShaderGraphWgsl({
    domain: "surface",
    nodes: [
      { kind: "uniform", name: "requested", type: "float" },
      {
        kind: "storage",
        name: "items",
        type: "vec4",
        count: 16384,
        index: 0,
        reduction: "sum",
      },
    ],
    color: 1,
  }).code;
  expect(wgsl).toContain("u32(clamp(n0, 0.0, 16384.0))");
  expect(wgsl.match(/st_items\[i\]/g)).toHaveLength(1);
  expect(wgsl).toContain("for (var i = 0u; i < end1; i++)");
});

it("compiles scalar and vector searches with a real loop break", () => {
  for (const type of ["float", "vec3"] as const) {
    const code = emitShaderGraphWgsl({
      domain: "surface",
      nodes: [
        { kind: "constant", type: "float", value: [4] },
        { kind: "uniform", type, name: "needle" },
        { kind: "storage", name: "items", type, count: 8, index: 0, find: 1 },
        { kind: "compose", type: "vec4", parts: [2, 2, 2, 2] },
      ],
      color: 3,
    }).code;
    expect(code).toContain("var n2 : f32 = -1.0;");
    expect(code).toContain(
      type === "float"
        ? "if (st_items[i] == n1)"
        : "if (all(st_items[i] == n1))",
    );
    expect(code).toContain("n2 = f32(i); break;");
  }
});

it("emits texel loads with explicit lod for 2D, array and 3D samplers", () => {
  for (const dimension of ["2d", "array", "3d"] as const) {
    const code = emitShaderGraphWgsl({
      domain: "surface",
      nodes: [
        {
          kind: "constant",
          type: dimension === "2d" ? "vec2" : "vec3",
          value: dimension === "2d" ? [0, 0] : [0, 0, 0],
        },
        { kind: "constant", type: "float", value: [1] },
        {
          kind: "texture",
          name: "image",
          load: true,
          dimension,
          uv: 0,
          level: 1,
        },
      ],
      color: 2,
    }).code;
    const coord =
      dimension === "2d"
        ? "vec2<i32>(n0)"
        : dimension === "3d"
          ? "vec3<i32>(n0)"
          : "vec2<i32>(n0.xy), i32(n0.z)";
    expect(code).toContain(`textureLoad(t_image, ${coord}, i32(n1))`);
  }
});

it("declares texture bindings used only by vertex-stage size queries", () => {
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "constant", type: "float", value: [0] },
      { kind: "textureSize", name: "map", dimension: "array", level: 0 },
      { kind: "compose", type: "vec3", parts: [1, 0] },
      { kind: "constant", type: "vec4", value: [1, 1, 1, 1] },
    ],
    color: 3,
    positionOffset: 2,
  };
  const shader = emitShaderGraphWgsl(graph);
  expect(shader.vertexTextures).toEqual([0]);
  expect(shader.code).toContain("textureDimensions(t_map, i32(n0)).xy");
});

it("gathers the selected component from a texture footprint", () => {
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "attribute", name: "uv" },
      { kind: "texture", name: "image", uv: 0, gather: 3 },
    ],
    color: 1,
  };
  expect(emitShaderGraphWgsl(graph).code).toContain(
    "textureGather(3, t_image, s_image, n0)",
  );
});

it("selects clip-distance vertex output or interpolated signed distances from device capability", () => {
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "constant", type: "vec4", value: [1, 0, 0, 1] },
      { kind: "constant", type: "float", value: [0.25] },
    ],
    color: 0,
    clipDistances: [1, 1, 1, 1, 1],
  };
  const fallback = emitShaderGraphWgsl(graph).code;
  expect(fallback).toContain("output.clip1 = vec4<f32>(n1, 1.0, 1.0, 1.0)");
  expect(fallback).toContain("any(input.clip1 < vec4<f32>(0.0))");
  const hardware = emitShaderGraphWgsl(
    graph,
    undefined,
    false,
    false,
    true,
  ).code;
  expect(hardware).toContain("enable clip_distances;");
  expect(hardware).toContain(
    "@builtin(clip_distances) distances : array<f32, 5>",
  );
  expect(hardware).toContain(
    "output.distances = array<f32, 5>(n1, n1, n1, n1, n1)",
  );
  expect(hardware.split("@fragment")[1]).toContain("input : FragmentInput");
  expect(hardware).not.toContain("input.clip");
});

it("binds native mesh indices and writes flat unsigned fragment inputs", () => {
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "meshIndex", scope: "vertex" },
      { kind: "meshIndex", scope: "instance" },
      { kind: "unary", op: "uintToFloat", source: 0 },
      { kind: "unary", op: "uintToFloat", source: 1 },
      { kind: "compose", type: "vec4", parts: [2, 3, 2, 3] },
    ],
    color: 4,
  };
  const { code } = emitShaderGraphWgsl(graph);
  expect(code).toContain("@builtin(vertex_index) vertexIndex : u32");
  expect(code).toContain("@builtin(instance_index) instanceIndex : u32");
  expect(code).toContain("@interpolate(flat) v_value0 : u32");
  expect(code).toContain("@interpolate(flat) v_value1 : u32");
  expect(code).toContain("input.v_value0");
});

it("draws an explicit instance count without a named stream and skips a zero count", () => {
  const { gpu, store, pass } = createStore();
  const geometry = Object.assign(triangle(), {
    drawRange: { start: 0, count: 3, instanceCount: 3 },
  });
  const item = nodeItem(geometry, new TestNodeMaterial(colorGraph()));
  const draw = () => {
    store.beginFrame([item], 1);
    store.draw(pass, item as never, frameState());
    store.endFrame();
  };
  draw();
  expect(gpu.callsOf("pass.draw")[0].args.slice(0, 2)).toEqual([3, 3]);
  geometry.drawRange.instanceCount = 0;
  draw();
  expect(gpu.countOf("pass.draw")).toBe(1);
  store.dispose();
});

it("reuses the positional profile bind group until its photometric storage grows", async () => {
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "attribute", name: "position" },
      { kind: "constant", type: "float", value: [0] },
      { kind: "lightProfile", slot: 1, position: 0 },
      { kind: "compose", type: "vec4", parts: [2, 1] },
    ],
    color: 3,
  };

  const { registerWebgpuIesLights } = await import("../src/wgpu-ies.js");
  const basic = emitShaderGraphWgsl(graph);
  expect(basic.code).toContain("nodeLightProfile(i32(n1), n0)");
  expect(basic.profileBuffer).toBeUndefined();
  registerWebgpuIesLights();
  const plugin = (await import("../src/wgpu-ies-registry.js")).wgpuIes!;
  const emitted = emitShaderGraphWgsl(graph);
  expect(emitted.code).toContain("@group(0) @binding(5)");
  const { gpu, store, pass } = createStore();
  const item = nodeItem(triangle(), new TestNodeMaterial(graph));
  const sceneLights = createSceneLights();
  store.beginFrame([item], 4);
  const draw = () =>
    store.draw(pass, item as never, frameState({ lights: sceneLights }));
  draw();
  const original = gpu.countOf("device.createBindGroup");
  draw();
  expect(gpu.countOf("device.createBindGroup")).toBe(original);
  const { createIesTexture } = await import("@fourjs/render");
  const map = createIesTexture({
    width: 2,
    height: 1,
    data: Float32Array.of(0.4, 0.6),
  });
  sceneLights.iesMaps = [map];
  expect(plugin.update(gpu.device!, sceneLights)).toBe(true);
  draw();
  expect(gpu.countOf("device.createBindGroup")).toBe(original + 1);
  draw();
  expect(gpu.countOf("device.createBindGroup")).toBe(original + 1);
  store.dispose();
  plugin.release(gpu.device!);
  map.dispose();
});

it("emits reachable procedural noise in displacement and screen passes", () => {
  const displaced = {
    domain: "surface",
    nodes: [
      { kind: "constant", type: "vec3", value: [1, 2, 3] },
      {
        kind: "materialXNoise",
        field: "perlin",
        channels: 3,
        position: 0,
        parameters: [],
      },
      { kind: "constant", type: "vec4", value: [1, 1, 1, 1] },
    ],
    positionOffset: 1,
    color: 2,
  } as const;
  const screen = {
    domain: "screen",
    nodes: [
      { kind: "attribute", name: "uv" },
      {
        kind: "materialXNoise",
        field: "cell",
        channels: 3,
        position: 0,
        parameters: [],
      },
      { kind: "constant", type: "float", value: [1] },
      { kind: "compose", type: "vec4", parts: [1, 2] },
      {
        kind: "materialXNoise",
        field: "perlin",
        channels: 3,
        position: 0,
        parameters: [],
      },
    ],
    color: 3,
  } as const;
  expect(emitShaderGraphWgsl(displaced).code).toContain(
    "mxPerlin(n0, false, 3).xyz",
  );
  expect(emitShaderGraphWgsl(screen).code).toContain(
    "mxCell3(vec3f(n0,0.0), true)",
  );
  expect(emitShaderGraphWgsl(screen).code).not.toContain("mxPerlin(");
});

it("emits signed volume offsets in texel loads and filtered samples", () => {
  const offset = [0, -1, 1] as const;
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "constant", type: "vec3", value: [0.5, 1, 0] },
      { kind: "constant", type: "float", value: [0] },
      {
        kind: "texture",
        name: "image",
        uv: 0,
        dimension: "3d",
        load: true,
        level: 1,
        offset,
      },
      {
        kind: "texture",
        name: "image",
        uv: 0,
        dimension: "3d",
        level: 1,
        offset,
      },
      { kind: "binary", op: "add", left: 2, right: 3 },
    ],
    color: 4,
  };
  const code = emitShaderGraphWgsl(graph).code;
  expect(code).toContain(
    "textureLoad(t_image, vec3<i32>(n0) + vec3<i32>(0, -1, 1), i32(n1))",
  );
  expect(code).toContain(
    "textureSampleLevel(t_image, s_image, n0, n1, vec3<i32>(0, -1, 1))",
  );
});

it("retains a common texture binding across two signed footprints and an authored clip transform", () => {
  const shader = emitShaderGraphWgsl(atlasFootprints());
  expect(shader.textures).toEqual(["atlas"]);
  expect(shader.code).toContain("node.model;");
  expect(shader.code).toContain("node.viewProjection;");
  expect(shader.code).toContain("@interpolate(perspective, centroid)");
  expect(shader.code).toContain("input.position.z");
  expect(shader.code).toContain(
    "textureSample(t_atlas, s_atlas, n12, vec2<i32>(-8, 7))",
  );
  expect(shader.code).toContain(
    "textureSample(t_atlas, s_atlas, n11, vec2<i32>(7, -8))",
  );
  expect(shader.code).toContain("select(n14, n13, n9 != 0.0)");
});

it("keeps a signed spatial offset separate from the layer for filtered and unfiltered array reads", () => {
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "constant", type: "vec3", value: [1, 2, 3] },
      { kind: "constant", type: "float", value: [1] },
      {
        kind: "texture",
        dimension: "array",
        name: "layers",
        uv: 0,
        level: 1,
        offset: [-1, 2],
      },
      {
        kind: "texture",
        dimension: "array",
        name: "layers",
        uv: 0,
        level: 1,
        load: true,
        offset: [-1, 2],
      },
      { kind: "binary", op: "add", left: 2, right: 3 },
    ],
    color: 4,
  };
  const { code } = emitShaderGraphWgsl(graph);
  expect(code).toContain(
    "textureSampleLevel(t_layers, s_layers, n0.xy, i32(round(n0.z)), n1, vec2<i32>(-1, 2))",
  );
  expect(code).toContain(
    "textureLoad(t_layers, vec2<i32>(n0.xy) + vec2<i32>(-1, 2), i32(n0.z), i32(n1))",
  );
});

describe("node buffer lifetimes", () => {
  function resources() {
    const storage = new TestStorage("vec4", 1);
    const source = {
      itemSize: 4,
      rate: "vertex",
      count: 3,
      version: 0,
      array: new Float32Array(12),
      toFloat32() {
        return this.array;
      },
    };
    const geometry = Object.assign(triangle(), {
      disposed: false,
      getAttribute: () => source,
    });
    const material = () => {
      const m = new TestNodeMaterial({
        domain: "surface",
        nodes: [
          {
            kind: "customAttribute",
            name: "tint",
            type: "vec4",
            rate: "vertex",
          },
          { kind: "constant", type: "float", value: [0] },
          {
            kind: "storage",
            name: "palette",
            type: "vec4",
            count: 1,
            index: 1,
          },
          { kind: "binary", op: "add", left: 0, right: 2 },
        ],
        color: 3,
      });
      m.storage.set("palette", storage);
      return m;
    };
    return { geometry, storage, material };
  }

  /** Track the two owned copies separately from geometry and uniform buffers. */
  function track(device: GpuDevice) {
    const create = device.createBuffer.bind(device);
    const copies: { label: string; destructions: number }[] = [];
    vi.spyOn(device, "createBuffer").mockImplementation((descriptor) => {
      const buffer = create(descriptor);
      const label = descriptor.label;
      if (
        label === "fourJS:node-attribute:tint" ||
        label === "fourJS:node-storage:palette"
      ) {
        const entry = { label, destructions: 0 };
        copies.push(entry);
        const destroy = buffer.destroy.bind(buffer);
        vi.spyOn(buffer, "destroy").mockImplementation(() => {
          entry.destructions++;
          destroy();
        });
      }
      return buffer;
    });
    return copies;
  }

  it("retains shared inputs while any material uses them and reuploads after a nodeless frame", async () => {
    registerWebgpuNodeMaterialPipeline();
    const { gpu, renderer } = await initialized();
    const copies = track(gpu.device!);
    const { geometry, material } = resources();
    const first = nodeRenderable(geometry, material());
    const second = nodeRenderable(geometry, material());
    const plain = new Renderable(triangle().asGeometry, {
      color: [1, 1, 1, 1],
    } as unknown as ItemMaterial);
    const render = (root: typeof first | typeof plain) =>
      renderer.render(root, [createView()]);
    render(first);
    const draws = gpu.countOf("pass.draw");
    expect(draws).toBeGreaterThan(0);
    render(second);
    render(second);
    expect(copies).toHaveLength(2);
    expect(copies.map((c) => c.destructions)).toEqual([0, 0]);
    render(plain);
    expect(copies.map((c) => c.destructions)).toEqual([0, 0]);
    render(plain);
    expect(copies.map((c) => c.destructions)).toEqual([1, 1]);
    gpu.reset();
    render(first);
    expect(copies).toHaveLength(4);
    expect(gpu.countOf("pass.draw")).toBe(draws);
    expect(
      gpu
        .callsOf("device.createBindGroup")
        .some(
          (c) =>
            (c.args[0] as { label: string }).label === "fourJS:node-storage",
        ),
    ).toBe(true);
    renderer.dispose();
    renderer.dispose();
    expect(copies.map((c) => c.destructions)).toEqual([1, 1, 1, 1]);
  });

  it("keeps published ranges across zero-instance frames until the input leaves the scene", () => {
    const { device, store, pass, gpu } = createStore();
    const copies = track(device);
    const { geometry, material } = resources();
    const source = geometry.getAttribute();
    const convert = vi.fn((start = 0, count = source.array.length) =>
      source.array.slice(start, start + count),
    );
    Object.assign(source, {
      toFloat32: convert,
      uploadRangesSince: (version: number) =>
        version === 0 ? [{ start: 0, count: 1 }] : undefined,
    });
    const drawRange = { start: 0, count: 3, instanceCount: 1 };
    const item = nodeItem(Object.assign(geometry, { drawRange }), material());
    const draw = (instances: number) => {
      drawRange.instanceCount = instances;
      store.beginFrame([item], 1);
      store.draw(pass, item as never, frameState());
      store.endFrame();
    };
    draw(0);
    expect(convert).not.toHaveBeenCalled();
    draw(1);
    source.array.set([1, 2]); // Only the first component is published.
    source.version++;
    draw(1);
    expect(convert.mock.calls).toEqual([[], [0, 1]]);
    draw(0);
    draw(0);
    draw(1);
    expect(gpu.countOf("pass.draw")).toBe(3);
    expect(convert).toHaveBeenCalledTimes(2);
    expect(copies.map((c) => c.destructions)).toEqual([0, 0]);
    draw(0);
    store.beginFrame([], 1);
    expect(copies.map((c) => c.destructions)).toEqual([0, 0]);
    store.beginFrame([], 1);
    expect(copies.map((c) => c.destructions)).toEqual([1, 1]);
    store.dispose();
  });

  it("keeps recorded bindings alive through submission and releases disposed inputs on the next frame", () => {
    const { device, store, gpu } = createStore();
    const copies = track(device);
    const { geometry, storage, material } = resources();
    const item = nodeItem(geometry, material());
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({ colorAttachments: [] });
    store.beginFrame([item], 2);
    store.draw(pass, item as never, frameState());
    storage.disposed = true;
    store.draw(pass, item as never, frameState());
    geometry.disposed = true;
    pass.end();
    store.endFrame();
    expect(gpu.countOf("pass.draw")).toBe(1);
    expect(copies.map((c) => c.destructions)).toEqual([0, 0]);
    device.queue.submit([encoder.finish()]);
    store.beginFrame([], 1);
    expect(copies.map((c) => c.destructions)).toEqual([1, 1]);
    store.dispose();
    expect(copies.map((c) => c.destructions)).toEqual([1, 1]);
  });

  it("forgets pending and active copies without destroying lost-device resources", async () => {
    registerWebgpuNodeMaterialPipeline();
    const { gpu, renderer } = await initialized();
    const copies = track(gpu.device!);
    const { geometry, material, storage } = resources();
    renderer.render(nodeRenderable(geometry, material()), [createView()]);
    storage.disposed = true;
    gpu.loseDevice();
    await Promise.resolve();
    await Promise.resolve();
    expect(renderer.deviceLost).toBe(true);
    renderer.dispose();
    expect(copies.map((c) => c.destructions)).toEqual([0, 0]);
  });
});

it("keys inferred instance layouts by active geometry and reuses the original vertex pipeline", () => {
  const { gpu, store, pass } = createStore();
  const graph: ShaderGraph = {
    domain: "surface",
    nodes: [
      { kind: "customAttribute", name: "paint", type: "vec4", rate: "vertex" },
    ],
    color: 0,
  };
  const field = {
    itemSize: 4,
    rate: "instance",
    count: 3,
    array: new Float32Array(12),
    version: 0,
    toFloat32: () => new Float32Array(12),
  };
  const geometry = Object.assign(triangle(), { getAttribute: () => field });
  const item = nodeItem(geometry, new TestNodeMaterial(graph));
  if (item.kind !== "node") throw new Error("Missing surface.");
  const draw = () => {
    store.beginFrame([item], 1);
    store.draw(pass, item, frameState());
    store.endFrame();
  };
  draw();
  expect(gpu.countOf("pass.draw")).toBe(0);
  setGeometryAttributeRates(item.material, new Set(["paint"]));
  draw();
  field.rate = "vertex";
  draw();
  field.rate = "instance";
  draw();
  expect(gpu.callsOf("pass.draw").map((c) => c.args[1] ?? 1)).toEqual([
    3, 1, 3,
  ]);
  const layouts = gpu
    .callsOf("device.createRenderPipeline")
    .map(
      (c) =>
        (
          c.args[0] as { vertex: { buffers: { stepMode: string }[] } }
        ).vertex.buffers.at(-1)?.stepMode,
    );
  expect(layouts).toEqual(["instance", "vertex"]);
  store.dispose();
});
