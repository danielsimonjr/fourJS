/**
 * r187 `ReflectorNode` comparison on WebGL2 and WebGPU. fourJS renders the
 * mirror-on-ground scene that was recorded from r187: the mirror quad samples a
 * planar reflection (fourJS through `ShaderReflector`'s capture, r187 through
 * the `ReflectorNode` on a `MeshBasicNodeMaterial`), a red sphere floats above
 * the plane, and a green ground quad lies directly visible behind the mirror.
 * Two named texels — one on the mirror showing the sphere's reflection, one on
 * the ground — are read back from the half-float target and compared with the
 * recorded texels and the CPU oracle in `shader-reflector-expected.mjs`.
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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-reflector-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/** Lays a fourJS quad onto the XZ ground with its local +Z facing world +Y. */
function tiltXZQuadNative(mesh) {
  mesh.rotation.setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
  return mesh;
}

function flatNodeMaterial(color) {
  const builder = new NodeMaterialBuilder();
  builder.output.color = builder.vec4(color[0], color[1], color[2], 1);
  return builder.build();
}

window.shaderReflectorProbe = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({
    canvas: document.createElement("canvas"),
    reversedDepthBuffer: false,
  });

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

  const outputTarget = new RenderTarget({
    width: OUTPUT.width,
    height: OUTPUT.height,
    format: "rgba16float",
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

    const rgba = new Float32Array(await native.readPixels(outputTarget));
    for (const [kind, row] of Object.entries(expected)) {
      const [column, imageRow] = row.texel;
      const nativeIndex =
        ((OUTPUT.height - 1 - imageRow) * OUTPUT.width + column) * 4;
      rows.push({
        kind,
        texel: row.texel,
        actual: Array.from(rgba.slice(nativeIndex, nativeIndex + 4)),
        reference: r187("reference"),
        expected: row.expected,
      });
    }
  } finally {
    reflector.dispose();
    mirrorMaterial.dispose();
    ground.material.dispose();
    sphere.material.dispose();
    outputTarget.dispose();
    native.dispose();
  }
  return rows;
};
document.body.dataset.shaderReflector = "ready";
