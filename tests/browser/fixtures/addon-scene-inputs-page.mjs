import * as THREE from "three/webgpu";
import {
  depth as viewportDepth,
  normalView,
  positionView,
  uniform,
  vec4,
} from "three/tsl";
import { boxGeometry, sphereGeometry } from "@fourjs/geometry";
import {
  ShaderGraphBuilder,
  UnlitMaterial,
  createNormalMaterial,
} from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  PerspectiveCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  ASPECT,
  BOX_COLOR,
  CLEAR,
  FIELD_OF_VIEW,
  FAR,
  NEAR,
  SAMPLED_TEXELS,
  SIZE,
  SPHERE_CENTER,
  SPHERE_COLOR,
  SPHERE_RADIUS,
  SPHERE_SEGMENTS,
  cameraPose,
  sphereCenterView,
} from "./addon-scene-inputs-expected.mjs";

/**
 * The shared 32×32 scene-input harness of the #1409e packets.
 *
 * One scene — a unit box at the origin and a sphere of radius 0.4 at
 * `(0.8, 0.4, 0.2)` under one perspective camera — is rendered by fourJS and
 * by three.js r187 into the three textures the later scene-input packets
 * sample:
 *
 * - `tColor`: the RGBA8 scene colour, unlit object colours over the clear.
 * - `tDepth`: window depth in the red channel of an `rgba16float` target,
 *   copied from the scene render's sampleable depth attachment by a
 *   full-screen graph pass on fourJS and written per fragment by r187's
 *   viewport-depth node on r187. The background is the clear depth 1. The
 *   `DEPTH_PACKING` note in `addon-scene-inputs-expected.mjs` applies: this
 *   is **not** RGBA-packed depth, so r187 `BokehShader` rows must set
 *   `defines.DEPTH_PACKING = 0` to read `.x`.
 * - `tNormal`: packed RGB view-space normals (`normalize(n) * 0.5 + 0.5`),
 *   fourJS through `createNormalMaterial` and r187 through the `normalView`
 *   TSL node packed the same way; the background is the packed zero vector
 *   `(0.5, 0.5, 0.5)`. The sphere's normal is rebuilt per fragment from the
 *   interpolated surface position on both engines, so the texture follows the
 *   geometry at each pixel; the measured gap to the analytic ray normal is
 *   `SPHERE_NORMAL_DEVIATION` in the oracle file.
 *
 * The camera pose is the one `cameraPose()` computes in the oracle file: the
 * page writes the same position and quaternion onto both engines' cameras and
 * calls neither engine's `lookAt`.
 *
 * Later packets (#1409e-1 through #1409e-9) import {@link createAddonSceneInputs}
 * rather than reconstructing this scene. That function leaves the live
 * `tColor` / `tDepth` / `tNormal` targets in place until `dispose()`.
 *
 * Readback conventions: fourJS `readPixels` is bottom-up (§7a) on both
 * backends; r187 `readRenderTargetPixelsAsync` is bottom-up under WebGL and
 * **top-down under WebGPU**, so the r187 rows are flipped when `gpu` is true —
 * the same convention `screen-coordinate-page.ts` names.
 */

/** The fourJS scene: box and sphere meshes shared by every pass. */
function nativeScene(boxMaterial, sphereMaterial) {
  const scene = new Scene();
  const pose = cameraPose();
  const camera = new PerspectiveCamera({
    fieldOfView: FIELD_OF_VIEW,
    aspect: ASPECT,
    near: NEAR,
    far: FAR,
  });
  camera.transform.position.set(
    pose.position[0],
    pose.position[1],
    pose.position[2],
  );
  camera.transform.rotation.set(
    pose.quaternion[0],
    pose.quaternion[1],
    pose.quaternion[2],
    pose.quaternion[3],
  );
  const box = new Mesh(
    boxGeometry({ width: 1, height: 1, depth: 1 }),
    boxMaterial,
  );
  const sphere = new Mesh(
    sphereGeometry({ radius: SPHERE_RADIUS, ...SPHERE_SEGMENTS }),
    sphereMaterial,
  );
  sphere.position.set(SPHERE_CENTER[0], SPHERE_CENTER[1], SPHERE_CENTER[2]);
  scene.add(box, sphere, camera);
  return { scene, camera, box, sphere };
}

