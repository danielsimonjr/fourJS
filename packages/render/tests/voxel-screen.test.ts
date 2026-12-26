import { expect, it, vi } from "vitest";
import { OrthographicCamera, PerspectiveCamera } from "@fourjs/scene";
import { Vector3 } from "@fourjs/math";
import {
  voxelDiffuseEffect,
  gatherVoxelScreen,
  RenderTarget,
  VoxelConeTracer,
  decodeFloat16,
  type Renderer,
} from "../src/index.js";

const camera = new OrthographicCamera({
  left: -1,
  right: 1,
  bottom: -1,
  top: 1,
  near: 0.1,
  far: 4,
});
const tracer = new VoxelConeTracer({
  boundsMin: [-4, -4, -4],
  voxelSize: 2,
  opacity: [
    { width: 4, height: 4, depth: 4, data: new Float32Array(256).fill(1) },
  ],
});
function renderer(data: number[]) {
  return {
    renderEffect: vi.fn<NonNullable<Renderer["renderEffect"]>>(),
    readPixels: vi.fn((target: RenderTarget) => {
      if (target.format !== "rgba8")
        return Promise.resolve(Float32Array.from(data).buffer);
      const bytes = new Uint8Array(data.length);
      for (let i = 0; i < bytes.length; i += 4) {
        const z = Math.round(data[i + 3] * 16777215);
        bytes.set([z >>> 16, z >>> 8, z, 255], i);
      }
      return Promise.resolve(bytes.buffer);
    }),
  };
}

it("reconstructs bottom-up positions and normals, preserving the background and rotating samples", async () => {
  const source = new RenderTarget({ width: 3, height: 3, depthTexture: true });
  const buffer = Array.from({ length: 9 }, (_, i) => [
    0,
    0,
    1,
    i === 8 ? 1 : 0.5,
  ]).flat();
  const draw = renderer(buffer);
  const sample = vi.fn(
    (p: Vector3, n: Vector3, frame: number, out: Vector3) => {
      out.set(p.x, p.y, n.z);
      return 0.25;
    },
  );
  const spy = vi.spyOn(tracer, "gatherSampler").mockReturnValue(sample);
  try {
    const tex = await gatherVoxelScreen(draw, source, camera, tracer, {
      frame: 67,
    });
    const values = Array.from(new Uint16Array(tex.data!.buffer), decodeFloat16);
    const composite = voxelDiffuseEffect(tex, source.colorTexture);
    expect(composite.textures).toEqual({
      lighting: tex,
      albedo: source.colorTexture,
    });
    expect(voxelDiffuseEffect(tex, tex).graph).toBe(composite.graph);
    expect(values.slice(16, 20)).toEqual([0, 0, 1, 0.75]);
    expect(values[0]).toBeCloseTo(-2 / 3, 3);
    expect(values[1]).toBeCloseTo(-2 / 3, 3);
    expect(values.slice(-4)).toEqual([0, 0, 0, 1]);
    expect(sample.mock.calls).toHaveLength(8);
    expect(sample.mock.calls[0][2]).toBe(3);
    tex.dispose();
  } finally {
    spy.mockRestore();
    source.dispose();
  }
});

it("handles singleton axes, reversed depth and explicit signed normals", async () => {
  const source = new RenderTarget({ width: 1, height: 1, depthTexture: true });
  source.reversedDepthBuffer = true;
  const normalTarget = new RenderTarget({
    width: 1,
    height: 1,
    format: "rgba16float",
  });
  const draw = renderer([0, 1, 0, 0.5]);
  const sample = vi.fn(
    (_p: Vector3, n: Vector3, _frame: number, out: Vector3) => {
      out.copy(n);
      return 0;
    },
  );
  const spy = vi.spyOn(tracer, "gatherSampler").mockReturnValue(sample);
  try {
    for (const viewNormals of [undefined, normalTarget]) {
      const tex = await gatherVoxelScreen(draw, source, camera, tracer, {
        viewNormals,
      });
      expect(
        Array.from(new Uint16Array(tex.data!.buffer), decodeFloat16),
      ).toEqual(viewNormals ? [0, 1, 0, 1] : [0, 0, 1, 1]);
      tex.dispose();
    }
    const empty = await gatherVoxelScreen(
      renderer([0, 0, 0, 0.5]),
      source,
      camera,
      tracer,
      { viewNormals: normalTarget },
    );
    expect(
      Array.from(new Uint16Array(empty.data!.buffer), decodeFloat16),
    ).toEqual([0, 0, 0, 1]);
    empty.dispose();
    normalTarget.dispose();
  } finally {
    spy.mockRestore();
    source.dispose();
  }
});

it("validates inputs and disposes the staging target if readback rejects", async () => {
  const source = new RenderTarget({ width: 2, height: 2, depthTexture: true }),
    other = new RenderTarget({ width: 1, height: 1 });
  const draw = renderer([]);
  try {
    await expect(
      gatherVoxelScreen(draw, other, camera, tracer),
    ).rejects.toThrow(/sampleable/);
    for (const options of [
      { viewNormals: other },
      { frame: -1 },
      { viewNormals: source },
      { giIntensity: NaN },
      { aoIntensity: -1 },
      { aoMinVisibility: 2 },
      { coneAngle: 180 },
      { normalOffset: -1 },
      { aoDistance: -1 },
    ])
      await expect(
        gatherVoxelScreen(draw, source, camera, tracer, options),
      ).rejects.toThrow(RangeError);
    draw.readPixels.mockRejectedValue(new Error("lost"));
    await expect(
      gatherVoxelScreen(draw, source, camera, tracer),
    ).rejects.toThrow("lost");
    expect(draw.renderEffect.mock.calls[0][0].target?.disposed).toBe(true);
  } finally {
    source.dispose();
    other.dispose();
  }
});

it("uses the camera ray for debug output and preserves full ambient visibility", async () => {
  const source = new RenderTarget({ width: 1, height: 1, depthTexture: true });
  try {
    const tex = await gatherVoxelScreen(
      renderer([0, 0, 0, 0.5]),
      source,
      camera,
      tracer,
      { debug: "opacity" },
    );
    expect(
      Array.from(new Uint16Array(tex.data!.buffer), decodeFloat16),
    ).toEqual([1, 1, 1, 1]);
    tex.dispose();
  } finally {
    source.dispose();
  }
});

it("casts parallel voxel debug rays across an orthographic image", async () => {
  const source = new RenderTarget({ width: 2, height: 1, depthTexture: true });
  const columns = new VoxelConeTracer({
    boundsMin: [-1, -0.5, -0.5],
    voxelSize: 1,
    opacity: [
      {
        width: 2,
        height: 1,
        depth: 1,
        data: new Float32Array([1, 0, 0, 1, 0, 0, 1, 1]),
      },
    ],
  });
  try {
    const red = [1, 0, 0, 1],
      blue = [0, 0, 1, 1];
    for (const view of [camera, new PerspectiveCamera({ near: 0.1, far: 4 })]) {
      const tex = await gatherVoxelScreen(
        renderer([0, 0, 0, 0.5, 0, 0, 0, 0.5]),
        source,
        view,
        columns,
        { debug: "opacity" },
      );
      try {
        // The perspective eye sits in blue. Only parallel rays start in both columns.
        const left = view === camera ? red : blue;
        expect(
          Array.from(new Uint16Array(tex.data!.buffer), decodeFloat16),
        ).toEqual([...left, ...blue]);
      } finally {
        tex.dispose();
      }
    }
  } finally {
    source.dispose();
  }
});
