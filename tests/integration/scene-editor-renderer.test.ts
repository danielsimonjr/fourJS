import { decodeHDR, panoramaCache } from "../../examples/editor/panorama.js";
import { exportExr, exportRgbe } from "fourJS/assets";
import { decodeFloat16 } from "fourJS/core";
import { afterEach, expect, it, vi } from "vitest";
import {
  MAX_SHADER_GRAPH_NODES,
  MAX_SHADER_GRAPH_TEXTURES,
  NodeMaterial,
} from "fourJS/materials";
import { PerspectiveCamera, Scene } from "fourJS/scene";
import { WebglRenderer, emitShaderGraphGlsl } from "fourJS/render-webgl";
import { emitShaderGraphWgsl } from "fourJS/render-webgpu";
import {
  graphPresets,
  readNodeGraph,
} from "../../examples/editor/node-graphs.js";
import {
  materials,
  mapSlots,
  materialImageBytes,
  readMaterial,
  type MapSlot,
} from "../../examples/editor/material-options.js";
import { studioLighting } from "../../examples/editor/studio.js";
import { presentXR, xrSupported } from "../../examples/editor/xr-preview.js";
import { createRecordingGl, RecordingCanvas } from "./helpers/recording-gl.js";

afterEach(() => vi.unstubAllGlobals());

const localImage = "data:image/png;base64,iVBORw0KGgo=";
it("accepts portable material parameters and accounts for every image", () => {
  const data = {
    material: "physical",
    texture: localImage,
    surface: {
      clearcoat: 0.7,
      maps: { normal: localImage, roughness: localImage },
      userData: { id: 34 },
    },
  };
  const parsed = readMaterial(data);
  expect(parsed).toEqual(data);
  expect(materialImageBytes(parsed)).toBe(localImage.length * 3);
});
it("rejects unknown surfaces, unsafe references, invalid ranges and graph overflows", () => {
  const maps = Object.fromEntries(
    Object.keys(mapSlots)
      .slice(0, MAX_SHADER_GRAPH_TEXTURES)
      .map((key) => [key, localImage]),
  );
  expect(readMaterial({ surface: { maps } })).toEqual({ surface: { maps } });
  for (const item of [
    { texture: localImage, surface: { maps } },
    { material: "not-a-model" },
    { surface: { maps: { unknown: localImage } } },
    { side: "left" },
    { opacity: NaN },
    { flatShading: 1 },
    { texture: "https://example.com/texture.png" },
    { surface: { transmission: 1.1 } },
    { surface: { ior: 0 } },
    { surface: { depthWrite: 0 } },
    { surface: { maps: { albedo: "data:image/svg+xml;base64,YQ==" } } },
  ])
    expect(() => readMaterial(item)).toThrow();
});

it("builds every preview model within native graph limits with shadows, fog and full light slots", () => {
  const mapKeys = Object.keys(mapSlots) as MapSlot[];
  for (const mode of [...materials, "solid" as const]) {
    const spec = {
      mode,
      extra: 11,
      flat: false,
      colors: true,
      alphaTest: 0.4,
      shadows: true,
      tone: "aces" as const,
      fog: "exp2" as const,
    };
    for (
      let start = 0;
      start < mapKeys.length;
      start += MAX_SHADER_GRAPH_TEXTURES
    ) {
      const slots = mapKeys.slice(start, start + MAX_SHADER_GRAPH_TEXTURES);
      const graph = studioLighting({ ...spec, slots });
      const material = new NodeMaterial(graph);
      expect(graph.nodes.length).toBeLessThanOrEqual(MAX_SHADER_GRAPH_NODES);
      expect(material.reflection.textures.length).toBeLessThanOrEqual(
        MAX_SHADER_GRAPH_TEXTURES,
      );
      expect(graph.alphaDiscard?.cutoff).toBe(0.4);
      expect(graph.positionOffset !== undefined).toBe(
        slots.includes("displacement"),
      );
      material.dispose();
    }
  }
});

