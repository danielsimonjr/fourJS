import { expect, it } from "vitest";
import { Texture, encodeFloat16 } from "fourJS/render";
import { Group } from "fourJS/scene";
import { exportModel, openProject } from "../../examples/editor/formats.js";
import {
  traceImage,
  type TraceJob,
} from "../../examples/editor/path-tracer.js";
import { sampleTraceMap } from "../../examples/editor/trace-environment.js";
import { channel, colorMap } from "../../examples/editor/trace-material.js";
import { traceWorld } from "../../examples/editor/trace-scene.js";
import type {
  TraceMesh,
  TraceTexture,
} from "../../examples/editor/trace-types.js";
import {
  defaults,
  initialSettings,
  type Vec,
  type ViewSettings,
} from "../../examples/editor/types.js";

const FACES: Vec[] = [
  [1, 0, 0], // +X red
  [0, 1, 0], // -X green
  [0, 0, 1], // +Y blue
  [1, 1, 0], // -Y yellow
  [1, 0, 1], // +Z magenta
  [0, 1, 1], // -Z cyan
];

function makeCubeTexture() {
  const data = new Uint8Array(
    Uint16Array.from(
      FACES.flatMap((c) => Array.from({ length: 4 }, () => [...c, 1]).flat()),
      encodeFloat16,
    ).buffer,
  );
  return new Texture({
    dimension: "cube",
    format: "rgba16float",
    width: 2,
    height: 2,
    data,
    mipmaps: false,
  });
}

it("round-trips 3-axis X/Y/Z background and environment rotations through Object JSON", async () => {
  const hdr = new Texture({
    width: 2,
    height: 1,
    format: "rgba32float",
    data: new Float32Array([2, 1, 0.5, 1, 0.5, 1, 2, 1]),
  });
  try {
    const settings: ViewSettings = {
      ...initialSettings,
      backgroundMode: "equirectangular",
      backgroundImage: "data:image/vnd.radiance;base64,AAAA",
      backgroundColorSpace: "linear",
      backgroundRotationX: 30,
      backgroundRotation: 90,
      backgroundRotationZ: -45,
      environment: "equirectangular",
      environmentImage: "data:image/vnd.radiance;base64,AAAA",
      environmentColorSpace: "linear",
      environmentRotationX: -60,
      environmentRotation: 45,
      environmentRotationZ: 15,
    };
    const jsonText = await exportModel(
      new Group(),
      "json",
      [],
      undefined,
      undefined,
      settings,
      () => hdr,
    ).text();
    const doc = JSON.parse(jsonText) as { object: Record<string, unknown> };
    const bgRot = doc.object.backgroundRotation as [
      number,
      number,
      number,
      string,
    ];
    const envRot = doc.object.environmentRotation as [
      number,
      number,
      number,
      string,
    ];
    expect(bgRot[0]).toBeCloseTo((30 * Math.PI) / 180, 5);
    expect(bgRot[1]).toBeCloseTo((90 * Math.PI) / 180, 5);
    expect(bgRot[2]).toBeCloseTo((-45 * Math.PI) / 180, 5);
    expect(envRot[0]).toBeCloseTo((-60 * Math.PI) / 180, 5);
    expect(envRot[1]).toBeCloseTo((45 * Math.PI) / 180, 5);
    expect(envRot[2]).toBeCloseTo((15 * Math.PI) / 180, 5);

    const reopened = await openProject([new File([jsonText], "tilted.json")]);
    expect(reopened.settings?.backgroundRotationX).toBeCloseTo(30, 3);
    expect(reopened.settings?.backgroundRotation).toBeCloseTo(90, 3);
    expect(reopened.settings?.backgroundRotationZ).toBeCloseTo(-45, 3);
    expect(reopened.settings?.environmentRotationX).toBeCloseTo(-60, 3);
    expect(reopened.settings?.environmentRotation).toBeCloseTo(45, 3);
    expect(reopened.settings?.environmentRotationZ).toBeCloseTo(15, 3);
  } finally {
    hdr.dispose();
  }
});

