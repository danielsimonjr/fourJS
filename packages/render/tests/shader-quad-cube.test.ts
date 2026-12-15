import { NodeMaterialBuilder } from "@fourjs/materials";
import { Scene } from "@fourjs/scene";
import { describe, expect, it, vi } from "vitest";
import {
  CubeRenderTarget,
  GL_CUBE_FACE_AIMS,
  NullRenderer,
  QuadMesh,
  type Renderer,
  type RenderTarget,
} from "../src/index.js";

/**
 * Host checks for the r187 `three/tsl` `QuadMesh` and `CubeRenderTarget`
 * mirrors (#1398a). The pixel-level three-way comparison lives in
 * `tests/browser/fixtures/shader-quad-cube-page.mjs`; these tests lock the
 * construction surface, the r187 fullscreen-triangle vertex data, the GL cube
 * face aims r187's WebGL branch uses, and the capture plumbing — without a
 * browser.
 */

/** r187 `QuadGeometry(flipY = false)`'s attribute arrays, verbatim. */
const QUAD_POSITIONS = [-1, 3, 0, -1, -1, 0, 3, -1, 0];
const QUAD_UVS = [0, -1, 0, 1, 2, 1];

function stubRenderer(
  backend: "webgl2" | "webgpu",
  readPixels?: (target: RenderTarget) => Promise<ArrayBuffer>,
): {
  renderer: Renderer;
  render: ReturnType<typeof vi.fn>;
  readPixels?: ReturnType<typeof vi.fn>;
} {
  const renderer = new NullRenderer();
  Object.defineProperty(renderer, "capabilities", {
    value: { ...renderer.capabilities, backend, maxTextureSize: 64 },
  });
  const render = vi.fn();
  Object.assign(renderer, { render });
  if (readPixels) {
    const spy = vi.fn(readPixels);
    Object.assign(renderer, { readPixels: spy });
    return { renderer, render, readPixels: spy };
  }
  return { renderer, render };
}

function quadMaterial() {
  const builder = new NodeMaterialBuilder();
  const uv = builder.uv();
  builder.output.color = builder.vec4(
    uv.swizzle("x"),
    uv.swizzle("y"),
    0.25,
    1,
  );
  return builder.build();
}

/** The camera's view direction, read back from its resolved world matrix. */
function cameraDirection(camera: {
  transform: { worldMatrix: { elements: Float32Array | number[] } };
}): number[] {
  const e = camera.transform.worldMatrix.elements;
  return [-e[8], -e[9], -e[10]];
}

describe("QuadMesh", () => {
  it("carries r187's fullscreen triangle and orthographic camera", () => {
    const quad = new QuadMesh(quadMaterial());
    expect(quad.isQuadMesh).toBe(true);
    expect(quad.camera.left).toBe(-1);
    expect(quad.camera.right).toBe(1);
    expect(quad.camera.bottom).toBe(-1);
    expect(quad.camera.top).toBe(1);
    expect(quad.camera.near).toBe(0);
    expect(quad.camera.far).toBe(1);
    const geometry = quad.mesh.geometry;
    expect([...geometry.positions]).toEqual(QUAD_POSITIONS);
    expect([...geometry.uvs!]).toEqual(QUAD_UVS);
    quad.mesh.geometry.dispose();
  });

  it("renders the fullscreen triangle through one orthographic view", () => {
    const quad = new QuadMesh(quadMaterial());
    const target = { disposed: false } as unknown as RenderTarget;
    for (const backend of ["webgl2", "webgpu"] as const) {
      const { renderer, render } = stubRenderer(backend);
      const project = vi.spyOn(quad.camera, "updateProjectionMatrix");
      quad.render(renderer, target);
      expect(render).toHaveBeenCalledTimes(1);
      const [root, views, interpolation, passed] = render.mock.calls[0];
      expect(root).toBe(quad.mesh);
      expect(interpolation).toBeUndefined();
      expect(passed).toBe(target);
      expect(views).toHaveLength(1);
      expect(views[0].camera).toBe(quad.camera);
      expect(views[0].clearColor).toEqual([0.05, 0.1, 0.15, 1]);
      expect(project).toHaveBeenCalledWith(
        backend === "webgpu" ? "zero-to-one" : "negative-one-to-one",
      );
      project.mockRestore();
    }
    quad.mesh.geometry.dispose();
  });
});

