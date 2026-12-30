import { BufferGeometry } from "fourJS/geometry";
import { StandardMaterial } from "fourJS/materials";
import { Mesh, Texture } from "fourJS/render";
import { ModelSnapshot } from "../../examples/editor/model-snapshot.js";
import { channel, detailNormal } from "../../examples/editor/trace-material.js";
import {
  factorMaps,
  readMaterial,
} from "../../examples/editor/material-options.js";
import {
  authoredFinish,
  surfaceUniforms,
} from "../../examples/editor/surface-state.js";
import { object } from "../../examples/editor/project.js";
import type { TraceTexture } from "../../examples/editor/trace-types.js";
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

function texel(r: number, g: number, b: number, a = 255): TraceTexture {
  return { width: 1, height: 1, rgba: Uint8Array.of(r, g, b, a) };
}
function painted(): TraceMesh {
  return {
    ...triangle(-1),
    color: [1, 1, 1],
    emission: [0, 0, 0],
    uvs: Float32Array.of(0, 0, 1, 0, 0.5, 1),
  };
}

it("samples bottom-up nearest and bilinear images with per-axis wrapping, decoding color before filtering", () => {
  const map: TraceTexture = {
    width: 2,
    height: 2,
    rgba: Uint8Array.of(
      0,
      0,
      0,
      255,
      255,
      0,
      0,
      255,
      128,
      0,
      0,
      255,
      64,
      0,
      0,
      255,
    ),
    wrapS: "clamp-to-edge",
    wrapT: "mirrored-repeat",
  };
  expect(channel(map, -1, 0.1, 0)).toBe(0);
  expect(channel(map, 1, 0.1, 0)).toBe(1);
  expect(channel(map, 0, 1.25, 0)).toBeCloseTo(128 / 255);
  expect(channel(map, 1, -0.75, 0)).toBeCloseTo(64 / 255);
  map.wrapS = "repeat";
  expect(channel(map, -0.2, 0, 0)).toBe(1);
  map.filter = "linear";
  expect(channel(map, 0, 0, 0, true)).toBeCloseTo(0.5);
  expect(channel(map, 0.5, 0.5, 0)).toBeCloseTo((1 + 192 / 255) / 4);
  expect(channel(map, 0.25, 0.75, 0, true)).toBeCloseTo(0.21586);
});

it("applies front and back face selection, cutouts, green-channel masks and unlit color", () => {
  const item: TraceMesh = {
    ...painted(),
    unlit: true,
    side: "front",
    texture: texel(128, 40, 0),
  };
  expect([...pixel([item])]).toEqual([128, 40, 0, 255]);
  expect(pixel([{ ...item, side: "back" }])).toEqual(pixel([]));
  item.indices = Uint16Array.of(1, 0, 2);
  expect(pixel([item])).toEqual(pixel([]));
  item.side = "double";
  expect(pixel([item])[0]).toBe(128);
  item.maps = { alpha: texel(255, 0, 255) };
  expect(pixel([item])).toEqual(pixel([]));
  item.transparent = false;
  item.alphaCutoff = 0.5;
  expect(pixel([item])).toEqual(pixel([]));
  item.maps.alpha = texel(0, 128, 0);
  expect(pixel([item])[0]).toBe(128);
});

it("matches equivalent constant factors for packed maps, including independent roughness and metalness", () => {
  const t = texel(255, 136, 80);
  const surface = { ...painted(), metalness: 0.8, roughness: 0.9 };
  const compare = (m: TraceMesh) =>
    pixel([m], {}, [
      {
        kind: "directional",
        direction: [-0.3, 0, -Math.sqrt(0.91)],
        intensity: 0.45,
        position: [0, 0, 0],
        color: [1, 0.5, 0.25],
      },
    ]);
  const scalar = {
    ...surface,
    metalness: 0.8 * (80 / 255),
    roughness: 0.9 * (136 / 255),
  };
  expect(compare({ ...surface, maps: { metalness: t, roughness: t } })).toEqual(
    compare(scalar),
  );
  expect(compare(scalar)).not.toEqual(compare(surface));
  expect(compare({ ...surface, maps: { metalness: t } })).toEqual(
    compare({ ...surface, metalness: scalar.metalness }),
  );
  expect(compare({ ...surface, maps: { roughness: t } })).toEqual(
    compare({ ...surface, roughness: scalar.roughness }),
  );
  expect(compare({ ...surface, maps: { specular: texel(255, 0, 0) } })).toEqual(
    compare({ ...surface, specularColor: [1, 0, 0] }),
  );
});

it("retains self-emission under occlusion and separates light maps from direct lighting", () => {
  const surface: TraceMesh = {
    ...painted(),
    unlit: true,
    emission: [1, 1, 1],
    maps: {
      ao: texel(0, 255, 255),
      emissive: texel(128, 0, 0),
      light: texel(0, 128, 0),
    },
    lightIntensity: 0.5,
  };
  const glow = pixel([surface]);
  expect([...glow]).toEqual([128, 137, 0, 255]);
  surface.aoIntensity = 0;
  expect([...pixel([surface])]).toEqual([255, 255, 255, 255]);
  surface.unlit = false;
  surface.emission = [0, 0, 0];
  surface.maps = { ao: texel(0, 255, 255) };
  const ambient = () =>
    pixel([surface], {}, [
      {
        kind: "ambient",
        position: [0, 0, 0],
        direction: [0, 1, 0],
        color: [1, 0, 0],
        intensity: 1,
      },
    ])[0];
  expect(ambient()).toBeGreaterThan(245);
  surface.aoIntensity = 1;
  expect(ambient()).toBe(0);
});

