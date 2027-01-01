import { describe, expect, it } from "vitest";
import { encodeFloat16 } from "fourJS/core";
import { BufferGeometry } from "fourJS/geometry";
import { StandardMaterial } from "fourJS/materials";
import { Vector3 } from "fourJS/math";
import { Mesh, Texture, liveTextureCount } from "fourJS/render";
import { Group, PerspectiveCamera } from "fourJS/scene";
import { createAssembly } from "../../examples/editor/assemblies.js";
import { openProject } from "../../examples/editor/formats.js";
import type { SurfaceOptions } from "../../examples/editor/material-options.js";
import { decodeHDR } from "../../examples/editor/panorama.js";
import { traceImage } from "../../examples/editor/path-tracer.js";
import { pointDisplay } from "../../examples/editor/point-display.js";
import { object } from "../../examples/editor/project.js";
import { traceScene, traceWorld } from "../../examples/editor/trace-scene.js";
import { initialSettings } from "../../examples/editor/types.js";

function renderCenter(root: Group, width = 16, height = 16) {
  const camera = new PerspectiveCamera({
    fieldOfView: Math.PI / 3,
    aspect: width / height,
    near: 0.1,
    far: 100,
  });
  camera.position.set(0, 0, 5);
  camera.lookAt(new Vector3(0, 0, 0));
  const scene = traceScene(root, camera, width, height);
  const world = traceWorld(
    { ...initialSettings, backgroundMode: "color", background: "#000000" },
    {},
  );
  const out = traceImage({
    width,
    height,
    samples: 4,
    exposure: 1,
    shadows: false,
    toneMapping: "none",
    background: [0, 0, 0],
    scene,
    world,
  });
  const cx = Math.floor(width / 2);
  const cy = Math.floor(height / 2);
  const idx = (cy * width + cx) * 4;
  return {
    center: [out[idx], out[idx + 1], out[idx + 2], out[idx + 3]],
    corner: [out[0], out[1], out[2], out[3]],
    scene,
  };
}

describe("editor CPU path tracer sprites, lines, and point clouds", () => {
  it("renders camera-facing EditorSprite quads in the CPU path tracer", () => {
    const before = liveTextureCount();
    const item = object("Sprite", [0, 0, 0]);
    item.color = "#ff2020";
    item.scale = [2, 2, 1];
    const white = new Texture({
      width: 1,
      height: 1,
      data: Uint8Array.of(255, 255, 255, 255),
    });
    const part = createAssembly(item, white);
    const root = new Group();
    try {
      part.pose(item, initialSettings);
      root.add(part.root);
      const { center, corner, scene } = renderCenter(root);
      expect(scene.meshes).toHaveLength(1);
      expect(center[0]).toBeGreaterThan(200);
      expect(center[1]).toBeLessThan(80);
      expect(center[2]).toBeLessThan(80);
      expect(corner[0]).toBeLessThan(10);
    } finally {
      part.dispose();
      white.dispose();
    }
    expect(liveTextureCount()).toBe(before);
  });

  it("renders line segments as screen-aligned ribbons in the CPU path tracer", () => {
    const geometry = new BufferGeometry({
      positions: new Float32Array([-2, 0, 0, 2, 0, 0]),
      mode: "lines",
    });
    const material = new StandardMaterial({
      baseColor: [0.1, 0.9, 0.2, 1],
      unlit: true,
    });
    const line = new Mesh(geometry, material);
    const root = new Group();
    root.add(line);
    try {
      const { center, corner, scene } = renderCenter(root, 24, 24);
      expect(scene.meshes).toHaveLength(1);
      expect(center[1]).toBeGreaterThan(150);
      expect(center[0]).toBeLessThan(100);
      expect(corner[1]).toBeLessThan(10);
    } finally {
      line.dispose();
      geometry.dispose();
      material.dispose();
    }
  });

  it("renders PointCloud sprites with vertex colors in the CPU path tracer", () => {
    const geometry = new BufferGeometry({
      positions: new Float32Array([0, 0, 0]),
      colors: new Float32Array([0.1, 0.2, 1, 1]),
      mode: "points",
    });
    const material = new StandardMaterial({
      baseColor: [1, 1, 1, 1],
      vertexColors: true,
    });
    const display = pointDisplay(geometry);
    const anchor = new Group();
    const root = new Group();
    root.add(anchor);
    try {
      display.update(
        material,
        { pointSize: 8, sizeAttenuation: false },
        [1, 1, 1, 1],
        0,
      );
      root.add(display.cloud);
      const { center, corner, scene } = renderCenter(root, 24, 24);
      expect(scene.meshes).toHaveLength(1);
      expect(center[2]).toBeGreaterThan(180);
      expect(center[0]).toBeLessThan(120);
      expect(corner[2]).toBeLessThan(10);
    } finally {
      display.dispose();
      material.dispose();
      geometry.dispose();
    }
  });
});

