import * as THREE from "three";
import { Matrix4 } from "@fourjs/math";
import { BufferGeometry, planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import {
  BatchedMesh,
  createRenderStatistics,
  resetRenderStatistics,
  Mesh,
  MotionVectorPass,
  RenderTarget,
} from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  Bone,
  MorphWeights,
  Skeleton,
  Group,
  OrthographicCamera,
  PerspectiveCamera,
  Scene,
} from "@fourjs/scene";

export async function probeMotionVectors(backend: "webgl" | "webgpu") {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const r = backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await r.initialize({ canvas: document.createElement("canvas") });
  const w = 16,
    h = 16;
  r.resize(w, h);
  const target = new RenderTarget({
    width: w,
    height: h,
    format: "rgba16float",
  });
  const pass = new MotionVectorPass(),
    scene = new Scene(),
    parent = new Group();
  const camera = () =>
    new OrthographicCamera({
      left: -1,
      right: 1,
      bottom: -1,
      top: 1,
      near: 0.1,
      far: 10,
    });
  const a = camera(),
    b = camera();
  a.position.z = b.position.z = 3;
  const material = new UnlitMaterial(),
    shape = planeGeometry({ width: 1, height: 1 }),
    backdrop = planeGeometry({ width: 1.75, height: 1.75 });
  const near = new Mesh(shape, material),
    far = new Mesh(backdrop, material);
  near.position.z = 1;
  far.renderOrder = 1; // Submit the background after the foreground to exercise the depth test.
  parent.add(near);
  scene.add(a, b, far, parent);
  async function capture(c: OrthographicCamera) {
    pass.render(r, scene, c, target);
    const values = new Float32Array(await r.readPixels(target));
    return [
      [8, 8],
      [3, 5],
      [0, 15],
    ].map(([x, y]) =>
      Array.from(values.slice(4 * (w * y + x), 4 * (w * y + x) + 4)),
    );
  }
  try {
    const first = await capture(a);
    parent.position.set(0.25, -0.125, 0);
    const moved = await capture(a),
      firstB = await capture(b);
    a.position.set(0.25, 0, 3);
    const cameraMoved = await capture(a);
    parent.visible = false;
    const hidden = await capture(a);
    parent.position.set(0.25, 0, 0);
    parent.visible = true;
    const reappeared = await capture(a),
      secondB = await capture(b);
    pass.reset(a);
    parent.position.set(0, 0, 0);
    const reset = await capture(a);
    const perspective = new PerspectiveCamera({ fieldOfView: Math.PI / 2 });
    perspective.position.set(0, 0, 3);
    far.visible = false;
    scene.add(perspective);
    pass.render(r, scene, perspective, target);
    // Halving view depth doubles NDC coordinates. At pixel (11,9),
    // the previous UV offset from the center was half the current offset.
    near.position.set(0, 0, 2);
    pass.render(r, scene, perspective, target);
    const pixels = new Float32Array(await r.readPixels(target));
    const at = 4 * (w * 9 + 11);
    const expansion = Array.from(pixels.slice(at, at + 4));
    // The morph translates X. The right edge follows the lifting bone, so
    // the vertical velocity interpolates across the face independently of X.
    const posedScene = new Scene(),
      rootBone = new Bone(),
      lift = new Bone();
    const poses = shape.positions.slice(),
      joints = new Uint16Array(16),
      weights = new Float32Array(16);
    for (let i = 0; i < 4; i++) {
      poses[i * 3] += 0.25;
      joints[i * 4] = shape.positions[i * 3] > 0 ? 1 : 0;
      weights[i * 4] = 1;
    }
    const skin = new BufferGeometry({
      positions: shape.positions,
      indices: shape.indices,
      positions1: poses,
      joints,
      weights,
    });
    const deform = new Mesh(skin, material),
      eye = camera(),
      other = camera();
    eye.position.set(0, 0, 3);
    other.position.set(0, 0, 3);
    deform.addComponent(new MorphWeights(1));
    deform.add(rootBone, lift);
    deform.skeleton = new Skeleton([rootBone, lift]);
    posedScene.add(deform, eye, other);
    const frame = async (c: OrthographicCamera) => {
      pass.render(r, posedScene, c, target);
      const color = new Float32Array(await r.readPixels(target));
      return [9, 11].map((x) =>
        Array.from(color.slice((w * 8 + x) * 4, (w * 8 + x) * 4 + 4)),
      );
    };
    let rest, animated, initialized, returned, continuing;
    try {
      rest = await frame(eye);
      deform.morphTargetWeights![0] = 1;
      lift.position.set(0, 0.25, 0);
      animated = await frame(eye);
      initialized = await frame(other);
      deform.morphTargetWeights![0] = 0;
      lift.position.set(0, 0, 0);
      returned = await frame(eye);
      deform.morphTargetWeights![0] = 1;
      continuing = await frame(other);
    } finally {
      deform.dispose();
      skin.dispose();
    }
    const batchScene = new Scene(),
      batch = new BatchedMesh(material),
      main = camera(),
      alternate = camera();
    main.position.set(0, 0, 3);
    alternate.position.set(0, 0, 3);
    batchScene.add(batch, main, alternate);
    const tile = planeGeometry({ width: 0.5, height: 0.5 }),
      shapeId = batch.addGeometry(tile),
      secondShape = batch.addGeometry(tile);
    const left = batch.addInstance(shapeId),
      right = batch.addInstance(shapeId);
    const move = (id: number, x: number) =>
      batch.setMatrixAt(id, new Matrix4().makeTranslation(x, 0, 0));
    const instanceDraws: number[] = [];
    const stats = createRenderStatistics();
    r.statistics = stats;
    const instanceFrame = async (c: OrthographicCamera) => {
      resetRenderStatistics(stats);
      pass.render(r, batchScene, c, target);
      instanceDraws.push(stats.drawCalls);
      const values = new Float32Array(await r.readPixels(target));
      return [4, 10].map((x) =>
        Array.from(
          values.slice((w * 8 + x) * 4, (w * 8 + x) * 4 + 4),
          (component) => component + 0,
        ),
      );
    };
    let batches;
    try {
      move(left, -0.5);
      move(right, 0.5);
      const start = await instanceFrame(main);
      move(left, -0.375);
      move(right, 0.375);
      const moving = await instanceFrame(main),
        fresh = await instanceFrame(alternate);
      main.position.set(0.125, 0, 3);
      const pan = await instanceFrame(main);
      batch.deleteInstance(left);
      move(right, 0.5);
      const replacement = batch.addInstance(shapeId);
      move(replacement, -0.375);
      main.position.set(0.25, 0, 3);
      const repacked = await instanceFrame(main);
      const alt = await instanceFrame(alternate);
      batch.setVisibleAt(replacement, false);
      batch.setGeometryIdAt(right, secondShape);
      main.position.set(0.125, 0, 3);
      const changedShape = await instanceFrame(main);
      batch.setVisibleAt(replacement, true);
      main.position.set(0, 0, 3);
      const shown = await instanceFrame(main);
      const turn = new Matrix4()
        .makeTranslation(0.5, 0, 0)
        .multiply(new Matrix4().makeRotationZ(Math.PI / 2));
      batch.setMatrixAt(right, turn);
      const rotated = (await instanceFrame(main))[1];
      // r187 Instance.transformInstance applies the old instance matrix to
      // the same local surface point. VelocityNode projects both with their own camera pose.
      const ref = new THREE.InstancedMesh(
        new THREE.PlaneGeometry(0.5, 0.5),
        new THREE.MeshBasicMaterial(),
        1,
      );
      const refCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
      refCamera.position.z = 3;
      refCamera.updateMatrixWorld();
      const matrix = new THREE.Matrix4();
      const project = () => {
        ref.getMatrixAt(0, matrix);
        return new THREE.Vector3(0.0625, 0.1875, 0)
          .applyMatrix4(matrix)
          .project(refCamera);
      };
      ref.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0.5, 0, 0));
      const old = project();
      ref.setMatrixAt(
        0,
        matrix.multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2)),
      );
      const diff = project().sub(old).multiplyScalar(0.5);
      const reference = [Math.fround(diff.x), Math.fround(diff.y), 0, 1];
      ref.dispose();
      ref.geometry.dispose();
      ref.material.dispose();
      batches = {
        instanceDraws,
        rotated,
        reference,
        start,
        moving,
        fresh,
        pan,
        repacked,
        alt,
        changedShape,
        shown,
      };
    } finally {
      batch.dispose();
      tile.dispose();
    }
    return {
      batches,
      rest,
      animated,
      initialized,
      returned,
      continuing,
      expansion,
      first,
      moved,
      firstB,
      cameraMoved,
      hidden,
      reappeared,
      secondB,
      reset,
    };
  } finally {
    pass.dispose();
    target.dispose();
    shape.dispose();
    backdrop.dispose();
    material.dispose();
    r.dispose();
  }
}
