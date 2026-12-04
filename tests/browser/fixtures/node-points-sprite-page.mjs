/**
 * The page `tests/browser/node-points-sprite.spec.ts` and
 * `tests/browser/webgpu/node-points-sprite.spec.ts` drive — the #1403a
 * comparison of per-node point and sprite material overrides against r187's
 * `PointsNodeMaterial` and `SpriteNodeMaterial`, on WebGL 2 and WebGPU.
 * Both engines draw the same instanced quads behind the same orthographic
 * camera into a half-float target; the spec compares every texel of the two
 * frames against the renderer-free CPU oracle in
 * `node-points-sprite-expected.mjs` and against each other exactly.
 *
 * The rows drive r187's node fields through the materials package's packaged
 * equivalents: `positionNode` replaces the per-point center,
 * `scaleNode` multiplies the point size (points) or the sprite scale
 * (sprites), `colorNode` sets the fragment colour and `opacityNode` multiplies
 * the diffuse alpha. The `material-color` row is the challenger: r187's plain
 * `material.color` without a `colorNode` does not produce the `colorNode`
 * row's value, and fourJS's un-overridden graph colour matches it.
 *
 * The fourJS materials declare `blendMode: "source-over"` because its
 * separate alpha factors (`ONE`, `ONE_MINUS_SRC_ALPHA`) are exactly r187's
 * non-premultiplied normal blending; the plain `"normal"` preset would also
 * weight the alpha channel by the source alpha, which r187 does not.
 */

import * as T from "three/webgpu";
import { float, instancedBufferAttribute, vec3 } from "three/tsl";
import {
  BufferAttribute,
  planeGeometry,
  setGeometryInstanceCount,
} from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  shaderPointSpriteNodeClipPosition,
  shaderSpriteNodeClipPosition,
} from "@fourjs/materials";
import {
  Mesh,
  RenderTarget,
  ShaderCameraBindings,
  bindShaderBufferAttribute,
  setShaderDrawHooks,
} from "@fourjs/render";
import {
  createFullscreenViewport,
  OrthographicCamera,
  resolveWorldTransforms,
  Scene,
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
  BACKGROUND,
  HALF_HEIGHT,
  HALF_WIDTH,
  HEIGHT,
  MATERIAL_COLOR,
  OBJECT_OFFSET_X,
  OBJECT_POINT_CENTERS,
  OBJECT_SPRITE_CENTERS,
  OVERRIDE_COLOR,
  OVERRIDE_OPACITY,
  OVERRIDE_ROTATION,
  POINT_CENTERS,
  POINT_PIXEL_SIZE,
  POSITION_OFFSET,
  ROWS,
  SPRITE_CENTERS,
  WIDTH,
} from "./node-points-sprite-expected.mjs";

const centersFor = (row) =>
  Float32Array.of(
    ...(row.objectTransform === true
      ? row.family === "points"
        ? OBJECT_POINT_CENTERS
        : OBJECT_SPRITE_CENTERS
      : row.family === "points"
        ? POINT_CENTERS
        : SPRITE_CENTERS),
  );

/** The row's fragment colour: the override, the control colour, or white. */
function rowColor(row) {
  return row.color
    ? OVERRIDE_COLOR
    : row.materialColor
      ? MATERIAL_COLOR
      : [1, 1, 1];
}

/** Builds the fourJS node material for one row, bound to the row geometry. */
function nativeMaterial(row, geometry) {
  const builder = new NodeMaterialBuilder();
  const center = bindShaderBufferAttribute(
    builder,
    geometry,
    "particleCenter",
    new BufferAttribute(centersFor(row), 3, false, "instance"),
  );
  const positionNode = row.offset ? center.add(POSITION_OFFSET) : undefined;
  const color = rowColor(row);
  builder.output.color = builder.vec4(
    color[0],
    color[1],
    color[2],
    row.opacity ? OVERRIDE_OPACITY : 1,
  );
  if (row.family === "points") {
    const cameraBinding = new ShaderCameraBindings(builder);
    builder.output.clipPosition = shaderPointSpriteNodeClipPosition(
      builder,
      center,
      POINT_PIXEL_SIZE,
      cameraBinding.read("viewport").swizzle("zw"),
      { positionNode, scaleNode: row.scale },
    );
    const material = builder.build({
      transparent: true,
      blendMode: "source-over",
    });
    setShaderDrawHooks(material, { material: cameraBinding.update });
    return material;
  }
  builder.output.clipPosition = shaderSpriteNodeClipPosition(builder, center, {
    positionNode,
    scaleNode: row.scale,
    rotationNode: row.rotation ? OVERRIDE_ROTATION : undefined,
  });
  return builder.build({
    transparent: true,
    blendMode: "source-over",
  });
}