it("keeps per-map UV matrices and the full light rig below the shader graph budget", () => {
  const transforms = [
    "normal",
    "bump",
    "clearcoatNormal",
    "displacement",
    "emissive",
    "light",
    "ao",
  ] as const;
  const uvChannels: Record<string, 0 | 1> = {};
  for (const slot of transforms) uvChannels[slot] = 1;
  const graph = studioLighting({
    mode: "physical",
    extra: 11,
    flat: false,
    colors: true,
    alphaTest: 0.4,
    shadows: true,
    tone: "agx",
    fog: "exp2",
    slots: [...transforms, "world"],
    uvChannels,
  });
  const surface = new NodeMaterial(graph);
  try {
    expect(graph.nodes.length).toBeLessThanOrEqual(MAX_SHADER_GRAPH_NODES);
    expect(surface.reflection.textures).toHaveLength(MAX_SHADER_GRAPH_TEXTURES);
    expect(
      surface.reflection.uniforms.filter((uniform) => uniform.type === "mat3"),
    ).toHaveLength(transforms.length);
  } finally {
    surface.dispose();
  }
});

it("reuses the same surface program until a rendering feature changes", () => {
  const spec = {
    mode: "standard" as const,
    extra: 0,
    flat: false,
    colors: false,
    alphaTest: 0,
    shadows: false,
    tone: "none" as const,
    fog: "none" as const,
    slots: [],
  };
  const graph = studioLighting(spec);
  expect(studioLighting({ ...spec })).toBe(graph);
  expect(studioLighting({ ...spec, flat: true })).not.toBe(graph);
  expect(studioLighting({ ...spec, fog: "linear" })).not.toBe(graph);
  expect(studioLighting({ ...spec, slots: ["albedo"] })).not.toBe(graph);
});

it("probes XR without opening a session and restores the editor on teardown", async () => {
  const { gl } = createRecordingGl();
  gl.makeXRCompatible = vi.fn(() => Promise.resolve());
  const renderer = new WebglRenderer();
  await renderer.initialize({ canvas: new RecordingCanvas(gl) });
  const listeners = new Set<() => void>();
  const offset = vi.fn(() => ({}));
  const session = {
    renderState: { depthNear: 0.1, depthFar: 100 },
    requestReferenceSpace: vi.fn(() =>
      Promise.resolve({
        getOffsetReferenceSpace: offset,
      }),
    ),
    addEventListener: (_event: string, listener: () => void) =>
      listeners.add(listener),
    removeEventListener: (_event: string, listener: () => void) =>
      listeners.delete(listener),
    requestAnimationFrame: vi.fn(() => 1),
    cancelAnimationFrame: vi.fn(),
    updateRenderState: vi.fn(),
    end: vi.fn(() => {
      for (const fn of listeners) fn();
      return Promise.resolve();
    }),
  };
  const requestSession = vi.fn(() => Promise.resolve(session));
  vi.stubGlobal("navigator", {
    xr: { requestSession, isSessionSupported: () => Promise.resolve(true) },
  });
  vi.stubGlobal(
    "XRRigidTransform",
    class {
      inverse = {};
    },
  );
  vi.stubGlobal(
    "XRWebGLLayer",
    class {
      framebuffer = {};
      framebufferWidth = 800;
      framebufferHeight = 400;
    },
  );
  expect(await xrSupported("immersive-vr")).toBe(true);
  expect(requestSession).not.toHaveBeenCalled();
  const restore = vi.fn();
  const options = { scene: new Scene(), renderer };
  const presentation = await presentXR(
    "immersive-vr",
    new PerspectiveCamera(),
    options,
    restore,
  );
  expect(offset).toHaveBeenCalledOnce();
  expect(requestSession).toHaveBeenCalledWith("immersive-vr");
  expect(presentation.active).toBe(true);
  await presentation.end();
  expect(restore).toHaveBeenCalledOnce();
  expect(listeners.size).toBe(0);
  session.requestReferenceSpace.mockRejectedValueOnce(new Error("No tracking"));
  await expect(
    presentXR("immersive-ar", new PerspectiveCamera(), options, restore),
  ).rejects.toThrow("No tracking");
  expect(restore).toHaveBeenCalledTimes(2);
  expect(session.end).toHaveBeenCalledTimes(2);
  renderer.dispose();
});

