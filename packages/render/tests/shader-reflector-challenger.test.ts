import { planeGeometry } from "@fourjs/geometry";
import {
  NodeMaterial,
  NodeMaterialBuilder,
  analyzeShaderGraph,
} from "@fourjs/materials";
import { Matrix4, Vector3, Vector4 } from "@fourjs/math";
import { Group, PerspectiveCamera, type Viewport } from "@fourjs/scene";
import { describe, expect, it, vi } from "vitest";
import {
  Mesh,
  NullRenderer,
  RenderTarget,
  SHADER_REFLECTOR_FLIP,
  SHADER_REFLECTOR_PROJECTION,
  ShaderReflector,
  shaderReflectorSample,
  type Renderer,
} from "../src/index.js";

interface RenderRecord {
  views: readonly Viewport[];
  target: RenderTarget | null;
}

/** A NullRenderer whose backend name and render record are test-controlled. */
function fakeRenderer(
  backend: string,
  onRender?: (record: RenderRecord) => void,
): { renderer: Renderer; renders: RenderRecord[] } {
  const renderer = new NullRenderer();
  Object.defineProperty(renderer, "capabilities", {
    value: { ...renderer.capabilities, backend },
  });
  const renders: RenderRecord[] = [];
  return {
    renderer: Object.assign(renderer, {
      render: vi.fn(
        (
          _root: Parameters<Renderer["render"]>[0],
          views: readonly Viewport[],
          _interpolation: Parameters<Renderer["render"]>[2],
          target: RenderTarget | null,
        ) => {
          const record = { views, target };
          renders.push(record);
          onRender?.(record);
        },
      ),
    }),
    renders,
  };
}

function mirrorMaterial(): NodeMaterialBuilder {
  const builder = new NodeMaterialBuilder();
  builder.output.color = builder.vec4(1, 0, 0, 1);
  return builder;
}

/** A mirror mesh lying on world XZ with its local +Z facing world +Y. */
function mirrorMesh(y = 0, x = 0, z = 1.5): Mesh<NodeMaterial> {
  const mirror = new Mesh(
    planeGeometry({ width: 3, height: 6 }),
    mirrorMaterial().build(),
  );
  mirror.position.set(x, y, z);
  mirror.rotation.setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
  return mirror;
}

function sceneCamera(): PerspectiveCamera {
  const camera = new PerspectiveCamera({
    fieldOfView: (50 * Math.PI) / 180,
    aspect: 32 / 24,
    autoAspect: false,
    near: 0.1,
    far: 50,
  });
  camera.position.set(0, 1.789, 3.578);
  camera.lookAt(new Vector3(0, 0, 0));
  camera.updateViewMatrix();
  return camera;
}

/** Raw homogeneous clip coordinates of a world point through one camera. */
function clipOf(
  camera: { viewMatrix: Matrix4; projectionMatrix: Matrix4 },
  x: number,
  y: number,
  z: number,
): Vector4 {
  return new Vector4()
    .set(x, y, z, 1)
    .applyMatrix4(camera.viewMatrix)
    .applyMatrix4(camera.projectionMatrix);
}

/**
 * Runs one capture for a target mesh at a nonzero world position and asserts
 * the property the whole sampling scheme rests on: for any point of the mirror
 * plane, the NDC the capture camera gives it is the source camera's NDC with X
 * negated. A plane pinned to the origin would pass with the eye translation
 * dropped; a translated plane does not.
 */
