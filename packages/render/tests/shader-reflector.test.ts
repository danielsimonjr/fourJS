import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterial, NodeMaterialBuilder } from "@fourjs/materials";
import { Matrix4, Vector3, Vector4 } from "@fourjs/math";
import { Camera, Group, PerspectiveCamera, type Viewport } from "@fourjs/scene";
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

/** A mirror mesh lying on world XZ with its local +Z facing world +Y. */
function mirrorMesh(): Mesh<NodeMaterial> {
  const builder = new NodeMaterialBuilder();
  builder.output.color = builder.vec4(1, 0, 0, 1);
  const mirror = new Mesh(
    planeGeometry({ width: 3, height: 6 }),
    builder.build(),
  );
  mirror.position.set(0, 0, 1.5);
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
function clipOf(camera: Camera, x: number, y: number, z: number): Vector4 {
  return new Vector4()
    .set(x, y, z, 1)
    .applyMatrix4(camera.viewMatrix)
    .applyMatrix4(camera.projectionMatrix);
}

describe("ShaderReflector", () => {
  it("rejects a non-positive resolution scale and non-power-of-two samples", () => {
    expect(() => new ShaderReflector({ resolutionScale: 0 })).toThrow(
      RangeError,
    );
    expect(
      () => new ShaderReflector({ resolutionScale: Number.POSITIVE_INFINITY }),
    ).toThrow(RangeError);
    expect(() => new ShaderReflector({ samples: 3 })).toThrow(RangeError);
    expect(() => new ShaderReflector({ samples: 0 })).toThrow(RangeError);
  });

  it("captures the mirrored scene and reports the projected sampling frame", () => {
    const root = new Group();
    const mirror = mirrorMesh();
    root.add(mirror);
    const reflector = new ShaderReflector({ bounces: false });
    reflector.target = mirror;
    const { renderer, renders } = fakeRenderer("webgl2");
    const camera = sceneCamera();

    expect(
      reflector.update(renderer, root, camera, {
        width: 32,
        height: 24,
        clearColor: [0.05, 0.1, 0.15, 1],
      }),
    ).toBe(true);
    expect(renders).toHaveLength(1);
    expect(renders[0].target).toBe(reflector.capture);
    expect([reflector.capture.width, reflector.capture.height]).toEqual([
      32, 24,
    ]);
    const virtual = renders[0].views[0].camera;
    expect(virtual).toBeDefined();

    // The virtual camera sits at the eye mirrored through the plane.
    const eye = new Vector3().setFromMatrixPosition(
      virtual.transform.worldMatrix,
    );
    expect(eye.x).toBeCloseTo(0, 9);
    expect(eye.y).toBeCloseTo(-1.789, 9);
    expect(eye.z).toBeCloseTo(3.578, 9);

    // The lens rows are the source camera's; the oblique rows map the mirror
    // plane to the near boundary: on-plane clip W is zero, above-plane W is
    // positive, below-plane W is negative.
    const lens = virtual.projectionMatrix.elements;
    const source = camera.projectionMatrix.elements;
    for (const index of [0, 4, 8, 12, 1, 5, 9, 13])
      expect(lens[index]).toBeCloseTo(source[index], 12);
    const onPlane = clipOf(virtual, 0, 0, 1.5);
    // The oblique rows map the mirror plane onto the near boundary (GL keeps
    // z' + w' >= 0): on-plane sits on it, above stays inside, below clips.
    expect(Math.abs(onPlane.z + onPlane.w)).toBeLessThan(1e-6);
    const above = clipOf(virtual, 0, 1, 0);
    expect(above.z + above.w).toBeGreaterThan(0);
    const below = clipOf(virtual, 0, -1, 0);
    expect(below.z + below.w).toBeLessThan(0);

    // For a point on the plane the capture NDC is the source NDC with X
    // negated — the property that makes the projected sample equal r187's
    // default `screenUV.flipX()` sample.
    for (const local of [
      [0, 0, 0],
      [1, -2, 0],
      [-1.4, 2.5, 0],
    ]) {
      const world = new Vector4()
        .set(local[0], local[1], local[2], 1)
        .applyMatrix4(mirror.transform.worldMatrix);
      const sourceClip = clipOf(camera, world.x, world.y, world.z);
      const sampleClip = new Vector4()
        .set(local[0], local[1], local[2], 1)
        .applyMatrix4(reflector.uvProjection);
      expect(sampleClip.x / sampleClip.w).toBeCloseTo(
        -sourceClip.x / sourceClip.w,
        9,
      );
      expect(sampleClip.y / sampleClip.w).toBeCloseTo(
        sourceClip.y / sourceClip.w,
        9,
      );
    }

    expect(reflector.flipY).toBe(false);
    expect(renders[0].views[0].clearColor).toEqual([0.05, 0.1, 0.15, 1]);
    reflector.dispose();
  });

  it("flags the capture's V axis on the WebGPU backend and scales the capture", () => {
    const root = new Group();
    const mirror = mirrorMesh();
    root.add(mirror);
    const reflector = new ShaderReflector({ resolutionScale: 2 });
    reflector.target = mirror;
    const { renderer, renders } = fakeRenderer("webgpu");
    expect(
      reflector.update(renderer, root, sceneCamera(), {
        width: 32,
        height: 24,
      }),
    ).toBe(true);
    expect(renders).toHaveLength(1);
    expect([reflector.capture.width, reflector.capture.height]).toEqual([
      64, 48,
    ]);
    expect(renders[0].views[0].clearColor).toBeUndefined();
    expect(reflector.flipY).toBe(true);
    reflector.dispose();
  });

  it("keeps the previous capture when the eye is on the far side of the plane", () => {
    const root = new Group();
    const mirror = mirrorMesh();
    root.add(mirror);
    const reflector = new ShaderReflector({ target: mirror });
    const { renderer, renders } = fakeRenderer("webgl2");
    const camera = sceneCamera();
    camera.position.set(0, -1.789, 3.578);

    expect(
      reflector.update(renderer, root, camera, { width: 32, height: 24 }),
    ).toBe(false);
    expect(renders).toHaveLength(0);
    reflector.dispose();
  });

  it("refuses nested captures with bounces disabled and allows one with bounces on", () => {
    const root = new Group();
    const mirror = mirrorMesh();
    root.add(mirror);
    const camera = sceneCamera();
    const output = { width: 32, height: 24 };

    const closed = new ShaderReflector({ target: mirror, bounces: false });
    let nestedClosed: boolean | undefined;
    let closedDepth = 0;
    const closedFake = fakeRenderer("webgl2", () => {
      if (closedDepth++ === 0)
        nestedClosed = closed.update(closedFake.renderer, root, camera, output);
      closedDepth -= 1;
    });
    expect(closed.update(closedFake.renderer, root, camera, output)).toBe(true);
    expect(nestedClosed).toBe(false);
    closed.dispose();

    const bouncing = new ShaderReflector({ target: mirror, bounces: true });
    let nestedBounced = false;
    let bouncedDepth = 0;
    const bouncedFake = fakeRenderer("webgl2", () => {
      if (bouncedDepth++ === 0)
        nestedBounced ||= bouncing.update(
          bouncedFake.renderer,
          root,
          camera,
          output,
        );
      bouncedDepth -= 1;
    });
    expect(bouncing.update(bouncedFake.renderer, root, camera, output)).toBe(
      true,
    );
    expect(nestedBounced).toBe(true);
    bouncing.dispose();
  });

  it("refuses to update a disposed capture or a malformed output size", () => {
    const reflector = new ShaderReflector();
    const { renderer } = fakeRenderer("webgl2");
    expect(() =>
      reflector.update(renderer, new Group(), sceneCamera(), {
        width: 0,
        height: 24,
      }),
    ).toThrow(RangeError);
    expect(() =>
      reflector.update(renderer, new Group(), sceneCamera(), {
        width: 32,
        height: Number.NaN,
      }),
    ).toThrow(RangeError);
    reflector.dispose();
    expect(reflector.capture.disposed).toBe(true);
    expect(() =>
      reflector.update(renderer, new Group(), sceneCamera(), {
        width: 32,
        height: 24,
      }),
    ).toThrow(/disposed/);
  });

  it("builds a sampling graph whose uniforms the material accepts", () => {
    const material = new NodeMaterialBuilder();
    const capture = new RenderTarget({ width: 4, height: 4 });
    material.output.color = shaderReflectorSample(
      material,
      capture.colorTexture,
    );
    const built = material.build();
    const projection = new Matrix4();
    built.setUniform(SHADER_REFLECTOR_PROJECTION, projection.toArray());
    built.setUniform(SHADER_REFLECTOR_FLIP, -1);
    expect(() => built.setUniform("shaderReflectorMissing", 1)).toThrow(
      /no uniform/,
    );
    capture.dispose();
    built.dispose();
  });
});