describe("CubeRenderTarget", () => {
  it("defaults to size 1 and reports size as width and height", () => {
    const unit = new CubeRenderTarget();
    expect(unit.isCubeRenderTarget).toBe(true);
    expect(unit.size).toBe(1);
    expect(unit.width).toBe(1);
    expect(unit.height).toBe(1);
    unit.dispose();
    const sized = new CubeRenderTarget(4);
    expect(sized.size).toBe(4);
    expect(sized.width).toBe(4);
    expect(sized.height).toBe(4);
    sized.dispose();
  });

  it("rejects non-positive or non-integer sizes", () => {
    for (const size of [0, -2, 1.5, Number.NaN])
      expect(() => new CubeRenderTarget(size)).toThrow(RangeError);
  });

  it("rejects capture clip ranges that do not satisfy 0 < near < far", async () => {
    const cube = new CubeRenderTarget(2);
    const readback = () =>
      Promise.resolve(new Uint8Array(3 * 2 * 2 * 4).buffer);
    for (const options of [
      { near: 0, far: 10 },
      { near: 5, far: 5 },
    ]) {
      await expect(
        cube.capture(
          stubRenderer("webgl2", readback).renderer,
          new Scene(),
          options,
        ),
      ).rejects.toThrow(RangeError);
    }
    cube.dispose();
  });

  it("requires readback support to capture and refuses disposed capture", async () => {
    const cube = new CubeRenderTarget(2);
    await expect(cube.capture(new NullRenderer(), new Scene())).rejects.toThrow(
      /readback/,
    );
    cube.dispose();
    await expect(
      cube.capture(
        stubRenderer("webgl2", () => Promise.resolve(new ArrayBuffer(0)))
          .renderer,
        new Scene(),
      ),
    ).rejects.toThrow(/disposed/);
  });

  it("aims the six face cameras in GL cube order on both backends", async () => {
    const size = 2;
    for (const backend of ["webgl2", "webgpu"] as const) {
      const cube = new CubeRenderTarget(size);
      const { renderer, render } = stubRenderer(backend, () =>
        Promise.resolve(new Uint8Array(3 * size * 2 * size * 4).buffer),
      );
      await cube.capture(renderer, new Scene());
      const views = render.mock.calls[0][1] as {
        camera: Parameters<typeof cameraDirection>[0];
      }[];
      expect(views).toHaveLength(6);
      for (const [face, view] of views.entries()) {
        const direction = cameraDirection(view.camera);
        expect(direction[0], `${backend} face ${face}`).toBeCloseTo(
          GL_CUBE_FACE_AIMS[face][0],
          5,
        );
        expect(direction[1], `${backend} face ${face}`).toBeCloseTo(
          GL_CUBE_FACE_AIMS[face][1],
          5,
        );
        expect(direction[2], `${backend} face ${face}`).toBeCloseTo(
          GL_CUBE_FACE_AIMS[face][2],
          5,
        );
      }
      cube.dispose();
    }
  });

  it("captures into a 3×2 atlas and publishes face-major cube data", async () => {
    const size = 2;
    const cube = new CubeRenderTarget(size, { format: "rgba8" });
    const scene = new Scene();
    // One distinct component value per atlas texel: face f's cell sits at
    // column f % 3, row floor(f / 3), filled with f's cell id + 1.
    const atlas = new Uint8Array(3 * size * 2 * size * 4);
    for (let cell = 0; cell < 6; cell++) {
      const column = cell % 3,
        row = Math.floor(cell / 3);
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const index = ((row * size + y) * (3 * size) + column * size + x) * 4;
          atlas.fill(cell + 1, index, index + 4);
        }
    }
    const { renderer, render } = stubRenderer("webgl2", (target) => {
      expect([target.width, target.height]).toEqual([3 * size, 2 * size]);
      expect(target.format).toBe("rgba8");
      return Promise.resolve(atlas.buffer);
    });
    const texture = cube.texture;
    const version = texture.version;
    const readback = await cube.capture(renderer, scene);
    expect(readback).toBeInstanceOf(Uint8Array);
    expect(render).toHaveBeenCalledTimes(1);
    const views = render.mock.calls[0][1] as {
      camera: Parameters<typeof cameraDirection>[0];
      x: number;
      y: number;
      width: number;
      height: number;
      normalized?: boolean;
    }[];
    expect(views).toHaveLength(6);
    for (const [face, view] of views.entries()) {
      expect(view.normalized).toBe(false);
      expect(view.x).toBe((face % 3) * size);
      expect(view.y).toBe(Math.floor(face / 3) * size);
      expect(view.width).toBe(size);
      expect(view.height).toBe(size);
      const direction = cameraDirection(view.camera);
      expect(direction[0]).toBeCloseTo(GL_CUBE_FACE_AIMS[face][0], 5);
      expect(direction[1]).toBeCloseTo(GL_CUBE_FACE_AIMS[face][1], 5);
      expect(direction[2]).toBeCloseTo(GL_CUBE_FACE_AIMS[face][2], 5);
    }
    expect(texture.version).toBe(version + 1);
    expect(texture.dimension).toBe("cube");
    expect(texture.width).toBe(size);
    expect(texture.height).toBe(size);
    for (let face = 0; face < 6; face++) {
      const cell = Math.floor(face / 3) * 3 + (face % 3) + 1;
      const start = face * size * size * 4;
      for (let i = start; i < start + size * size * 4; i++)
        expect(texture.data![i], `face ${face} byte ${i - start}`).toBe(cell);
    }
    cube.dispose();
    expect(texture.disposed).toBe(true);
  });

  it("publishes half-float face data from a half-float atlas", async () => {
    const size = 1;
    const cube = new CubeRenderTarget(size, { format: "rgba16float" });
    const { renderer } = stubRenderer("webgpu", (target) => {
      expect(target.format).toBe("rgba16float");
      return Promise.resolve(
        new Float32Array(6 * size * size * 4).fill(0.5).buffer,
      );
    });
    const readback = await cube.capture(renderer, new Scene());
    expect(readback).toBeInstanceOf(Float32Array);
    expect(cube.texture.format).toBe("rgba16float");
    // 0.5 encodes to binary16 0x3800.
    expect([...new Uint16Array(cube.texture.data!.buffer)]).toEqual(
      new Array(6 * size * size * 4).fill(0x3800),
    );
    cube.dispose();
  });

  /**
   * `RenderTarget` accepts `rgba32float`, but {@link Texture} cube maps do not,
   * so the constructor rejects the format up front with the same constraint
   * texture validation would raise later.
   */
  it("rejects rgba32float because cube textures do not support it", () => {
    expect(() => new CubeRenderTarget(2, { format: "rgba32float" })).toThrow(
      RangeError,
    );
  });

  /** The published texture must carry the format the target was asked for. */
  it("publishes the format it was constructed with", () => {
    for (const [format, expected] of [
      ["rgba8", "rgba8unorm"],
      ["rgba16float", "rgba16float"],
    ] as const) {
      const cube = new CubeRenderTarget(2, { format });
      expect(cube.texture.format, `texture format for ${format}`).toBe(
        expected,
      );
      cube.dispose();
    }
  });

  it("rejects an incomplete readback", async () => {
    const cube = new CubeRenderTarget(1);
    await expect(
      cube.capture(
        stubRenderer("webgl2", () =>
          Promise.resolve(new Uint8Array(6 * 2).buffer),
        ).renderer,
        new Scene(),
      ),
    ).rejects.toThrow(/Incomplete/);
    cube.dispose();
  });
});