it("samples 3-axis X and Z rotated cube backgrounds in the CPU path tracer", () => {
  const cube = makeCubeTexture();
  try {
    // Rotating the cube by +90 deg around X tilts +Y (blue) toward +Z and -Z (cyan) toward +Y.
    // Looking forward along (0, 0, -1) with R_x(+90)^T maps (0, 0, -1) -> (0, -1, 0) = -Y (yellow).
    const pitched = traceWorld(
      {
        ...defaults,
        backgroundMode: "equirectangular",
        backgroundRotationX: 90,
        backgroundRotation: 0,
        backgroundRotationZ: 0,
        environment: "none",
      },
      { background: cube },
    );
    expect(sampleTraceMap(pitched.backdrop!, [0, 0, -1])).toEqual(FACES[3]);

    // Rotating by +90 deg around Z: R_z(+90)^T maps +X (1,0,0) -> (0,-1,0) = -Y (yellow).
    const rolled = traceWorld(
      {
        ...defaults,
        backgroundMode: "equirectangular",
        backgroundRotationX: 0,
        backgroundRotation: 0,
        backgroundRotationZ: 90,
        environment: "none",
      },
      { background: cube },
    );
    expect(sampleTraceMap(rolled.backdrop!, [1, 0, 0])).toEqual(FACES[3]);
  } finally {
    cube.dispose();
  }
});

it("trilinearly mip-filters high-frequency checkerboard textures in trace-material and path-tracer", () => {
  // 4x4 black/white checkerboard (alternating 0 and 255 every texel).
  const rgba = new Uint8Array(4 * 4 * 4);
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      const v = (x + y) % 2 === 0 ? 255 : 0;
      const i = (y * 4 + x) * 4;
      rgba[i] = v;
      rgba[i + 1] = v;
      rgba[i + 2] = v;
      rgba[i + 3] = 255;
    }
  }
  const checker: TraceTexture = {
    width: 4,
    height: 4,
    rgba,
    wrapS: "repeat",
    wrapT: "repeat",
    filter: "linear",
    mipmaps: true,
  };
  // Base level at texel center (0.125, 0.125) is pure white (1.0).
  expect(channel(checker, 0.125, 0.125, 0, true, 0)).toBeCloseTo(1, 3);
  // At mip level >= 1, 2x2 averaging blends 2 white (linear 1) and 2 black (linear 0) -> 0.5!
  expect(channel(checker, 0.125, 0.125, 0, true, 1)).toBeCloseTo(0.5, 3);
  expect(colorMap(checker, 0.125, 0.125, 1.5)[0]).toBeCloseTo(0.5, 3);

  // In a full path-traced still where a quad spans 16x16 repeats across a 4x4 image,
  // mip filtering averages the checkerboard to ~0.5 linear (~188 sRGB) instead of aliasing to 0 or 255.
  const quad: TraceMesh = {
    positions: new Float32Array([
      -1, -1, -2, 1, -1, -2, 1, 1, -2, -1, -1, -2, 1, 1, -2, -1, 1, -2,
    ]),
    uvs: new Float32Array([0, 0, 16, 0, 16, 16, 0, 0, 16, 16, 0, 16]),
    color: [1, 1, 1],
    emission: [0, 0, 0],
    roughness: 1,
    metalness: 0,
    opacity: 1,
    unlit: true,
    texture: checker,
  };
  const job: TraceJob = {
    width: 4,
    height: 4,
    samples: 1,
    background: [0, 0, 0],
    exposure: 1,
    shadows: false,
    toneMapping: "none",
    scene: {
      lights: [],
      meshes: [quad],
      camera: {
        origin: [0, 0, 0],
        originX: [0, 0, 0],
        originY: [0, 0, 0],
        direction: [-1, 1, -2],
        directionX: [2, 0, 0],
        directionY: [0, -2, 0],
      },
    },
  };
  const pixels = traceImage(job);
  // 0.5 linear in sRGB is ~188; un-mipped aliasing hits near 0 or 255.
  expect(pixels[0]).toBeGreaterThan(150);
  expect(pixels[0]).toBeLessThan(220);
});