function expectOnPlaneFlip(
  camera: PerspectiveCamera,
  mirror: Mesh<NodeMaterial>,
): void {
  const root = new Group();
  root.add(mirror);
  const reflector = new ShaderReflector({ bounces: false });
  reflector.target = mirror;
  const { renderer, renders } = fakeRenderer("webgl2");
  try {
    expect(
      reflector.update(renderer, root, camera, { width: 32, height: 24 }),
    ).toBe(true);
    expect(renders).toHaveLength(1);
    const world = mirror.transform.worldMatrix;
    for (const local of [
      [0, 0, 0],
      [1, -2, 0],
      [-1.4, 2.5, 0],
    ]) {
      const p = new Vector4()
        .set(local[0], local[1], local[2], 1)
        .applyMatrix4(world);
      const source = clipOf(camera, p.x, p.y, p.z);
      const sample = new Vector4()
        .set(local[0], local[1], local[2], 1)
        .applyMatrix4(reflector.uvProjection);
      expect(sample.w, `w at ${local.join(",")}`).not.toBe(0);
      expect(sample.x / sample.w).toBeCloseTo(-source.x / source.w, 9);
      expect(sample.y / sample.w).toBeCloseTo(source.y / source.w, 9);
    }
  } finally {
    reflector.dispose();
  }
}

