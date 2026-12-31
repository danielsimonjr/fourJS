import { expect, it, vi } from "vitest";
import { Texture, encodeFloat16 } from "fourJS/render";
import { linearToSrgb, srgbToLinear } from "fourJS/math";
import { panoramaTexture } from "../../examples/editor/panorama.js";
import {
  traceImage,
  type TraceJob,
} from "../../examples/editor/path-tracer.js";
import { traceWorld } from "../../examples/editor/trace-scene.js";
import { tracedImage } from "../../examples/editor/traced-image.js";
import {
  incidentLight,
  sampleTraceMap,
} from "../../examples/editor/trace-environment.js";
import type {
  TraceMaps,
  TraceMesh,
  TraceWorld,
} from "../../examples/editor/trace-types.js";
import {
  defaults,
  type ViewSettings,
  type Vec,
} from "../../examples/editor/types.js";

const faces: Vec[] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
  [1, 1, 0],
  [1, 0, 1],
  [0, 1, 1],
];
const forward: Vec = [0, 0, -1];
function cube() {
  const data = (size: number, colors: Vec[]) =>
    new Uint8Array(
      Uint16Array.from(
        colors.flatMap((c) =>
          Array.from({ length: size * size }, () => [...c, 1]).flat(),
        ),
        encodeFloat16,
      ).buffer,
    );
  return new Texture({
    dimension: "cube",
    format: "rgba16float",
    width: 2,
    height: 2,
    data: data(2, faces),
    radianceMips: [
      data(
        1,
        faces.map(() => [0, 0, 1]),
      ),
    ],
    mipmaps: true,
    minFilter: "linear-mipmap-linear",
  });
}

function world(view: Partial<ViewSettings>, maps: TraceMaps = {}) {
  return traceWorld(
    { ...defaults, shading: "realistic", environment: "none", ...view },
    maps,
  );
}
function plane(z: number, emission: Vec = [0, 0, 0]): TraceMesh {
  return {
    positions: new Float32Array([-100, -100, z, 100, -100, z, 0, 100, z]),
    color: [0, 0, 0],
    emission,
    roughness: 0,
    metalness: 0,
    opacity: 1,
  };
}
function job(world: TraceWorld, meshes: TraceMesh[] = []): TraceJob {
  return {
    width: 1,
    height: 1,
    samples: 1,
    background: [0, 0, 1],
    toneMapping: "none",
    exposure: 1,
    shadows: true,
    world,
    scene: {
      lights: [],
      meshes,
      camera: {
        origin: [0, 0, 0],
        originX: [0, 0, 0],
        originY: [0, 0, 0],
        direction: forward,
        directionX: [0, 0, 0],
        directionY: [0, 0, 0],
      },
    },
  };
}

it("samples native cube face order, edges, orientation, intensity and fractional background blur", () => {
  const background = cube();
  try {
    const view = { backgroundMode: "equirectangular" } as const;
    const initial = world(view, { background });
    const directions: Vec[] = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      forward,
    ];
    directions.forEach((direction, i) =>
      expect(sampleTraceMap(initial.backdrop!, direction)).toEqual(faces[i]),
    );
    expect(sampleTraceMap(initial.backdrop!, [1, 0, 1])).toEqual([1, 0, 0.5]);
    const request = job(initial);
    expect([...traceImage(request)]).toEqual([0, 255, 255, 255]);
    request.scene.camera.origin = [10, -20, 30];
    expect([...traceImage(request)]).toEqual([0, 255, 255, 255]);
    const blurred = world(
      {
        ...view,
        backgroundRotation: 90,
        backgroundIntensity: 0.5,
        backgroundBlur: 0.5,
      },
      { background },
    );
    // Rotated forward now samples +X (red), mixed halfway with the blue mip.
    expect([
      ...traceImage({ ...job(blurred), exposure: 0, toneMapping: "aces" }),
    ]).toEqual([64, 0, 64, 255]);
    const broad = world({ ...view, backgroundBlur: 1 }, { background });
    expect(broad.backdrop?.next).toBeUndefined();
    expect(broad.backdrop?.data).toHaveLength(24);
    expect(sampleTraceMap(broad.backdrop!, forward)).toEqual([0, 0, 1]);
  } finally {
    background.dispose();
  }
});

it("uses display pixels for a flat background and linear radiance for a light map", () => {
  const raw = new Texture({
    width: 2,
    height: 2,
    data: new Uint8Array([
      128, 0, 0, 255, 128, 0, 0, 255, 0, 128, 0, 255, 0, 128, 0, 255,
    ]),
  });
  const background = panoramaTexture(raw, "linear", "screen");
  const solid = new Texture({
    width: 4,
    height: 2,
    data: Uint8Array.from({ length: 32 }, (_, i) => (i % 4 === 3 ? 255 : 128)),
  });
  const environment = panoramaTexture(solid, "srgb", "light");
  try {
    const state = world(
      {
        backgroundMode: "texture",
        backgroundColorSpace: "linear",
        environment: "equirectangular",
        environmentIntensity: 2,
      },
      { background, environment },
    );
    const encoded = linearToSrgb(128 / 255);
    const top = sampleTraceMap(state.backdrop!, forward, 0.25, 0.25);
    expect(top[0]).toBe(0);
    expect(top[1]).toBeCloseTo(encoded, 3);
    expect(
      sampleTraceMap(state.backdrop!, [1, 0, 0], 0.5, 0.75)[0],
    ).toBeCloseTo(encoded, 3);
    expect(sampleTraceMap(state.backdrop!, forward, 0, 0.5)[1]).toBeCloseTo(
      encoded / 2,
      3,
    );
    expect(incidentLight(state, forward)[0]).toBeCloseTo(
      2 * srgbToLinear(128 / 255),
      3,
    );
  } finally {
    raw.dispose();
    background.dispose();
    solid.dispose();
    environment.dispose();
  }
});

