import { Group, OrthographicCamera } from "fourJS/scene";
import { traceScene } from "../../examples/editor/trace-scene.js";
import { videoTiming } from "../../examples/editor/webm.js";
import { expect, it } from "vitest";
import { rayIndex } from "../../examples/editor/ray-index.js";
import {
  traceImage,
  type TraceJob,
} from "../../examples/editor/path-tracer.js";
import type { TraceMesh } from "../../examples/editor/trace-types.js";

function triangle(z: number): TraceMesh {
  return {
    positions: new Float32Array([-1, -1, z, 1, -1, z, 0, 1, z]),
    indices: new Uint16Array([0, 1, 2]),
    emission: [1, 0, 0],
    opacity: 1,
    roughness: 1,
    metalness: 0,
    color: [0, 0, 0],
  };
}
it("uses the nearest triangle across index branches and honors camera clipping", () => {
  const scene = Array.from({ length: 31 }, (_, i) => triangle(-i - 1));
  const hit = rayIndex(scene);
  expect(hit([0, 0, 0], [0, 0, -1])?.mesh).toBe(scene[0]);
  expect(hit([0, 0, 0], [0, 0, -1], 1.1)?.distance).toBeCloseTo(2);
  expect(hit([0, 0, 0], [0, 0, -1], 0.001, 0.99)).toBeUndefined();
  expect(hit([10, 0, 0], [0, 0, -1])).toBeUndefined();
});
it("renders reproducible subpixel samples and reports full image progress", () => {
  const job: TraceJob = {
    width: 16,
    height: 16,
    samples: 8,
    background: [0, 0, 0.6],
    shadows: true,
    exposure: 1,
    toneMapping: "none",
    scene: {
      meshes: [triangle(-1)],
      lights: [],
      camera: {
        origin: [-1, 1, 0],
        originX: [2, 0, 0],
        originY: [0, -2, 0],
        direction: [0, 0, -1],
        directionX: [0, 0, 0],
        directionY: [0, 0, 0],
      },
    },
  };
  let done = 0;
  const a = traceImage(job, (rows) => (done = rows));
  expect(done).toBe(16);
  expect(traceImage(job)).toEqual(a);
  expect(a[(8 * 16 + 8) * 4]).toBe(255);
  expect(a[0]).toBe(0);
  expect(a[2]).toBeGreaterThan(150);
  expect(() => traceImage({ ...job, samples: 129 })).toThrow();
});

function pixel(
  meshes: TraceMesh[],
  camera: Partial<TraceJob["scene"]["camera"]> = {},
  lights: TraceJob["scene"]["lights"] = [],
) {
  return traceImage({
    width: 1,
    height: 1,
    samples: 4,
    background: [0, 0, 1],
    shadows: true,
    exposure: 1,
    toneMapping: "none",
    scene: {
      meshes,
      lights,
      camera: {
        origin: [0, 0, 0],
        originX: [0, 0, 0],
        originY: [0, 0, 0],
        direction: [0, 0, -1],
        directionX: [0, 0, 0],
        directionY: [0, 0, 0],
        ...camera,
      },
    },
  });
}
it("clips oblique perspective rays against camera planes, not a sphere", () => {
  const camera = {
    direction: [1, 0, -1] as [number, number, number],
    near: 0.5,
    far: 1,
  };
  const inside = triangle(-0.9);
  inside.positions = new Float32Array([-3, -3, -0.9, 3, -3, -0.9, 0, 3, -0.9]);
  expect(pixel([inside], camera)[0]).toBe(255);
  expect(pixel([triangle(-0.4)], camera)).toEqual(pixel([], camera));
});
it("skips more than four transparent surfaces without spending a bounce", () => {
  const layers = Array.from({ length: 8 }, (_, i) => ({
    ...triangle(-i - 1),
    opacity: 0,
  }));
  const target = triangle(-10);
  expect(pixel(layers)).toEqual(pixel([]));
  expect(pixel([...layers, target])).toEqual(pixel([target]));
});
it("samples image and vertex alpha and applies alpha cutoff before accepting a hit", () => {
  const masked = {
    ...triangle(-1),
    alphaCutoff: 0.8,
    uvs: new Float32Array(6),
    texture: {
      width: 1,
      height: 1,
      rgba: new Uint8Array([255, 255, 255, 192]),
    },
  };
  expect(pixel([masked])).toEqual(pixel([]));
  masked.texture.rgba[3] = 255;
  expect(pixel([masked])[0]).toBe(255);
  expect(pixel([{ ...masked, colors: new Float32Array(12) }])).toEqual(
    pixel([]),
  );
});
it("lets light through invisible and alpha-cutout blockers and honors shadow settings", () => {
  const floor: TraceMesh = {
    ...triangle(-1),
    color: [1, 1, 1],
    emission: [0, 0, 0],
  };
  const blocker: TraceMesh = {
    ...triangle(-0.5),
    positions: new Float32Array([
      0.3, -0.2, -0.5, 0.7, -0.2, -0.5, 0.5, 0.2, -0.5,
    ]),
    emission: [0, 0, 0],
  };
  const lit = (meshes: TraceMesh[], shadowIntensity = 1) =>
    pixel(meshes, {}, [
      {
        kind: "directional",
        direction: [-Math.SQRT1_2, 0, -Math.SQRT1_2],
        position: [0, 0, 0],
        color: [1, 1, 1],
        intensity: 3,
        shadowIntensity,
      },
    ])[0];
  const normal = lit([floor]);
  const dark = lit([floor, blocker]);
  expect(normal).toBeGreaterThan(dark);
  expect(lit([floor, { ...blocker, opacity: 0 }])).toBe(normal);
  expect(
    lit([
      floor,
      {
        ...blocker,
        uvs: new Float32Array(6),
        texture: {
          width: 1,
          height: 1,
          rgba: new Uint8Array([255, 255, 255, 0]),
        },
      },
    ]),
  ).toBe(normal);
  expect(lit([floor, { ...blocker, castShadow: false }])).toBe(normal);
  expect(lit([{ ...floor, receiveShadow: false }, blocker])).toBe(normal);
  expect(lit([floor, blocker], 0.5)).toBeGreaterThan(dark);
  expect(lit([floor, blocker], 0.5)).toBeLessThan(normal);
});
it("uses the same frame-aligned WebM duration in the dialog and the encoder", () => {
  expect(videoTiming(8.3, 30)).toEqual({ frames: 249, seconds: 8.3 });
  expect(videoTiming(0.1, 24)).toEqual({ frames: 3, seconds: 0.125 });
  for (let tenths = 1; tenths <= 6000; tenths++)
    for (const rate of [1, 24, 25, 30, 60]) {
      const { frames } = videoTiming(tenths / 10, rate);
      if (frames !== Math.ceil((tenths * rate) / 10))
        throw Error(
          "Unexpected frame count at " +
            tenths +
            " tenths and " +
            rate +
            " fps",
        );
    }
});

it("keeps custom orthographic framing when tracing to a different aspect ratio", () => {
  const camera = new OrthographicCamera();
  camera.left = -3;
  camera.right = 7;
  camera.top = 1;
  camera.bottom = -1;
  camera.zoom = 2;
  const manual = traceScene(new Group(), camera, 64, 64, true).camera;
  expect(manual.origin[0]).toBeCloseTo(-0.5);
  expect(manual.originX[0]).toBeCloseTo(5);
  expect(manual.originY[1]).toBeCloseTo(-1);
  const fitted = traceScene(new Group(), camera, 64, 64).camera;
  expect(fitted.originX[0]).toBeCloseTo(1);
});
