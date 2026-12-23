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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/camera-sprite-page.json" with { type: "json" };
const recorded = recordedPage(recording);

/** Compares oriented textured quad coverage and ray/ID hits against the r187 Sprite. */
async function probe(backend: "webgl" | "webgpu") {
  glPick();
  gpuPick();
  const r187 = recorded.inOrder(backend);
  const native =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  native.resize(64, 64);
  const picking = native.createPickingService(),
    target = new RenderTarget({ width: 64, height: 64 });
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
  const group = new Group(),
    scene = new Scene();
  group.add(sprite);
  scene.add(group);
  group.scale.set(1.25, 0.72, 1);
  group.rotation.setFromAxisAngle(new Vector3(0, 1, 0), 0.7);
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
        camera.lookAt(new Vector3());
        // The r187 view pose, rolled so a world-up quad cannot satisfy the comparison.
        const [qx, qy, qz, qw] = r187("quaternion");
        camera.rotation.set(qx, qy, qz, qw);
        sprite.screenRotation = angle;
        sprite.sizeAttenuation = attenuate;
        scene.add(camera);
        resolveWorldTransforms(scene);
        native.render(scene, [view], undefined, target);
        const bytes = new Uint8Array(await native.readPixels(target));
        const rb = r187("pixels");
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
        // The world point hit in each cell, or null.
        const hits = r187("hits");
        let cell = 0;
        for (let y = 4; y < 64; y += 8)
          for (let x = 4; x < 64; x += 8) {
            const ndcX = (x + 0.5) / 32 - 1,
              ndcY = (y + 0.5) / 32 - 1;
            const expected = hits[cell++];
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
                  cpu.point.x - expected[0],
                  cpu.point.y - expected[1],
                  cpu.point.z - expected[2],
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
  }
}
declare global {
  interface Window {
    cameraSpriteProbe: typeof probe;
  }
}
window.cameraSpriteProbe = probe;
document.body.dataset["cameraSprite"] = "ready";