/** The r187 scene: the same box and sphere under the same pose. */
function referenceScene() {
  const scene = new THREE.Scene();
  const pose = cameraPose();
  const camera = new THREE.PerspectiveCamera(
    (FIELD_OF_VIEW * 180) / Math.PI,
    ASPECT,
    NEAR,
    FAR,
  );
  camera.position.set(pose.position[0], pose.position[1], pose.position[2]);
  camera.quaternion.set(
    pose.quaternion[0],
    pose.quaternion[1],
    pose.quaternion[2],
    pose.quaternion[3],
  );
  const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), null);
  const sphere = new THREE.Mesh(
    new THREE.SphereGeometry(
      SPHERE_RADIUS,
      SPHERE_SEGMENTS.widthSegments,
      SPHERE_SEGMENTS.heightSegments,
    ),
    null,
  );
  sphere.position.set(SPHERE_CENTER[0], SPHERE_CENTER[1], SPHERE_CENTER[2]);
  scene.add(box, sphere);
  return { scene, camera, box, sphere };
}

/**
 * The clear colour as an r187 `Color`, numeric components, working space. */
const clearColor = () => new THREE.Color(CLEAR[0], CLEAR[1], CLEAR[2]);

/** The depth pass's clear colour: window depth 1 in the background. */
const depthClearColor = () => new THREE.Color(1, 0, 0);

/** The normal pass's clear colour: the packed zero vector. */
const normalClearColor = () => new THREE.Color(0.5, 0.5, 0.5);

/**
 * The sphere's view-space normal, rebuilt per fragment from the interpolated
 * surface position rather than from three interpolated vertex normals, so the
 * value follows the geometry under each pixel instead of one triangle's
 * vertex-normal blend. The view rotation is recovered from the
 * view-projection exactly the way `createNormalMaterial` recovers it, which
 * the box's exact face normals pin; whatever gap remains to the analytic ray
 * normal at the sphere's ~7-texel screen size is carried by the measured
 * `SPHERE_NORMAL_DEVIATION` term in the oracle file.
 */
function analyticSphereViewNormal(builder) {
  const world = builder
    .modelMatrix()
    .multiply(builder.vec4(builder.attribute("position"), 1))
    .swizzle("xyz");
  const relative = world.subtract(SPHERE_CENTER);
  const rows = builder.viewProjection().transpose();
  const clipRow = rows.multiply([0, 0, 0, 1]).swizzle("xyz");
  const axis = (v) => {
    const row = rows.multiply(v).swizzle("xyz");
    return row
      .subtract(
        clipRow.multiply(
          row.dot(clipRow).divide(clipRow.dot(clipRow).max(1e-12)),
        ),
      )
      .normalize();
  };
  const right = axis([1, 0, 0, 0]);
  const up = axis([0, 1, 0, 0]);
  const view = builder.vec3(
    right.dot(relative),
    up.dot(relative),
    right.cross(up).dot(relative),
  );
  return view.divide(view.length().max(1e-12));
}

/**
 * Flips an r187 readback from its own row order into the bottom-up order
 * fourJS reads and the oracle indexes. Under WebGL the readback is already
 * bottom-up; under WebGPU r187 returns row 0 as the top row.
 */
function bottomUp(raw, gpu) {
  if (!gpu) return raw;
  const flipped = new raw.constructor(raw.length);
  const rowBytes = SIZE * 4;
  for (let by = 0; by < SIZE; by++)
    flipped.set(
      raw.subarray((SIZE - 1 - by) * rowBytes, (SIZE - by) * rowBytes),
      by * rowBytes,
    );
  return flipped;
}

/** One texture's sampled texels, both engines, in the oracle's texel order. */
function texelRows(actualImage, referenceImage, channels) {
  return SAMPLED_TEXELS.map(({ name, bx, by }) => {
    const offset = 4 * (by * SIZE + bx);
    return {
      name,
      bx,
      by,
      actual: Array.from(actualImage.slice(offset, offset + channels)),
      reference: Array.from(referenceImage.slice(offset, offset + channels)),
    };
  });
}