describe("ShaderReflector challenger", () => {
  it("keeps the on-plane flip for a mirror lifted off the world origin", () => {
    const camera = new PerspectiveCamera({
      fieldOfView: (50 * Math.PI) / 180,
      aspect: 32 / 24,
      autoAspect: false,
      near: 0.1,
      far: 50,
    });
    camera.position.set(0, 2.789, 3.578);
    camera.lookAt(new Vector3(0, 1, 0));
    camera.updateViewMatrix();
    expectOnPlaneFlip(camera, mirrorMesh(1));
  });

  it("keeps the on-plane flip for a mirror translated along its own plane", () => {
    const camera = sceneCamera();
    expectOnPlaneFlip(camera, mirrorMesh(0, 2.5, 1.5));
  });

  it("keeps the on-plane flip when the source camera has a tiled view offset", () => {
    const camera = sceneCamera();
    // Asymmetric lens: the sampling frame has to carry the tile's shift too.
    camera.setViewOffset(64, 24, 32, 0, 32, 24);
    camera.updateViewMatrix();
    expectOnPlaneFlip(camera, mirrorMesh(0));
  });

  it("mirrors the eye through a translated plane, not through y = 0", () => {
    const root = new Group();
    const mirror = mirrorMesh(1);
    root.add(mirror);
    const reflector = new ShaderReflector({ target: mirror, bounces: false });
    const { renderer, renders } = fakeRenderer("webgl2");
    const camera = new PerspectiveCamera({
      fieldOfView: (50 * Math.PI) / 180,
      aspect: 32 / 24,
      autoAspect: false,
      near: 0.1,
      far: 50,
    });
    camera.position.set(0.75, 2.789, 3.578);
    camera.lookAt(new Vector3(0.75, 1, 0));
    camera.updateViewMatrix();
    try {
      expect(
        reflector.update(renderer, root, camera, { width: 32, height: 24 }),
      ).toBe(true);
      const virtual = renders[0].views[0].camera;
      const eye = new Vector3().setFromMatrixPosition(
        virtual.transform.worldMatrix,
      );
      // Reflecting (0.75, 2.789, 3.578) through y = 1 gives y = -0.789.
      expect(eye.x).toBeCloseTo(0.75, 9);
      expect(eye.y).toBeCloseTo(-0.789, 9);
      expect(eye.z).toBeCloseTo(3.578, 9);
    } finally {
      reflector.dispose();
    }
  });

  it("keeps the on-plane flip when the mirror is a nested child transform", () => {
    const parent = new Group();
    parent.position.set(0.5, 1, -0.25);
    parent.rotation.setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
    const mirror = new Mesh(
      planeGeometry({ width: 3, height: 6 }),
      mirrorMaterial().build(),
    );
    parent.add(mirror);
    const camera = new PerspectiveCamera({
      fieldOfView: (50 * Math.PI) / 180,
      aspect: 32 / 24,
      autoAspect: false,
      near: 0.1,
      far: 50,
    });
    camera.position.set(0.5, 2.5, 3.5);
    camera.lookAt(new Vector3(0.5, 1, 0));
    camera.updateViewMatrix();
    expectOnPlaneFlip(camera, mirror);
  });

  it("reports the capture row order per backend and leaves it alone on refusal", () => {
    const root = new Group();
    const mirror = mirrorMesh(0);
    root.add(mirror);
    const reflector = new ShaderReflector({ target: mirror });

    const webgl = fakeRenderer("webgl2");
    const camera = sceneCamera();
    try {
      expect(
        reflector.update(webgl.renderer, root, camera, {
          width: 32,
          height: 24,
        }),
      ).toBe(true);
      expect(reflector.flipY).toBe(false);

      const webgpu = fakeRenderer("webgpu");
      expect(
        reflector.update(webgpu.renderer, root, camera, {
          width: 32,
          height: 24,
        }),
      ).toBe(true);
      expect(reflector.flipY).toBe(true);

      // A refused update keeps the last successful capture's flags, the way it
      // keeps the last capture's pixels.
      const before = reflector.uvProjection.toArray();
      expect(
        reflector.update(fakeRenderer("webgl2").renderer, root, camera, {
          width: 32,
          height: 24,
        }),
      ).toBe(true);
      const refused = sceneCamera();
      refused.position.set(0, -1.789, 3.578);
      refused.updateViewMatrix();
      expect(
        reflector.update(webgl.renderer, root, refused, {
          width: 32,
          height: 24,
        }),
      ).toBe(false);
      expect(reflector.flipY).toBe(false);
      expect(
        reflector.uvProjection.toArray().every((v, i) => v === before[i]),
      ).toBe(true);
    } finally {
      reflector.dispose();
    }
  });

  it("rounds the capture size and refuses to fall below one texel", () => {
    const root = new Group();
    const mirror = mirrorMesh(0);
    root.add(mirror);
    const reflector = new ShaderReflector({
      target: mirror,
      resolutionScale: 0.5,
    });
    const { renderer } = fakeRenderer("webgl2");
    try {
      expect(
        reflector.update(renderer, root, sceneCamera(), {
          width: 33,
          height: 25,
        }),
      ).toBe(true);
      // round(33 * 0.5) = 17, round(25 * 0.5) = 13 — not a floor or a ceil.
      expect([reflector.capture.width, reflector.capture.height]).toEqual([
        17, 13,
      ]);
      expect(
        reflector.update(renderer, root, sceneCamera(), {
          width: 1,
          height: 1,
        }),
      ).toBe(true);
      expect([reflector.capture.width, reflector.capture.height]).toEqual([
        1, 1,
      ]);
    } finally {
      reflector.dispose();
    }
  });

  it("accepts r187's deprecated `resolution` spelling and lets it win", () => {
    // r187's `ReflectorBaseNode` assigns `resolutionScale` first and then
    // overwrites it from `parameters.resolution`, warning once.
    expect(new ShaderReflector({ resolution: 2 }).resolutionScale).toBe(2);
    expect(
      new ShaderReflector({ resolution: 2, resolutionScale: 4 })
        .resolutionScale,
    ).toBe(2);
    expect(new ShaderReflector({ resolutionScale: 4 }).resolutionScale).toBe(4);
    expect(() => new ShaderReflector({ resolution: 0 })).toThrow(RangeError);
  });

  it("passes the requested sample count into the capture target", () => {
    for (const samples of [1, 2, 4, 8]) {
      const reflector = new ShaderReflector({ samples });
      expect(reflector.capture.samples, `samples ${samples}`).toBe(samples);
      reflector.dispose();
    }
    expect(new ShaderReflector().capture.samples).toBe(1);
  });

  it("hides only the target node during the capture and restores its visibility", () => {
    const root = new Group();
    const mirror = mirrorMesh(0);
    const sibling = new Mesh(
      planeGeometry({ width: 1, height: 1 }),
      mirrorMaterial().build(),
    );
    root.add(mirror, sibling);
    const reflector = new ShaderReflector({ target: mirror });
    const seen: boolean[] = [];
    const { renderer } = fakeRenderer("webgl2", () => {
      seen.push(mirror.visible, sibling.visible);
    });
    try {
      for (const start of [true, false]) {
        seen.length = 0;
        mirror.visible = start;
        expect(
          reflector.update(renderer, root, sceneCamera(), {
            width: 16,
            height: 16,
          }),
        ).toBe(true);
        // Mirror hidden for the capture, sibling untouched, and the mirror's
        // own prior state — not a hard-coded `true` — restored afterwards.
        expect(seen, `mirror started ${start}`).toEqual([false, true]);
        expect(mirror.visible, `mirror started ${start}`).toBe(start);
      }
    } finally {
      mirror.visible = true;
      sibling.material.dispose();
      reflector.dispose();
    }
  });

  it("restores mirror visibility when the capture render throws", () => {
    const root = new Group();
    const mirror = mirrorMesh(0);
    root.add(mirror);
    const reflector = new ShaderReflector({ target: mirror });
    const renderer = new NullRenderer();
    Object.defineProperty(renderer, "capabilities", {
      value: { ...renderer.capabilities, backend: "webgl2" },
    });
    const boom = Object.assign(renderer, {
      render: vi.fn(() => {
        throw new Error("capture failed");
      }),
    }) as unknown as Renderer;
    try {
      expect(() =>
        reflector.update(boom, root, sceneCamera(), {
          width: 16,
          height: 16,
        }),
      ).toThrow(/capture failed/);
      expect(mirror.visible).toBe(true);
      // The reentrancy counter must be released too, or every later capture is
      // refused once `bounces: false` is set.
      reflector.dispose();
      const open = new ShaderReflector({ target: mirror, bounces: true });
      const { renderer: normal, renders } = fakeRenderer("webgl2");
      expect(
        open.update(normal, root, sceneCamera(), { width: 8, height: 8 }),
      ).toBe(true);
      expect(renders).toHaveLength(1);
      open.dispose();
    } finally {
      reflector.dispose();
    }
  });

  it("uses r187's default target: an identity node, so the plane is z = 0 facing +Z", () => {
    const root = new Group();
    const reflector = new ShaderReflector({ bounces: false });
    const { renderer, renders } = fakeRenderer("webgl2");
    const camera = sceneCamera();
    try {
      // No target means `new Object3D()` at identity whose local +Z is the
      // normal, exactly as r187's `ReflectorBaseNode` default produces: the
      // plane is z = 0, not the world XZ ground.
      expect(
        reflector.update(renderer, root, camera, { width: 16, height: 16 }),
      ).toBe(true);
      const virtual = renders[0].views[0].camera;
      const eye = new Vector3().setFromMatrixPosition(
        virtual.transform.worldMatrix,
      );
      expect(eye.x).toBeCloseTo(0, 9);
      expect(eye.y).toBeCloseTo(1.789, 9);
      expect(eye.z).toBeCloseTo(-3.578, 9);
    } finally {
      reflector.dispose();
    }
  });

  it("refuses an eye on or behind the plane and captures in front of it", () => {
    // An identity target puts the plane at exactly z = 0 with constant 0, so the
    // boundary is exact rather than float noise: r187 skips on
    // `_view.dot(_normal) > 0`, which this side words as "distance > 0".
    const root = new Group();
    const target = new Mesh(
      planeGeometry({ width: 4, height: 4 }),
      mirrorMaterial().build(),
    );
    root.add(target);
    const reflector = new ShaderReflector({ target, bounces: false });
    const { renderer, renders } = fakeRenderer("webgl2");
    try {
      for (const [z, expected, label] of [
        [0, false, "on the plane"],
        [-2, false, "behind the plane"],
        [3.578, true, "in front of the plane"],
      ] as const) {
        renders.length = 0;
        const camera = new PerspectiveCamera({
          fieldOfView: (50 * Math.PI) / 180,
          aspect: 1,
          autoAspect: false,
          near: 0.1,
          far: 50,
        });
        camera.position.set(0, 1.789, z);
        camera.lookAt(new Vector3(0, 1.789, -10));
        camera.updateViewMatrix();
        expect(
          reflector.update(renderer, root, camera, { width: 16, height: 16 }),
          label,
        ).toBe(expected);
        expect(renders.length, `${label} renders`).toBe(expected ? 1 : 0);
      }
    } finally {
      reflector.dispose();
    }
  });

  it("refuses a resolution scale that is neither finite nor positive", () => {
    for (const resolutionScale of [
      0,
      -1,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      Number.NaN,
    ])
      expect(
        () => new ShaderReflector({ resolutionScale }),
        `resolutionScale ${resolutionScale}`,
      ).toThrow(RangeError);
    // 0.5 is a legitimate downscale, not a rejected non-integer.
    expect(new ShaderReflector({ resolutionScale: 0.5 }).resolutionScale).toBe(
      0.5,
    );
  });

  it("refuses a sample count that is not a positive power of two", () => {
    for (const samples of [
      0,
      -2,
      3,
      6,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
    ])
      expect(
        () => new ShaderReflector({ samples }),
        `samples ${samples}`,
      ).toThrow(RangeError);
  });

  it("passes the output clear colour to the capture and clears nothing when omitted", () => {
    const root = new Group();
    const mirror = mirrorMesh(0);
    root.add(mirror);
    const reflector = new ShaderReflector({ target: mirror, bounces: false });
    const { renderer, renders } = fakeRenderer("webgl2");
    const clearColor: [number, number, number, number] = [0.05, 0.1, 0.15, 1];
    try {
      expect(
        reflector.update(renderer, root, sceneCamera(), {
          width: 16,
          height: 16,
          clearColor,
        }),
      ).toBe(true);
      // A copy, not the caller's array: the viewport must not alias the caller's
      // mutation of `output.clearColor` between frames.
      expect(renders[0].views[0].clearColor).toEqual(clearColor);
      expect(renders[0].views[0].clearColor).not.toBe(clearColor);
      clearColor[0] = 0.9;
      expect(renders[0].views[0].clearColor?.[0]).toBe(0.05);

      expect(
        reflector.update(renderer, root, sceneCamera(), {
          width: 16,
          height: 16,
        }),
      ).toBe(true);
      expect(renders[1].views[0].clearColor).toBeUndefined();
    } finally {
      reflector.dispose();
    }
  });

  it("builds a sampler graph that biases clip space into texture space", () => {
    const builder = new NodeMaterialBuilder();
    const capture = new RenderTarget({ width: 4, height: 4 });
    try {
      builder.output.color = shaderReflectorSample(
        builder,
        capture.colorTexture,
      );
      const { reflection } = analyzeShaderGraph(builder.graph());
      // The two uniforms the host must copy after each capture.
      expect(
        reflection.uniforms.map((uniform) => uniform.name).sort(),
        "sampler uniforms",
      ).toEqual([SHADER_REFLECTOR_FLIP, SHADER_REFLECTOR_PROJECTION].sort());
      const projection = reflection.uniforms.find(
        (uniform) => uniform.name === SHADER_REFLECTOR_PROJECTION,
      );
      expect(projection?.type).toBe("mat4");
      const flip = reflection.uniforms.find(
        (uniform) => uniform.name === SHADER_REFLECTOR_FLIP,
      );
      expect(flip?.type).toBe("float");
      // The graph reads the mirror's own vertex position, not a screen UV.
      expect(reflection.attributes, "sampler attributes").toEqual(["position"]);
      expect(reflection.textures).toHaveLength(1);
    } finally {
      capture.dispose();
    }
  });
});