/** Builds the r187 sprite and its node material for one row. */
function referenceRow(row) {
  const material =
    row.family === "points"
      ? new T.PointsNodeMaterial({
          sizeAttenuation: false,
          alphaToCoverage: false,
        })
      : new T.SpriteNodeMaterial();
  if (row.family === "points") material.sizeNode = float(POINT_PIXEL_SIZE);
  const attribute = new T.InstancedBufferAttribute(centersFor(row), 3);
  let positionNode = instancedBufferAttribute(attribute, "vec3");
  if (row.offset) positionNode = positionNode.add(vec3(...POSITION_OFFSET));
  material.positionNode = positionNode;
  if (row.scale !== undefined) material.scaleNode = float(row.scale);
  if (row.color)
    material.colorNode = vec3(
      OVERRIDE_COLOR[0],
      OVERRIDE_COLOR[1],
      OVERRIDE_COLOR[2],
    );
  if (row.opacity) material.opacityNode = float(OVERRIDE_OPACITY);
  if (row.materialColor)
    material.color.setRGB(
      MATERIAL_COLOR[0],
      MATERIAL_COLOR[1],
      MATERIAL_COLOR[2],
    );
  if (row.rotation) material.rotationNode = float(OVERRIDE_ROTATION);
  const sprite = new T.Sprite(material);
  sprite.geometry = sprite.geometry.clone();
  sprite.geometry.setAttribute("particleCenter", attribute);
  sprite.count = row.family === "points" ? 3 : 2;
  sprite.frustumCulled = false;
  // r187 reads the object's own transform: `positionNode` replaces the
  // *local* center and the model matrix then moves it, and a sprite's corner
  // is multiplied by the object's scale inside `setupPositionView`.
  const objectScale = row.objectScale ?? 1;
  sprite.scale.set(objectScale, objectScale, 1);
  sprite.position.x = row.objectOffset ? OBJECT_OFFSET_X : 0;
  return { material, sprite };
}

window.pointsSpriteProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  native.resize(WIDTH, HEIGHT);
  const reference = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  await reference.init();
  reference.setSize(WIDTH, HEIGHT);
  reference.setClearColor(new T.Color(...BACKGROUND), 1);
  const target = new RenderTarget({
    width: WIDTH,
    height: HEIGHT,
    format: "rgba16float",
  });
  const rt = new T.RenderTarget(WIDTH, HEIGHT, { type: T.HalfFloatType });
  const camera = new OrthographicCamera({
    left: -HALF_WIDTH,
    right: HALF_WIDTH,
    bottom: -HALF_HEIGHT,
    top: HALF_HEIGHT,
    near: 0.1,
    far: 10,
  });
  const rc = new T.OrthographicCamera(
    -HALF_WIDTH,
    HALF_WIDTH,
    HALF_HEIGHT,
    -HALF_HEIGHT,
    0.1,
    10,
  );
  camera.position.z = rc.position.z = 2;
  camera.updateProjectionMatrix();
  resolveWorldTransforms(camera);
  const scene = new Scene();
  const refScene = new T.Scene();
  const rows = [];
  try {
    for (const row of ROWS) {
      const geometry = planeGeometry({ width: 1, height: 1 });
      setGeometryInstanceCount(geometry, row.family === "points" ? 3 : 2);
      const material = nativeMaterial(row, geometry);
      const mesh = new Mesh(geometry, material);
      const objectScale = row.objectScale ?? 1;
      mesh.transform.scale.set(objectScale, objectScale, 1);
      mesh.transform.position.set(row.objectOffset ? OBJECT_OFFSET_X : 0, 0, 0);
      scene.add(mesh);
      const { material: refMaterial, sprite } = referenceRow(row);
      refScene.add(sprite);
      try {
        resolveWorldTransforms(scene);
        native.render(
          scene,
          [
            {
              ...createFullscreenViewport(camera),
              clearColor: [...BACKGROUND],
            },
          ],
          undefined,
          target,
        );
        const actual = new Float32Array(await native.readPixels(target));
        reference.setRenderTarget(rt);
        reference.render(refScene, rc);
        const raw = await reference.readRenderTargetPixelsAsync(
          rt,
          0,
          0,
          WIDTH,
          HEIGHT,
        );
        const decoded = new Float32Array(WIDTH * HEIGHT * 4);
        for (let i = 0; i < WIDTH * HEIGHT * 4; i++)
          decoded[i] = T.DataUtils.fromHalfFloat(raw[i]);
        // r187's WebGPU readback runs top-first while fourJS's readPixels and
        // r187's WebGL readback both run bottom-first; normalize r187's rows
        // to the bottom-first order the CPU oracle speaks.
        const referenceFrame = new Float32Array(WIDTH * HEIGHT * 4);
        for (let y = 0; y < HEIGHT; y++) {
          const source = (gpu ? HEIGHT - 1 - y : y) * WIDTH * 4;
          referenceFrame.set(
            decoded.subarray(source, source + WIDTH * 4),
            y * WIDTH * 4,
          );
        }
        rows.push({
          family: row.family,
          kind: row.kind,
          actual: Array.from(actual),
          reference: Array.from(referenceFrame),
        });
      } finally {
        scene.remove(mesh);
        refScene.remove(sprite);
        geometry.dispose();
        material.dispose();
        sprite.geometry.dispose();
        refMaterial.dispose();
      }
    }
    return rows;
  } finally {
    target.dispose();
    rt.dispose();
    native.dispose();
    await reference.dispose();
  }
};
document.body.dataset.pointsSprite = "ready";
