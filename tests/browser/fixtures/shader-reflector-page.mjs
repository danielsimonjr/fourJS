/**
 * r187 `ReflectorNode` comparison on WebGL2 and WebGPU. Both engines render
 * the same mirror-on-ground scene: the mirror quad samples a planar reflection
 * (fourJS through `ShaderReflector`'s capture, r187 through the `ReflectorNode`
 * on a `MeshBasicNodeMaterial`), a red sphere floats above the plane, and a
 * green ground quad lies directly visible behind the mirror. Two named texels
 * — one on the mirror showing the sphere's reflection, one on the ground — are
 * read back from both engines' half-float targets and compared with the CPU
 * oracle in `shader-reflector-expected.mjs`.
 */
import { planeGeometry, sphereGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { Vector3 } from "@fourjs/math";
import {
  Mesh,
  RenderTarget,
  SHADER_REFLECTOR_FLIP,
  SHADER_REFLECTOR_PROJECTION,
  ShaderReflector,
  shaderReflectorSample,
} from "@fourjs/render";
import {
  PerspectiveCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import * as T from "three/webgpu";
import { ReflectorNode, vec4 } from "three/tsl";
import {
  CAMERA,
  CLEAR_COLOR,
  GROUND,
  GROUND_COLOR,
  MIRROR,
  OUTPUT,
  SPHERE,
  SPHERE_COLOR,
  reflectorExpectedRows,
} from "./shader-reflector-expected.mjs";

/** Lays a fourJS quad onto the XZ ground with its local +Z facing world +Y. */
function tiltXZQuadNative(mesh) {
  mesh.rotation.setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
  return mesh;
}

/** The same orientation on an r187 object, whose rotation is an Euler triple. */
function tiltXZQuadReference(mesh) {
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}

function flatNodeMaterial(color) {
  const builder = new NodeMaterialBuilder();
  builder.output.color = builder.vec4(color[0], color[1], color[2], 1);
  return builder.build();
}

function refMaterialFor(node) {
  const material = new T.MeshBasicNodeMaterial();
  material.colorNode = node;
  return material;
}

window.shaderReflectorProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({
    canvas: document.createElement("canvas"),
    reversedDepthBuffer: false,
  });
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  await ref.init();
  ref.outputColorSpace = T.LinearSRGBColorSpace;
  ref.setClearColor(
    new T.Color(CLEAR_COLOR[0], CLEAR_COLOR[1], CLEAR_COLOR[2]),
    CLEAR_COLOR[3],
  );

  // fourJS scene. The reflector exists first so the mirror material can
  // reference its capture texture; the mirror mesh becomes the plane target
  // right after, the way r187's mesh.add(target) links its target Object3D.
  const reflector = new ShaderReflector({ bounces: false });
  const mirrorBuilder = new NodeMaterialBuilder();
  mirrorBuilder.output.color = shaderReflectorSample(
    mirrorBuilder,
    reflector.capture.colorTexture,
  );
  const mirrorMaterial = mirrorBuilder.build();
  const mirror = new Mesh(
    planeGeometry({ width: MIRROR.width, height: MIRROR.depth }),
    mirrorMaterial,
  );
  mirror.position.set(...MIRROR.center);
  tiltXZQuadNative(mirror);
  const ground = new Mesh(
    planeGeometry({ width: GROUND.width, height: GROUND.depth }),
    flatNodeMaterial(GROUND_COLOR),
  );
  ground.position.set(...GROUND.center);
  tiltXZQuadNative(ground);
  const sphere = new Mesh(
    sphereGeometry({
      radius: SPHERE.radius,
      widthSegments: 48,
      heightSegments: 24,
    }),
    flatNodeMaterial(SPHERE_COLOR),
  );
  sphere.position.set(...SPHERE.center);
  const scene = new Scene();
  scene.add(mirror, ground, sphere);
  reflector.target = mirror;

  const camera = new PerspectiveCamera({
    fieldOfView: CAMERA.fieldOfViewRadians,
    aspect: CAMERA.aspect,
    autoAspect: false,
    near: CAMERA.near,
    far: CAMERA.far,
  });
  camera.position.set(...CAMERA.eye);
  camera.lookAt(new Vector3(...CAMERA.lookAt));
  resolveWorldTransforms(camera);

  // r187 scene: same geometry, same colors, the reflector target Object3D
  // added as a child of the mirror mesh so it shares the mirror's rotation.
  const refScene = new T.Scene();
  const reflectorTarget = new T.Object3D();
  const refMirrorMaterial = refMaterialFor(
    new ReflectorNode({ target: reflectorTarget, bounces: false }),
  );
  const refMirror = new T.Mesh(
    new T.PlaneGeometry(MIRROR.width, MIRROR.depth),
    refMirrorMaterial,
  );
  refMirror.position.set(...MIRROR.center);
  tiltXZQuadReference(refMirror);
  refMirror.add(reflectorTarget);
  refScene.add(refMirror);
  const refSphere = new T.Mesh(
    new T.SphereGeometry(SPHERE.radius, 48, 24),
    refMaterialFor(vec4(...SPHERE_COLOR)),
  );
  refSphere.position.set(...SPHERE.center);
  refScene.add(refSphere);
  const refGround = new T.Mesh(
    new T.PlaneGeometry(GROUND.width, GROUND.depth),
    refMaterialFor(vec4(...GROUND_COLOR)),
  );
  refGround.position.set(...GROUND.center);
  tiltXZQuadReference(refGround);
  refScene.add(refGround);

  const refCamera = new T.PerspectiveCamera(
    (CAMERA.fieldOfViewRadians * 180) / Math.PI,
    CAMERA.aspect,
    CAMERA.near,
    CAMERA.far,
  );
  refCamera.position.set(...CAMERA.eye);
  refCamera.lookAt(new T.Vector3(...CAMERA.lookAt));

  const outputTarget = new RenderTarget({
    width: OUTPUT.width,
    height: OUTPUT.height,
    format: "rgba16float",
  });
  const rt = new T.RenderTarget(OUTPUT.width, OUTPUT.height, {
    type: T.HalfFloatType,
  });

  const rows = [];
  try {
    const expected = reflectorExpectedRows();
    // One capture, then one sampling frame, per engine — r187 runs its capture
    // inside the same render call through `ReflectorNode`'s updateBefore.
    if (
      !reflector.update(native, scene, camera, {
        width: OUTPUT.width,
        height: OUTPUT.height,
        clearColor: CLEAR_COLOR,
      })
    )
      throw new Error("The reflector faced away from the probe camera.");
    mirrorMaterial.setUniform(
      SHADER_REFLECTOR_PROJECTION,
      reflector.uvProjection.toArray(),
    );
    mirrorMaterial.setUniform(SHADER_REFLECTOR_FLIP, reflector.flipY ? -1 : 1);
    native.render(
      scene,
      [{ ...createFullscreenViewport(camera), clearColor: CLEAR_COLOR }],
      undefined,
      outputTarget,
    );
    ref.setRenderTarget(rt);
    ref.render(refScene, refCamera);

    const rgba = new Float32Array(await native.readPixels(outputTarget));
    const bytes = await ref.readRenderTargetPixelsAsync(
      rt,
      0,
      0,
      OUTPUT.width,
      OUTPUT.height,
    );
    // Row order differs by engine: fourJS `readPixels` is bottom-up on every
    // backend (§61), while r187's `readRenderTargetPixelsAsync` returns rows
    // top-down on its WebGPU backend and bottom-up (GL order) on its WebGL
    // backend. Decode each engine's rows with its own order so both index the
    // same image row.
    const referenceRow = (imageRow) =>
      gpu ? imageRow : OUTPUT.height - 1 - imageRow;
    for (const [kind, row] of Object.entries(expected)) {
      const [column, imageRow] = row.texel;
      const nativeIndex =
        ((OUTPUT.height - 1 - imageRow) * OUTPUT.width + column) * 4;
      const refIndex = (referenceRow(imageRow) * OUTPUT.width + column) * 4;
      rows.push({
        kind,
        texel: row.texel,
        actual: Array.from(rgba.slice(nativeIndex, nativeIndex + 4)),
        reference: [0, 1, 2, 3].map((c) =>
          T.DataUtils.fromHalfFloat(bytes[refIndex + c]),
        ),
        expected: row.expected,
      });
    }
  } finally {
    reflector.dispose();
    mirrorMaterial.dispose();
    ground.material.dispose();
    sphere.material.dispose();
    outputTarget.dispose();
    rt.dispose();
    refMirrorMaterial.dispose();
    refSphere.material.dispose();
    refGround.material.dispose();
    refMirror.geometry.dispose();
    refSphere.geometry.dispose();
    refGround.geometry.dispose();
    native.dispose();
    await ref.dispose();
  }
  return rows;
};
document.body.dataset.shaderReflector = "ready";