it("keeps the background visible only on primary misses and illuminates unblocked reflections", () => {
  const environment = cube();
  const mirror: TraceMesh = { ...plane(-1), metalness: 1, color: [1, 1, 1] };
  try {
    const settings = {
      environment: "equirectangular",
      environmentRotation: 90,
      backgroundRotation: 90,
    } as const;
    const reflected = world(settings, { environment });
    expect([...traceImage(job(reflected))]).toEqual([0, 0, 255, 255]);
    const read = (state: TraceWorld, extra: TraceMesh[] = []) => [
      ...traceImage({ ...job(state, [mirror, ...extra]), samples: 64 }),
    ];
    // A mirror looking back at +Z sees the independent environment rotated onto -X.
    expect(read(reflected)).toEqual([0, 255, 0, 255]);
    expect(read(reflected, [plane(1)])).toEqual([0, 0, 0, 255]);
    expect(read(reflected, [{ ...plane(1), opacity: 0 }])).toEqual(
      read(reflected),
    );
    expect(read(world({}))).toEqual([0, 0, 0, 255]);
    expect(
      read(world({ ...settings, environmentIntensity: 0 }, { environment })),
    ).toEqual([0, 0, 0, 255]);
    const linked = world(
      {
        ...settings,
        backgroundMode: "equirectangular",
        backgroundImage: "local",
        environment: "background",
      },
      { environment, background: environment },
    );
    expect(read(linked)).toEqual([0, 255, 255, 255]);
  } finally {
    environment.dispose();
  }
});

it("uses the viewport's preset hemispheres, sun and solid background lighting", () => {
  const room = world({ environment: "room" }, { sun: 0.5 });
  expect(room.sun).toBeCloseTo(Math.PI * 0.5);
  expect(incidentLight(room, [0, 1, 0])[0]).toBeCloseTo(0.79);
  expect(incidentLight(room, [0, -1, 0])[0]).toBeCloseTo(0.45);
  const surface: TraceMesh = { ...plane(-1), color: [1, 1, 1] };
  expect(traceImage(job(room, [surface]))[0]).toBeGreaterThan(100);
  const sky = world({
    environment: "background",
    background: "#800000",
    environmentIntensity: 0.5,
  });
  expect(incidentLight(sky, forward)[0]).toBeCloseTo(
    srgbToLinear(128 / 255) * 0.5,
    8,
  );
});

it("applies distance fog once at the first covered surface and leaves clear rays alone", () => {
  const surface = plane(-2, [1, 0, 0]);
  for (const fog of ["linear", "exp2"] as const) {
    const state = world({
      fog,
      fogColor: "#0000ff",
      fogNear: 1,
      fogFar: 3,
      fogDensity: Math.sqrt(Math.log(2)) / 2,
    });
    const request = job(state, [{ ...plane(-0.25), opacity: 0 }, surface]);
    const rgba = traceImage(request);
    expect(Math.abs(rgba[0] - 127.5)).toBeLessThan(1);
    expect(Math.abs(rgba[2] - 127.5)).toBeLessThan(1);
    expect([...traceImage({ ...job(state), background: [0, 1, 0] })]).toEqual([
      0, 255, 0, 255,
    ]);
  }
  const request = job(
    world({ fog: "linear", fogColor: "#804020", fogNear: 1, fogFar: 3 }),
    [surface],
  );
  request.scene.camera.eye = [3, 0, 0];
  expect([
    ...traceImage({ ...request, toneMapping: "reinhard", exposure: 0.25 }),
  ]).toEqual([128, 64, 32, 255]);
});

it("falls back on missing textures and rejects excessive panorama storage before copying", () => {
  const background = cube();
  background.dispose();
  const view = {
    backgroundMode: "equirectangular",
    environment: "equirectangular",
  } as const;
  expect(world(view, { background }).backdrop).toBeUndefined();
  expect([...traceImage(job(world(view)))]).toEqual([0, 0, 255, 255]);
  const oversized = {
    width: 385,
    height: 385,
    format: "rgba16float",
    dimension: "cube",
    data: new Uint8Array(1),
  } as const;
  expect(() => world(view, { background: oversized as Texture })).toThrow(
    /limit/,
  );
  expect(() =>
    world(view, {
      background: { ...oversized, width: 1, height: 1 } as Texture,
    }),
  ).toThrow(/panorama data/);
});

it("transfers only the copied panorama buffers and terminates an aborted worker", async () => {
  const source = cube();
  const controller = new AbortController();
  const terminated = vi.fn();
  let sent: TraceJob | undefined;
  class WorkerStub {
    postMessage(value: TraceJob, transfer: ArrayBuffer[]) {
      sent = structuredClone(value, { transfer });
      controller.abort();
    }
    terminate = terminated;
  }
  vi.stubGlobal("Worker", WorkerStub);
  try {
    const view = {
      ...defaults,
      backgroundMode: "equirectangular",
      backgroundBlur: 0.5,
      environment: "background",
    } as const;
    await expect(
      tracedImage(
        job(world({})).scene,
        view,
        2,
        2,
        1,
        "png",
        90,
        controller.signal,
        () => {},
        { background: source, environment: source },
      ),
    ).rejects.toThrow("Canceled");
    expect(terminated).toHaveBeenCalledOnce();
    expect(sent?.world?.backdrop?.next).toHaveLength(24);
    expect(sent?.world?.light?.data.buffer).not.toBe(source.data?.buffer);
    expect(source.data?.byteLength).toBe(192);
    expect(source.radianceMips?.[0].byteLength).toBe(48);
  } finally {
    vi.unstubAllGlobals();
    source.dispose();
  }
});