it("derives tangent-space normals and centered height slopes on deformed triangles with mirrored or degenerate UVs", () => {
  const item = painted();
  const hit = rayIndex([item])([0, 0, 0], [0, 0, -1])!;
  const normal = () => detailNormal(hit, [0, 0, 1], 0.5, 0.5);
  const light = () =>
    pixel([item], {}, [
      {
        kind: "directional",
        direction: [-1, 0, 0],
        intensity: 2,
        position: [0, 0, 0],
        color: [1, 0, 0],
      },
    ])[0];
  expect(light()).toBe(0);
  item.maps = { normal: texel(255, 128, 255) };
  expect(normal()[0]).toBeCloseTo(Math.SQRT1_2);
  expect(light()).toBeGreaterThan(120);
  item.uvs = Float32Array.of(1, 0, 0, 0, 0.5, 1);
  expect(normal()[0]).toBeCloseTo(-Math.SQRT1_2);
  item.maps.normal = texel(128, 255, 255);
  item.normalScaleY = -1;
  expect(normal()[1]).toBeCloseTo(-Math.SQRT1_2);
  item.maps = {
    bump: {
      width: 3,
      height: 1,
      rgba: Uint8Array.of(255, 0, 0, 255, 128, 0, 0, 255, 0, 0, 0, 255),
    },
  };
  item.bumpScale = 2;
  expect(normal()[0]).toBeCloseTo(-Math.SQRT1_2);
  item.uvs.fill(0);
  expect(normal()).toEqual([0, 0, 1]);
});

it("snapshots a packed glTF material once, preserves negative normal Y, and displaces before the world transform", () => {
  const color = Uint8Array.of(255, 192, 40, 255);
  const map = new Texture({
    width: 1,
    height: 1,
    data: color,
    filter: "linear",
  });
  const geometry = new BufferGeometry({
    positions: painted().positions,
    uvs: painted().uvs,
    normals: Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1),
  });
  const mat = new StandardMaterial({
    metalRoughnessMap: map,
    normalMap: map,
    normalScale: 0.25,
    normalMapFlipY: true,
    occlusionMap: map,
    emissiveMap: map,
    lightMap: map,
  });
  const mesh = new Mesh(geometry, mat),
    root = new Group();
  root.add(mesh);
  mesh.scale.z = 3;
  try {
    const snapshot = new ModelSnapshot();
    const uri = "data:image/png;base64,AAAA";
    snapshot.textures.set(map.data!, uri);
    snapshot.append(mesh, "Packed");
    const fields = readMaterial({ ...snapshot.items[0] });
    expect(fields.surface?.maps).toMatchObject({
      roughness: uri,
      metalness: uri,
      normal: uri,
    });
    expect(fields.surface?.normalScaleY).toBe(-0.25);
    expect(surfaceUniforms(fields.surface!).normalScaleY).toBe(-0.25);
    expect(surfaceUniforms({ normalScale: 0.3 }).normalScaleY).toBe(0.3);
    expect(() => readMaterial({ surface: { normalScaleY: 11 } })).toThrow();
    const frame = traceScene(
      root,
      new OrthographicCamera(),
      32,
      32,
      false,
      new Map([
        [
          mesh,
          {
            alpha: map,
            displacement: map,
            displacementScale: 0.5,
            displacementBias: 0.25,
          },
        ],
      ]),
    );
    const draw = frame.meshes[0];
    expect(draw.positions[2]).toBeCloseTo(-0.75);
    expect(geometry.positions[2]).toBe(-1);
    expect(draw.maps?.roughness).toBe(draw.maps?.metalness);
    expect(draw.maps?.alpha).toBe(draw.maps?.emissive);
    expect(draw.maps?.normal).toMatchObject({
      filter: "linear",
      wrapS: "clamp-to-edge",
    });
    expect(draw.normalScaleY).toBe(-0.25);
    expect(frame.materialBuffers).toHaveLength(1);
    const payload = structuredClone(frame, { transfer: frame.materialBuffers });
    expect(payload.meshes[0].maps!.roughness!.rgba).toEqual(color);
    expect(draw.maps?.alpha!.rgba.length).toBe(0);
    expect(map.data?.byteLength).toBe(4);
    mat.metalRoughnessMap = null;
    mat.roughnessMap = map;
    expect(factorMaps(mat)).toEqual({ roughness: map, metalness: null });
    const next = object("Mesh", [0, 0, 0]);
    next.surface = fields.surface;
    authoredFinish(mat, next, { metalness: map, normal: map });
    expect(factorMaps(mat)).toEqual({ roughness: null, metalness: map });
    expect(mat.normalScaleY).toBe(-0.25);
  } finally {
    mesh.dispose();
    geometry.dispose();
    mat.dispose();
    map.dispose();
  }
});

it("rejects material snapshots outside the texture limit before copying", () => {
  const map = new Texture({
    width: 4097,
    height: 1,
    data: new Uint8Array(4097 * 4),
  });
  const geometry = new BufferGeometry({
    positions: painted().positions,
    uvs: painted().uvs,
  });
  const material = new StandardMaterial({ metalnessMap: map }),
    mesh = new Mesh(geometry, material);
  const root = new Group();
  root.add(mesh);
  try {
    expect(() => traceScene(root, new OrthographicCamera(), 2, 2)).toThrow(
      /64 MiB/,
    );
  } finally {
    mesh.dispose();
    geometry.dispose();
    material.dispose();
    map.dispose();
  }
});