describe("editor point size in Render Image", () => {
  it("traces the authored points at the size of the viewport", () => {
    const geometry = new BufferGeometry({
      positions: new Float32Array([0, 0, 0]),
      mode: "points",
    });
    const material = new StandardMaterial();
    const mesh = new Mesh(geometry, material);
    const display = pointDisplay(geometry);
    const root = new Group();
    root.add(mesh);
    const camera = new PerspectiveCamera({
      fieldOfView: Math.PI / 3,
      aspect: 1,
    });
    camera.position.z = 5;
    const width = (options: SurfaceOptions, authoring: boolean) => {
      display.update(material, options, [1, 1, 1, 1], 0);
      display.display(mesh, authoring);
      const { positions } = traceScene(root, camera, 128, 128).meshes[0];
      const xs = positions.filter((_, i) => i % 3 === 0);
      return Math.max(...xs) - Math.min(...xs);
    };
    try {
      for (const options of [
        {},
        { pointSize: 20 },
        { pointSize: 8, sizeAttenuation: true },
      ])
        expect(width(options, true), JSON.stringify(options)).toBeCloseTo(
          width(options, false),
          6,
        );
      expect(width({ pointSize: 20 }, true)).toBeGreaterThan(
        width({ pointSize: 2 }, true),
      );
    } finally {
      display.dispose();
      mesh.dispose();
      material.dispose();
      geometry.dispose();
    }
  });
});

describe("editor Object JSON 6-face CubeTexture world conversion", () => {
  it("converts an SDR 6-face CubeTexture scene background/environment into an equirectangular panorama", async () => {
    const face = (r: number, g: number, b: number) => ({
      width: 2,
      height: 2,
      type: "Uint8Array",
      data: [r, g, b, 255, r, g, b, 255, r, g, b, 255, r, g, b, 255],
    });
    const doc = {
      metadata: { type: "Object", version: 4.7 },
      images: [
        {
          uuid: "cube-img",
          url: [
            face(255, 0, 0), // +X red
            face(0, 255, 0), // -X green
            face(0, 0, 255), // +Y blue
            face(255, 255, 0), // -Y yellow
            face(255, 0, 255), // +Z magenta
            face(0, 255, 255), // -Z cyan
          ],
        },
      ],
      textures: [
        {
          uuid: "cube-tex",
          image: "cube-img",
          mapping: 301,
          colorSpace: "srgb",
        },
      ],
      object: {
        uuid: "scene",
        type: "Scene",
        name: "CubeWorld",
        background: "cube-tex",
        environment: "cube-tex",
        children: [],
      },
    };
    const project = await openProject([
      new File([JSON.stringify(doc)], "cube-world.json"),
    ]);
    expect(project.settings?.backgroundMode).toBe("equirectangular");
    expect(project.settings?.backgroundImage).toMatch(
      /^data:image\/png;base64,/,
    );
    expect(project.settings?.environment).toBe("background");
  });

  it("converts an HDR float16 6-face CubeTexture environment into an RGBE panorama", async () => {
    const h = (v: number) => encodeFloat16(v);
    const face = (r: number, g: number, b: number) => ({
      width: 2,
      height: 2,
      type: "Uint16Array",
      data: [
        h(r),
        h(g),
        h(b),
        h(1),
        h(r),
        h(g),
        h(b),
        h(1),
        h(r),
        h(g),
        h(b),
        h(1),
        h(r),
        h(g),
        h(b),
        h(1),
      ],
    });
    const doc = {
      metadata: { type: "Object", version: 4.7 },
      images: [
        {
          uuid: "hdr-cube-img",
          url: [
            face(4, 0, 0),
            face(0, 4, 0),
            face(0, 0, 4),
            face(4, 4, 0),
            face(4, 0, 4),
            face(0, 4, 4),
          ],
        },
      ],
      textures: [
        {
          uuid: "hdr-cube-tex",
          image: "hdr-cube-img",
          mapping: 301,
          type: 1016,
          format: 1023,
          colorSpace: "srgb-linear",
        },
      ],
      object: {
        uuid: "scene",
        type: "Scene",
        name: "HdrCubeWorld",
        environment: "hdr-cube-tex",
        children: [],
      },
    };
    const project = await openProject([
      new File([JSON.stringify(doc)], "hdr-cube-world.json"),
    ]);
    expect(project.settings?.environment).toBe("equirectangular");
    expect(project.settings?.environmentImage).toMatch(
      /^data:image\/vnd\.radiance;base64,/,
    );
    const restored = await decodeHDR(project.settings!.environmentImage!);
    try {
      expect(restored.width).toBe(8);
      expect(restored.height).toBe(4);
      const floats = new Float32Array(
        restored.data!.buffer,
        restored.data!.byteOffset,
        restored.data!.byteLength / 4,
      );
      expect(Math.max(...floats)).toBeGreaterThan(3.5);
    } finally {
      restored.dispose();
    }
  });
});
