import { afterEach, describe, expect, it, vi } from "vitest";
import { GLTFGaussianSplatLoaderExtension } from "../src/compat/addons/loaders/GLTFGaussianSplatLoaderExtension.js";
import { GLTFLoader } from "../src/compat/addons/loaders/GLTFLoader.js";

const splat = "KHR_gaussian_splatting";

const splatDocument = () => {
  const data: [string, string, number[]][] = [
    ["POSITION", "VEC3", [1, 2, 3]],
    [splat + ":SCALE", "VEC3", [2, 1, 1]],
    [splat + ":ROTATION", "VEC4", [0, 0, 0, 1]],
    [splat + ":OPACITY", "SCALAR", [0.5]],
    [splat + ":SH_DEGREE_0_COEF_0", "VEC3", [0, 0, 0]],
  ];
  const bytes = Float32Array.from(data.flatMap(([, , value]) => value));
  let byteOffset = 0;
  const bufferViews = data.map(([, , values]) => {
    const view = { buffer: 0, byteLength: values.length * 4, byteOffset };
    byteOffset += view.byteLength;
    return view;
  });
  const primitive = {
    mode: 0,
    attributes: Object.fromEntries(data.map(([key], index) => [key, index])),
    extensions: {
      [splat]: { kernel: "ellipse", colorSpace: "srgb_rec709_display" },
    },
  };
  return {
    asset: { version: "2.0" },
    extensionsUsed: [splat],
    extensionsRequired: [splat],
    buffers: [
      {
        byteLength: bytes.byteLength,
        uri:
          "data:application/octet-stream;base64," +
          Buffer.from(bytes.buffer).toString("base64"),
      },
    ],
    bufferViews,
    accessors: data.map(([, type], bufferView) => ({
      bufferView,
      componentType: 5126,
      count: 1,
      type,
    })),
    meshes: [{ primitives: [primitive, primitive] }],
    nodes: [{ mesh: 0 }],
    scenes: [{ nodes: [0] }],
  };
};

describe("GLTFLoader", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("gives one plugin per parse access to float accessors", async () => {
    const reads: Promise<number[]>[] = [];
    let plugins = 0;
    class Probe extends GLTFGaussianSplatLoaderExtension {
      override decodePrimitive(
        ...args: Parameters<GLTFGaussianSplatLoaderExtension["decodePrimitive"]>
      ) {
        reads.push(
          this.parser
            .getDependency("accessor", 0)
            .then((a) => [a.count, a.itemSize, a.getComponent(0, 2)]),
        );
        return super.decodePrimitive(...args);
      }
    }
    const loader = new GLTFLoader().register((parser) => {
      plugins++;
      return new Probe(parser);
    });
    const result = await loader.parseAsync(splatDocument());
    expect(plugins).toBe(1);
    expect(reads).toHaveLength(2);
    expect(await reads[0]).toEqual([1, 3, 3]);
    result.dispose();
  });

  it("reports a failed load on the console without an error callback", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response("", { status: 404 }))),
    );
    const reported = new Promise<unknown>((resolve) => {
      vi.spyOn(console, "error").mockImplementation(resolve);
    });
    new GLTFLoader().load("https://a.test/none.gltf");
    expect(await reported).toBeInstanceOf(Error);
  });

  it("limits the encoded size of text input", async () => {
    const text = "\u20ac".repeat(22_400_000);
    await expect(new GLTFLoader().parseAsync(text)).rejects.toThrow(
      "byte limit",
    );
  });
});
