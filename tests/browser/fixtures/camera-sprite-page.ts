import { pick } from "@fourjs/input";
import { SpriteMaterial } from "@fourjs/materials";
import { Vector3 } from "@fourjs/math";
import { CameraFacingSprite, RenderTarget, Texture } from "@fourjs/render";
import {
  registerPickingPipeline as glPick,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerPickingPipeline as gpuPick,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  Group,
  PerspectiveCamera,
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import * as THREE from "three";

/** Compares oriented textured quad coverage and ray/ID hits against the r187 Sprite. */
async function probe(backend: "webgl" | "webgpu") {
  glPick();
  gpuPick();
  const native =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  native.resize(64, 64);
  const picking = native.createPickingService(),
    target = new RenderTarget({ width: 64, height: 64 });
  const ref = new THREE.WebGLRenderer(),
    rt = new THREE.WebGLRenderTarget(64, 64);
  const data = Uint8Array.of(
    255,
    0,
    0,
    255,
    0,
    255,
    0,
    255,
    0,
    0,
    255,
    255,
    255,
    255,
    0,
    255,
  );
  const texture = new Texture({
    width: 2,
    height: 2,
    data,
    role: "data",
    filter: "nearest",
  });
  const material = new SpriteMaterial({ texture });
  const sprite = new CameraFacingSprite(material, {
    anchor: { x: 0.2, y: 0.67 },
  });
  const rg = new THREE.DataTexture(data, 2, 2);
  rg.needsUpdate = true;
  const rm = new THREE.SpriteMaterial({ map: rg }),
    rsprite = new THREE.Sprite(rm);
  rsprite.center.set(0.2, 0.67);
  const group = new Group(),
    refGroup = new THREE.Group(),
    scene = new Scene(),
    rs = new THREE.Scene();
  group.add(sprite);
  refGroup.add(rsprite);
  scene.add(group);
  rs.add(refGroup);
  group.scale.set(1.25, 0.72, 1);
  refGroup.scale.set(1.25, 0.72, 1);
  group.rotation.setFromAxisAngle(new Vector3(0, 1, 0), 0.7);
  refGroup.rotation.y = 0.7;
  const result = [];
  try {
    for (const perspective of [true, false]) {
      const camera = perspective
        ? new PerspectiveCamera({
            fieldOfView: Math.PI / 3,
            aspect: 1,
            near: 0.1,
            far: 20,
          })
        : new OrthographicCamera({
            left: -2,
            right: 2,
            top: 2,
            bottom: -2,
            near: 0.1,
            far: 20,
          });
      const rc = perspective
        ? new THREE.PerspectiveCamera(60, 1, 0.1, 20)
        : new THREE.OrthographicCamera(-2, 2, 2, -2, 0.1, 20);
      const view = {
        ...createFullscreenViewport(camera),
        clearColor: [0, 0, 0, 1] as [number, number, number, number],
      };
      for (const [depth, angle, attenuate] of [
        [3, 0.35, true],
        [5, -0.6, true],
        [4, 0.85, false],
      ] as const) {
        camera.position.set(0.8, 0.35, depth);
        rc.position.set(0.8, 0.35, depth);
        camera.lookAt(new Vector3());
        rc.lookAt(0, 0, 0);
        rc.updateMatrixWorld();
        // Roll the view so a world-up quad cannot satisfy the comparison.
        const roll = new THREE.Quaternion().setFromAxisAngle(
          new THREE.Vector3(0, 0, 1),
          0.35,
        );
        rc.quaternion.multiply(roll);
        rc.updateMatrixWorld();
        camera.rotation.set(
          rc.quaternion.x,
          rc.quaternion.y,
          rc.quaternion.z,
          rc.quaternion.w,
        );
        sprite.screenRotation = rm.rotation = angle;
        sprite.sizeAttenuation = rm.sizeAttenuation = attenuate;
        rm.needsUpdate = true;
        scene.add(camera);
        resolveWorldTransforms(scene);
        native.render(scene, [view], undefined, target);
        const bytes = new Uint8Array(await native.readPixels(target));
        ref.setRenderTarget(rt);
        ref.render(rs, rc);
        const rb = new Uint8Array(64 * 64 * 4);
        ref.readRenderTargetPixels(rt, 0, 0, 64, 64, rb);
        let changed = 0,
          ink = 0,
          hitMismatch = 0,
          hitCount = 0,
          maxHitError = 0;
        for (let i = 0; i < bytes.length; i += 4) {
          if (rb[i] + rb[i + 1] + rb[i + 2] > 0) ink++;
          if (
            bytes[i] !== rb[i] ||
            bytes[i + 1] !== rb[i + 1] ||
            bytes[i + 2] !== rb[i + 2]
          )
            changed++;
        }
        picking.update(scene, view);
        const bounds = sprite.geometry.computeBounds();
        const candidate = {
          node: sprite,
          boundsMin: bounds.min,
          boundsMax: bounds.max,
          triangles: {
            positions: sprite.geometry.positions,
            indices: sprite.geometry.indices,
          },
        };
        const ray = new THREE.Raycaster();
        for (let y = 4; y < 64; y += 8)
          for (let x = 4; x < 64; x += 8) {
            const ndcX = (x + 0.5) / 32 - 1,
              ndcY = (y + 0.5) / 32 - 1;
            ray.setFromCamera(new THREE.Vector2(ndcX, ndcY), rc);
            const expected = ray.intersectObject(rsprite)[0];
            const cpu = pick(camera, ndcX, ndcY, [candidate])[0];
            const gpu = await picking.pick({ viewport: view, ndcX, ndcY });
            if (
              Boolean(cpu) !== Boolean(expected) ||
              (gpu.nodeId === sprite.id) !== Boolean(expected)
            )
              hitMismatch++;
            if (cpu && expected) {
              hitCount++;
              maxHitError = Math.max(
                maxHitError,
                Math.hypot(
                  cpu.point.x - expected.point.x,
                  cpu.point.y - expected.point.y,
                  cpu.point.z - expected.point.z,
                ),
              );
            }
          }
        result.push({ changed, ink, hitMismatch, hitCount, maxHitError });
      }
    }
    return result;
  } finally {
    picking.dispose();
    sprite.dispose();
    material.dispose();
    texture.dispose();
    target.dispose();
    native.dispose();
    rg.dispose();
    rm.dispose();
    rt.dispose();
    ref.dispose();
  }
}
declare global {
  interface Window {
    cameraSpriteProbe: typeof probe;
  }
}
window.cameraSpriteProbe = probe;
document.body.dataset["cameraSprite"] = "ready";