/**
 * Renders the shared #1409e scene on both engines into `tColor`, `tDepth` and
 * `tNormal`. Later packets (#1409e-1 through #1409e-9) import this function
 * rather than reconstructing the camera, meshes or passes.
 *
 * - `native.color` / `reference.color`: RGBA8 scene colour.
 * - `native.depth` / `reference.depth`: window depth in the red channel of a
 *   half-float target. Not RGBA-packed depth. Bokeh rows must set
 *   `defines.DEPTH_PACKING = 0`.
 * - `native.normal` / `reference.normal`: packed view-space normals.
 * - `native.box` / `native.sphere` and `reference.box` / `reference.sphere`:
 *   the meshes themselves, for the packets that draw one of them — the
 *   motion-vector rows of #1409e-6 need the box alone, so the sphere must be
 *   hideable by name. They are the same meshes every pass above rendered.
 *
 * Call `dispose()` when finished. Do not dispose the individual targets.
 *
 * @param {boolean} gpu `true` under Playwright project `webgpu`.
 */
export async function createAddonSceneInputs(gpu) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({
    canvas: document.createElement("canvas"),
    reversedDepthBuffer: false,
  });
  const reference = new THREE.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  reference.setPixelRatio(1);
  await reference.init();

  const boxColor = new UnlitMaterial({ color: BOX_COLOR });
  const sphereColor = new UnlitMaterial({ color: SPHERE_COLOR });
  // The box's flat faces make interpolated vertex normals exact; the sphere's
  // curvature needs the analytic reconstruction above.
  const boxNormals = createNormalMaterial();
  const sphereNormals = createNormalMaterial({}, (builder) => ({
    normal: analyticSphereViewNormal(builder),
  }));
  const { scene, camera, box, sphere } = nativeScene(boxColor, sphereColor);
  resolveWorldTransforms(scene);
  const view = createFullscreenViewport(camera);

  const passes = [
    {
      texture: "color",
      boxMaterial: boxColor,
      sphereMaterial: sphereColor,
      nativeClear: CLEAR,
      refClear: clearColor,
    },
    {
      texture: "depth",
      boxMaterial: boxColor,
      sphereMaterial: sphereColor,
      nativeClear: CLEAR,
      refClear: depthClearColor,
    },
    {
      texture: "normal",
      boxMaterial: boxNormals,
      sphereMaterial: sphereNormals,
      // The normal pass's background is the packed zero vector, not the scene
      // clear: a background texel's packed normal reads (0.5, 0.5, 0.5).
      nativeClear: [0.5, 0.5, 0.5, 1],
      refClear: normalClearColor,
    },
  ];

  // The colour render doubles as the depth source: its depth attachment is
  // sampleable, and the graph pass below copies its window depth into red.
  const colorTarget = new RenderTarget({
    width: SIZE,
    height: SIZE,
    depthTexture: true,
  });
  // Full-screen copy of the scene depth into red. `depth: false` is required:
  // this pass is flat, it samples `colorTarget.depthTexture`, and a depth
  // attachment here is not the scene depth (see `readPackedDepth`).
  const depthTarget = new RenderTarget({
    width: SIZE,
    height: SIZE,
    format: "rgba16float",
    depth: false,
  });
  const depthGraph = new ShaderGraphBuilder("screen");
  depthGraph.output.color = depthGraph.vec4(
    depthGraph.sampler("sourceDepth").swizzle("x"),
    0,
    0,
    1,
  );
  // Default `depth: true` (r187 `depthBuffer: true`). `depth: false` here is
  // the defect the challenger found: the sphere wrote through the box.
  const normalTarget = new RenderTarget({
    width: SIZE,
    height: SIZE,
    format: "rgba16float",
  });

  const referenceSceneParts = referenceScene();
  const refBoxColor = new THREE.MeshBasicMaterial({
    color: new THREE.Color(BOX_COLOR[0], BOX_COLOR[1], BOX_COLOR[2]),
  });
  const refSphereColor = new THREE.MeshBasicMaterial({
    color: new THREE.Color(SPHERE_COLOR[0], SPHERE_COLOR[1], SPHERE_COLOR[2]),
  });
  const refDepthMaterial = new THREE.MeshBasicNodeMaterial();
  refDepthMaterial.fragmentNode = vec4(viewportDepth, 0, 0, 1);
  const refBoxNormalMaterial = new THREE.MeshBasicNodeMaterial();
  refBoxNormalMaterial.fragmentNode = vec4(
    normalView.normalize().mul(0.5).add(0.5),
    1,
  );
  // The sphere's normal is rebuilt analytically from the interpolated
  // view-space position, mirroring the fourJS reconstruction; the measured
  // gap to the analytic ray oracle is the oracle file's
  // SPHERE_NORMAL_DEVIATION term.
  const centreView = sphereCenterView();
  const refSphereNormalMaterial = new THREE.MeshBasicNodeMaterial();
  refSphereNormalMaterial.fragmentNode = vec4(
    positionView
      .sub(
        uniform(new THREE.Vector3(centreView[0], centreView[1], centreView[2])),
      )
      .normalize()
      .mul(0.5)
      .add(0.5),
    1,
  );
  const refColorTarget = new THREE.RenderTarget(SIZE, SIZE);
  refColorTarget.texture.colorSpace = THREE.NoColorSpace;
  const refDepthTarget = new THREE.RenderTarget(SIZE, SIZE, {
    type: THREE.HalfFloatType,
  });
  refDepthTarget.texture.colorSpace = THREE.NoColorSpace;
  const refNormalTarget = new THREE.RenderTarget(SIZE, SIZE, {
    type: THREE.HalfFloatType,
  });
  refNormalTarget.texture.colorSpace = THREE.NoColorSpace;

  for (const pass of passes) {
    box.material = pass.boxMaterial;
    sphere.material = pass.sphereMaterial;
    const {
      scene: refScene,
      camera: refCamera,
      box: refBox,
      sphere: refSphere,
    } = referenceSceneParts;
    refBox.material =
      pass.texture === "color"
        ? refBoxColor
        : pass.texture === "depth"
          ? refDepthMaterial
          : refBoxNormalMaterial;
    refSphere.material =
      pass.texture === "color"
        ? refSphereColor
        : pass.texture === "depth"
          ? refDepthMaterial
          : refSphereNormalMaterial;

    if (pass.texture === "depth") {
      native.render(
        scene,
        [{ ...view, clearColor: pass.nativeClear }],
        undefined,
        colorTarget,
      );
      native.renderEffect({
        kind: "effect",
        source: colorTarget.colorTexture,
        target: depthTarget,
        effect: {
          kind: "graph",
          graph: depthGraph.graph(),
          sourceDepth: true,
        },
      });
    } else {
      const target = pass.texture === "color" ? colorTarget : normalTarget;
      native.render(
        scene,
        [{ ...view, clearColor: pass.nativeClear }],
        undefined,
        target,
      );
    }

    const refTarget =
      pass.texture === "color"
        ? refColorTarget
        : pass.texture === "depth"
          ? refDepthTarget
          : refNormalTarget;
    reference.setRenderTarget(refTarget);
    reference.setClearColor(pass.refClear(), 1);
    reference.render(refScene, refCamera);
  }

  async function rerenderAtLookAt(eye, target, quaternion) {
    camera.transform.position.set(eye[0], eye[1], eye[2]);
    camera.transform.rotation.set(
      quaternion[0],
      quaternion[1],
      quaternion[2],
      quaternion[3],
    );
    camera.updateProjectionMatrix();
    const refCamera = referenceSceneParts.camera;
    refCamera.position.set(eye[0], eye[1], eye[2]);
    refCamera.quaternion.set(
      quaternion[0],
      quaternion[1],
      quaternion[2],
      quaternion[3],
    );
    refCamera.updateProjectionMatrix();
    resolveWorldTransforms(scene);
    for (const pass of passes) {
      box.material = pass.boxMaterial;
      sphere.material = pass.sphereMaterial;
      const {
        scene: refScene,
        camera: refCam,
        box: refBox,
        sphere: refSphere,
      } = referenceSceneParts;
      refBox.material =
        pass.texture === "color"
          ? refBoxColor
          : pass.texture === "depth"
            ? refDepthMaterial
            : refBoxNormalMaterial;
      refSphere.material =
        pass.texture === "color"
          ? refSphereColor
          : pass.texture === "depth"
            ? refDepthMaterial
            : refSphereNormalMaterial;
      if (pass.texture === "depth") {
        native.render(
          scene,
          [{ ...view, clearColor: pass.nativeClear }],
          undefined,
          colorTarget,
        );
        native.renderEffect({
          kind: "effect",
          source: colorTarget.colorTexture,
          target: depthTarget,
          effect: {
            kind: "graph",
            graph: depthGraph.graph(),
            sourceDepth: true,
          },
        });
      } else {
        const tgt = pass.texture === "color" ? colorTarget : normalTarget;
        native.render(
          scene,
          [{ ...view, clearColor: pass.nativeClear }],
          undefined,
          tgt,
        );
      }
      const refTarget =
        pass.texture === "color"
          ? refColorTarget
          : pass.texture === "depth"
            ? refDepthTarget
            : refNormalTarget;
      reference.setRenderTarget(refTarget);
      reference.setClearColor(pass.refClear(), 1);
      reference.render(refScene, refCam);
    }
    const colourBytes = new Uint8Array(await native.readPixels(colorTarget));
    const depthWords = new Float32Array(await native.readPixels(depthTarget));
    const normalWords = new Float32Array(await native.readPixels(normalTarget));
    const stagingBuilder = new ShaderGraphBuilder("screen");
    const word = stagingBuilder.unary(
      "round",
      stagingBuilder.sampler("sourceDepth").swizzle("x").multiply(16777215),
    );
    stagingBuilder.output.color = stagingBuilder
      .vec4(
        word.divide(65536).floor(),
        word.divide(256).floor().mod(256),
        word.mod(256),
        255,
      )
      .divide(255);
    const staging = new RenderTarget({
      width: SIZE,
      height: SIZE,
      format: "rgba8",
      depth: false,
    });
    native.renderEffect({
      kind: "effect",
      source: colorTarget.colorTexture,
      target: staging,
      effect: {
        kind: "graph",
        graph: stagingBuilder.graph(),
        sourceDepth: true,
      },
    });
    const packedDepth = new Uint8Array(await native.readPixels(staging));
    staging.dispose();
    const depth24 = Array.from(
      { length: SIZE * SIZE },
      (_, i) =>
        (packedDepth[4 * i] * 65536 +
          packedDepth[4 * i + 1] * 256 +
          packedDepth[4 * i + 2]) /
        16777215,
    );
    return { colourBytes, depthWords, normalWords, depth24 };
  }

  async function dispose() {
    for (const material of [boxColor, sphereColor, boxNormals, sphereNormals])
      material.dispose();
    colorTarget.dispose();
    depthTarget.dispose();
    normalTarget.dispose();
    refBoxColor.dispose();
    refSphereColor.dispose();
    refDepthMaterial.dispose();
    refBoxNormalMaterial.dispose();
    refSphereNormalMaterial.dispose();
    refColorTarget.dispose();
    refDepthTarget.dispose();
    refNormalTarget.dispose();
    await reference.dispose();
    native.dispose();
  }

  return {
    gpu,
    native: {
      renderer: native,
      scene,
      camera,
      box,
      sphere,
      color: colorTarget,
      depth: depthTarget,
      normal: normalTarget,
    },
    reference: {
      renderer: reference,
      scene: referenceSceneParts.scene,
      camera: referenceSceneParts.camera,
      box: referenceSceneParts.box,
      sphere: referenceSceneParts.sphere,
      color: refColorTarget,
      depth: refDepthTarget,
      normal: refNormalTarget,
    },
    dispose,
    rerenderAtLookAt,
  };
}

