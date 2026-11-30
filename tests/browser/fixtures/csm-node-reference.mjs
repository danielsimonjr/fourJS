import * as T from "three/webgpu";
import { CSMShadowNode } from "three/addons/csm/CSMShadowNode.js";

/** Read visibility from an actual r187 cascaded directional receiver. */
async function measure(gpu) {
  const renderer = new T.WebGPURenderer({ forceWebGL: !gpu });
  await renderer.init();
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.BasicShadowMap;
  const target = new T.RenderTarget(16, 16);
  renderer.setRenderTarget(target);
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 5);
  camera.position.z = 4;
  const light = new T.DirectionalLight();
  light.position.set(0, 0, 2);
  light.castShadow = true;
  light.shadow.mapSize.set(64, 64);
  const csm = new CSMShadowNode(light, {
    cascades: 2,
    maxFar: 4,
    mode: "uniform",
  });
  const geometry = new T.PlaneGeometry(4, 4);
  const material = new T.MeshBasicNodeMaterial();
  material.fragmentNode = csm;
  const receiver = new T.Mesh(geometry, material);
  receiver.receiveShadow = true;
  const hidden = new T.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: false,
    side: T.DoubleSide,
  });
  const blocker = new T.Mesh(geometry, hidden);
  blocker.position.z = 3;
  blocker.castShadow = true;
  const scene = new T.Scene().add(light, light.target, receiver, blocker);
  const values = [];
  try {
    for (const depth of [1.75, 2.5, 3.75, 4.25]) {
      receiver.position.z = 4 - depth;
      renderer.render(scene, camera);
      const rgba = await renderer.readRenderTargetPixelsAsync(
        target,
        8,
        8,
        1,
        1,
      );
      values.push(rgba[0]);
    }
    return values;
  } finally {
    csm.dispose();
    light.dispose();
    material.dispose();
    hidden.dispose();
    geometry.dispose();
    target.dispose();
    renderer.dispose();
  }
}
window.measureCsmNode = measure;
document.body.dataset.csmNodeReference = "ready";
