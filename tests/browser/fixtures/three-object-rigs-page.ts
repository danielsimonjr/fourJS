import * as THREE from "three";
import { parseThreeObject } from "fourJS";
import { RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  registerSkinningPipeline as registerGlSkinning,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerSkinningPipeline as registerGpuSkinning,
} from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

export async function probeThreeObjectRigs(backend: "webgl" | "webgpu") {
  const scene = new THREE.Scene(),
    g = new THREE.BufferGeometry();
  g.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      [-0.32, -0.24, 0, 0.34, -0.24, 0, 0.04, 0.29, 0],
      3,
    ),
  );
  const base = new THREE.MeshBasicMaterial({ color: 0xffffff }),
    instances = new THREE.InstancedMesh(g, base, 2);
  instances.setMatrixAt(0, new THREE.Matrix4().makeTranslation(-0.9, 0.1, 0));
  instances.setMatrixAt(1, new THREE.Matrix4().makeTranslation(0.9, 0.1, 0));
  instances.setColorAt(0, new THREE.Color(1, 0, 0));
  instances.setColorAt(1, new THREE.Color(0, 0.5, 0));
  const sg = g.clone();
  sg.setAttribute(
    "skinIndex",
    new THREE.Uint16BufferAttribute(new Uint16Array(12), 4),
  );
  sg.setAttribute(
    "skinWeight",
    new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4),
  );
  const bone = new THREE.Bone(),
    blue = new THREE.MeshBasicMaterial({ color: 0x0000ff }),
    skin = new THREE.SkinnedMesh(sg, blue);
  skin.add(bone);
  scene.add(skin, instances);
  scene.updateMatrixWorld(true);
  skin.bind(new THREE.Skeleton([bone]), skin.matrixWorld);
  const wire = scene.toJSON(),
    reference = new THREE.ObjectLoader().parse(wire) as THREE.Scene;
  const asset = parseThreeObject(wire),
    s = asset.root as Scene;
  const refCam = new THREE.OrthographicCamera(-1.5, 1.5, 1, -1, 0.1, 10),
    camera = new OrthographicCamera({
      left: -1.5,
      right: 1.5,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    });
  refCam.position.z = 3;
  camera.position.set(0, 0, 3);
  s.add(camera);
  const ref = new THREE.WebGLRenderer(),
    refTarget = new THREE.WebGLRenderTarget(48, 32);
  registerGlSkinning();
  registerGpuSkinning();
  const native =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  native.resize(48, 32);
  const target = new RenderTarget({ width: 48, height: 32 });
  try {
    const results = [];
    for (const y of [0, 0.375]) {
      reference.getObjectByProperty("uuid", bone.uuid)!.position.y = y;
      asset.nodes.get(bone.uuid)!.position.set(0, y, 0);
      ref.setRenderTarget(refTarget);
      ref.render(reference, refCam);
      const expected = new Uint8Array(48 * 32 * 4);
      ref.readRenderTargetPixels(refTarget, 0, 0, 48, 32, expected);
      resolveWorldTransforms(s);
      native.render(
        s,
        [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
        undefined,
        target,
      );
      const actual = new Uint8Array(await native.readPixels(target));
      let max = 0,
        red = 0,
        green = 0,
        blueY = 0;
      for (let i = 0; i < actual.length; i += 4) {
        for (let c = 0; c < 4; c++)
          max = Math.max(max, Math.abs(actual[i + c] - expected[i + c]));
        if (actual[i] > 0) red++;
        if (actual[i + 1] > 0) green++;
        if (actual[i + 2] > 0) blueY += Math.floor(i / (4 * 48));
      }
      const errors = Array.from(
        { length: 4 },
        (_, c) =>
          actual.filter((v, i) => i % 4 === c && Math.abs(v - expected[i]) > 1)
            .length,
      );
      results.push({ max, red, green, blueY, errors });
    }
    return results;
  } finally {
    native.dispose();
    target.dispose();
    asset.dispose();
    refTarget.dispose();
    ref.dispose();
    g.dispose();
    sg.dispose();
    base.dispose();
    blue.dispose();
    instances.dispose();
    skin.skeleton.dispose();
    reference.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
      if (o instanceof THREE.SkinnedMesh) o.skeleton.dispose();
      if (o instanceof THREE.InstancedMesh) o.dispose();
    });
  }
}