/** Reads the harness textures into the oracle's sampled texels plus full images. */
async function probe(gpu) {
  const session = await createAddonSceneInputs(gpu);
  try {
    const rows = [];
    for (const texture of ["color", "depth", "normal"]) {
      const nativeTarget = session.native[texture];
      const refTarget = session.reference[texture];
      const nativePixels =
        texture === "color"
          ? new Uint8Array(
              await session.native.renderer.readPixels(nativeTarget),
            )
          : new Float32Array(
              await session.native.renderer.readPixels(nativeTarget),
            );
      const raw = await session.reference.renderer.readRenderTargetPixelsAsync(
        refTarget,
        0,
        0,
        SIZE,
        SIZE,
      );
      const aligned = bottomUp(raw, gpu);
      const referencePixels =
        texture === "color"
          ? Array.from(aligned, (byte) => byte / 255)
          : Array.from(aligned, (word) => THREE.DataUtils.fromHalfFloat(word));
      const actualImage =
        texture === "color"
          ? Array.from(nativePixels, (byte) => byte / 255)
          : nativePixels;
      rows.push({
        texture,
        texels: texelRows(actualImage, referencePixels, 4),
        image: { actual: actualImage, reference: referencePixels },
      });
    }
    return { gpu, rows };
  } finally {
    await session.dispose();
  }
}

window.addonSceneInputsProbe = probe;
document.body.dataset.addonSceneInputs = "ready";