it("clears every published cube texel without a pending capture overwriting it", async () => {
  const cube = new CubeRenderTarget(2),
    texture = cube.texture;
  const { renderer } = stubRenderer("webgl2", () =>
    Promise.resolve(new ArrayBuffer(96)),
  );
  const pending = cube.capture(renderer, new Scene());
  const version = texture.version;
  cube.clearColor([2, 0.5, -1, 1]);
  expect(cube.texture).toBe(texture);
  expect(texture.version).toBe(version + 1);
  expect(await pending).toEqual(new Uint8Array(96));
  expect(texture.data).toEqual(
    Uint8Array.from({ length: 96 }, (_, i) => [255, 128, 0, 255][i % 4]),
  );
  expect(() => cube.clearColor([0, Infinity, 0, 1])).toThrow(RangeError);
  expect(texture.version).toBe(version + 1);
  cube.dispose();
  expect(() => cube.clearColor([0, 0, 0, 1])).toThrow(/disposed/);
});

it("retains negative and HDR binary16 cube clears", () => {
  const cube = new CubeRenderTarget(1, { format: "rgba16float" });
  try {
    cube.clearColor([-1, 0, 2, 1]);
    const data = cube.texture.data!;
    expect(new Uint16Array(data.buffer, data.byteOffset, 24)).toEqual(
      Uint16Array.from(
        { length: 24 },
        (_, i) => [0xbc00, 0, 0x4000, 0x3c00][i % 4],
      ),
    );
    expect(() => cube.clearColor([0, 65505, 0, 1])).toThrow(RangeError);
  } finally {
    cube.dispose();
  }
});