it("applies native display curves while preserving cube reflection bindings", () => {
  for (const tone of [
    "none",
    "linear",
    "reinhard",
    "cineon",
    "aces",
    "agx",
    "neutral",
  ] as const) {
    const graph = studioLighting({
      mode: "physical",
      extra: 11,
      flat: true,
      colors: true,
      alphaTest: 0,
      shadows: true,
      fog: "linear",
      tone,
      slots: ["world", "roughness", "normal", "metalness", "albedo"],
    });
    const material = new NodeMaterial(graph);
    expect(
      material.reflection.textures.some((slot) => slot.name === "world"),
    ).toBe(true);
    expect(graph.nodes.length).toBeLessThanOrEqual(MAX_SHADER_GRAPH_NODES);
    material.dispose();
  }
});

it("round-trips local HDR and EXR data without clipping highlights and caches cube reprojections", async () => {
  const input = { width: 8, height: 4, data: new Float32Array(8 * 4 * 4) };
  for (let i = 0; i < input.data.length; i += 4)
    input.data.set([3.5, 0.5, 0.125, 1], i);
  const resolve = panoramaCache();
  for (const [mime, bytes] of [
    ["image/vnd.radiance", exportRgbe(input)],
    [
      "image/x-exr",
      new Uint8Array(await exportExr(input, { compression: "none" })),
    ],
  ] as const) {
    const url =
      "data:" + mime + ";base64," + btoa(String.fromCharCode(...bytes));
    const source = await decodeHDR(url);
    const light = resolve("light", source, "linear", true)!;
    const background = resolve("background", source, "linear", true)!;
    expect(light.dimension).toBe("cube");
    expect(light.cubeMips).toHaveLength(1);
    expect(decodeFloat16(new Uint16Array(light.data!.buffer)[0])).toBeCloseTo(
      3.5,
      1,
    );
    expect(resolve("background", source, "linear", true)).toBe(background);
    const screen = resolve("background", source, "linear", false)!;
    expect(screen.dimension).toBe("2d");
    expect(background.disposed).toBe(true);
    expect(resolve("light", null, "linear", true)).toBeNull();
    expect(resolve("background", null, "linear", true)).toBeNull();
    expect(light.disposed).toBe(true);
    expect(screen.disposed).toBe(true);
    source.dispose();
  }
  await expect(decodeHDR("data:image/x-exr;base64,YQ==")).rejects.toThrow();
});

it("validates each native material preset and emits both renderer programs", () => {
  for (const preset of Object.values(graphPresets)) {
    const graph = readNodeGraph(JSON.parse(JSON.stringify(preset)));
    expect(graph).toEqual(preset);
    expect(Object.isFrozen(graph.nodes)).toBe(true);
    expect(emitShaderGraphGlsl(graph)).toBeDefined();
    expect(emitShaderGraphWgsl(graph)).toBeDefined();
    const material = readMaterial({ material: "node", surface: { graph } });
    expect(material.surface?.graph).toBe(graph);
  }
});
it("rejects untyped shaders, unknown bindings and malformed references before material creation", () => {
  const valid = graphPresets.Tint;
  for (const graph of [
    { ...valid, domain: "screen" },
    { ...valid, source: "unsupported" },
    { ...valid, nodes: Array(129).fill(valid.nodes[0]) },
    { ...valid, nodes: [{ kind: "shader", source: "unsupported" }] },
    {
      ...valid,
      nodes: [{ kind: "uniform", name: "unregistered", type: "vec4" }],
    },
    { ...valid, nodes: [{ kind: "uniform", name: "tint", type: "vec3" }] },
    { ...valid, nodes: [{ kind: "unary", op: "abs", source: 0 }] },
    {
      ...valid,
      nodes: [{ kind: "constant", type: "vec4", value: [0, 0, 1, Infinity] }],
    },
    { ...valid, nodes: [{ kind: "attribute", name: "position" }] },
    { ...valid, positionOffset: 0 },
  ])
    expect(() =>
      readMaterial({ material: "node", surface: { graph } }),
    ).toThrow();
});
